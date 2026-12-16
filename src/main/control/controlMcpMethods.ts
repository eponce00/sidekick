import {
  ControlError,
  type ControlMcpAddParams,
  type ControlMcpHealth,
  type ControlMcpServer,
  type ControlMethods
} from '../../shared/controlProtocol'
import { findMcpConnectorCatalogEntry } from '../../shared/connectorCatalog'
import {
  catalogRepair,
  mcpNextAction,
  MAX_MCP_ENV_KEYS,
  MCP_ENV_KEY,
  MCP_OAUTH_CLIENT_SECRET,
  validateMcpServerConfig
} from '../../shared/mcp'
import type { McpServerConfig, McpServerStatus } from '../../shared/types'
import type { SettingsRecord } from '../ipc/settings'
import type { AppStore } from '../ipc/state'
import { storedSettings, withTimeout } from './controlStore'

export interface McpControlDependencies {
  store: AppStore
  settingsChanged: (settings: SettingsRecord) => void
  mcpStatuses: () => Promise<McpServerStatus[]>
  mcpStatusTimeoutMs?: number
  mcpSnapshot?: () => McpServerStatus[]
  mcpAuthenticate: (id: string) => Promise<McpServerStatus>
  probeMcp?: (url: string) => Promise<number>
  credentialStorage: () => { secure: boolean }
  mcpTrust: {
    isApproved: (config: McpServerConfig) => boolean
    approve: (configs: McpServerConfig[]) => void
    forget: (serverId: string) => void
    /** Returns settings with the server's environment replaced, encrypted. */
    withEnvironment: (
      settings: SettingsRecord,
      serverId: string,
      values: Record<string, string>
    ) => SettingsRecord
    /** Shows the server's full content in SideKick and resolves to the user's answer. */
    confirm: (config: McpServerConfig, replacing: boolean) => Promise<boolean>
  }
}

type McpHandlers = {
  [M in 'mcp.list' | 'mcp.status' | 'mcp.auth' | 'mcp.add' | 'mcp.remove']: (
    params: ControlMethods[M]['params']
  ) => Promise<ControlMethods[M]['result']>
}

const SERVER_ID = /^[a-zA-Z0-9_-]{1,64}$/
const MAX_ENV_VALUE_LENGTH = 32 * 1024

function storedServers(settings: SettingsRecord): McpServerConfig[] {
  return Array.isArray(settings.mcpServers)
    ? (settings.mcpServers as McpServerConfig[]).filter(
        (server) => server && typeof server === 'object' && typeof server.id === 'string'
      )
    : []
}

function publicAddress(config: McpServerConfig): URL | undefined {
  if (config.transport !== 'streamable-http' || !URL.canParse(config.url)) return undefined
  const url = new URL(config.url)
  url.search = url.hash = url.password = url.username = ''
  return url
}

function health(
  config: McpServerConfig,
  approved: boolean,
  status?: McpServerStatus
): ControlMcpHealth {
  const remote = config.transport === 'streamable-http'
  const state =
    config.enabled === false
      ? 'disabled'
      : !approved
        ? 'needs_approval'
        : (status?.status ?? (remote ? 'error' : 'unknown'))
  const nextAction = mcpNextAction(state)
  const address = publicAddress(config)
  const entry =
    remote && config.catalogId ? findMcpConnectorCatalogEntry(config.catalogId) : undefined
  return {
    id: config.id,
    name: config.name,
    transport: config.transport,
    enabled: config.enabled !== false,
    approved,
    status: state,
    toolCount: state === 'connected' ? (status?.toolCount ?? 0) : 0,
    ...(nextAction ? { nextAction } : {}),
    ...(remote
      ? {
          endpoint: address ? address.host + address.pathname : undefined,
          catalogMatch: Boolean(
            entry && entry.endpoint === config.url && config.authentication === 'oauth'
          ),
          events: status?.events ?? []
        }
      : {}),
    ...(status?.error && state === status.status
      ? { error: status.error }
      : state === 'error'
        ? { error: 'Connector status check failed or timed out.' }
        : {})
  }
}

function describe(
  config: McpServerConfig,
  approved: boolean,
  status?: McpServerStatus
): ControlMcpServer {
  const shared = { ...health(config, approved, status), approvalMode: config.approvalMode }
  return config.transport === 'streamable-http'
    ? {
        ...shared,
        url: publicAddress(config)?.href,
        authentication: config.authentication,
        ...(config.oauthClient
          ? {
              oauthClientId: config.oauthClient.clientId,
              oauthClientSecretStored: config.oauthClient.hasClientSecret === true,
              ...(config.oauthClient.redirectUrl
                ? { oauthRedirectUrl: config.oauthClient.redirectUrl }
                : {})
            }
          : {})
      }
    : {
        ...shared,
        command: config.command,
        args: config.args ?? [],
        ...(config.cwd ? { cwd: config.cwd } : {}),
        envKeys: config.envKeys ?? []
      }
}

function secretValue(value: unknown, label: string): string {
  // Never repeat a value in an error; it is usually a token.
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > MAX_ENV_VALUE_LENGTH ||
    value.includes('\0')
  )
    throw new ControlError(
      'invalid-value',
      `The value of ${label} is empty, too long, or not text.`
    )
  return value
}

/** Builds a server from CLI input; refuses anything the Settings window would refuse. */
function serverFrom(params: ControlMcpAddParams): {
  config: McpServerConfig
  env: Record<string, string>
} {
  if (typeof params.id !== 'string' || !SERVER_ID.test(params.id)) {
    throw new ControlError('usage', 'A connector id is letters, digits, dashes, and underscores.')
  }
  if (params.env != null && (typeof params.env !== 'object' || Array.isArray(params.env))) {
    throw new ControlError('usage', 'Environment must map names to values.')
  }
  const env: Record<string, string> = { ...params.env }
  const names = Object.keys(env)
  if (names.length > MAX_MCP_ENV_KEYS) {
    throw new ControlError(
      'invalid-value',
      `A connector takes at most ${MAX_MCP_ENV_KEYS} variables.`
    )
  }
  for (const name of names) {
    if (!MCP_ENV_KEY.test(name)) {
      throw new ControlError(
        'invalid-value',
        'Environment variable names are letters, digits, and underscores.'
      )
    }
    secretValue(env[name], name)
  }
  const oauthApp =
    params.oauthClientId !== undefined ||
    params.oauthClientSecret !== undefined ||
    params.oauthRedirectUrl !== undefined
  const base = {
    id: params.id,
    name: typeof params.name === 'string' && params.name.trim() ? params.name.trim() : params.id,
    approvalMode: params.approvalMode === 'reads-auto' ? 'reads-auto' : 'prompt',
    enabled: params.enabled !== false
  } as const
  let config: McpServerConfig
  if (typeof params.url === 'string' && params.command === undefined) {
    if (names.length) {
      throw new ControlError('usage', 'Environment variables apply only to local connectors.')
    }
    if (oauthApp && typeof params.oauthClientId !== 'string')
      throw new ControlError(
        'usage',
        "Give the OAuth app's client ID with its secret or redirect URL."
      )
    if (
      oauthApp &&
      params.oauthRedirectUrl !== undefined &&
      typeof params.oauthRedirectUrl !== 'string'
    )
      throw new ControlError('usage', 'The OAuth redirect URL must be text.')
    const secret =
      params.oauthClientSecret === undefined
        ? undefined
        : secretValue(params.oauthClientSecret, 'the OAuth client secret')
    config = {
      ...base,
      transport: 'streamable-http',
      url: params.url,
      authentication: oauthApp || params.authentication === 'oauth' ? 'oauth' : 'none',
      ...(oauthApp
        ? {
            oauthClient: {
              clientId: params.oauthClientId as string,
              ...(secret ? { hasClientSecret: true } : {}),
              ...(params.oauthRedirectUrl ? { redirectUrl: params.oauthRedirectUrl } : {})
            }
          }
        : {})
    }
    if (secret) env[MCP_OAUTH_CLIENT_SECRET] = secret
  } else if (typeof params.command === 'string' && params.url === undefined) {
    if (oauthApp) throw new ControlError('usage', 'An OAuth app applies only to remote connectors.')
    if (
      params.args !== undefined &&
      (!Array.isArray(params.args) || params.args.some((arg) => typeof arg !== 'string'))
    ) {
      throw new ControlError('usage', 'Arguments must be text.')
    }
    config = {
      ...base,
      transport: 'stdio',
      command: params.command,
      args: params.args ?? [],
      ...(typeof params.cwd === 'string' && params.cwd ? { cwd: params.cwd } : {}),
      ...(names.length ? { envKeys: [...names].sort() } : {})
    }
  } else {
    throw new ControlError(
      'usage',
      'Give either a command for a local connector or a URL for a remote one.'
    )
  }
  const repaired = catalogRepair(config)
  if (repaired !== config && names.length)
    throw new ControlError(
      'invalid-value',
      'Use the built-in Atlassian connector without environment variables.'
    )
  config = repaired
  const invalid = validateMcpServerConfig(config)
  if (invalid) throw new ControlError('invalid-value', invalid)
  return { config, env }
}

/**
 * MCP methods. Adding or replacing a server always shows its full content in SideKick, and
 * approval is recorded for exactly that content; environment values are encrypted on arrival
 * and never returned.
 */
export function createMcpControlHandlers(deps: McpControlDependencies): McpHandlers {
  const { store } = deps

  async function list<T>(
    format: (config: McpServerConfig, approved: boolean, status?: McpServerStatus) => T
  ): Promise<T[]> {
    const servers = storedServers(storedSettings(store))
    if (!servers.length) return []
    const current = await withTimeout(deps.mcpStatuses(), deps.mcpStatusTimeoutMs ?? 5_000)
    const statuses = current ?? deps.mcpSnapshot?.()
    return servers.map((config) =>
      format(
        config,
        deps.mcpTrust.isApproved(config),
        statuses?.find((item) => item.serverId === config.id)
      )
    )
  }

  async function diagnostic(
    config: McpServerConfig,
    approved: boolean,
    status?: McpServerStatus
  ): Promise<ControlMcpHealth> {
    const summary = health(config, approved, status)
    if (
      !deps.probeMcp ||
      summary.status !== 'needs_auth' ||
      config.transport !== 'streamable-http' ||
      config.authentication !== 'oauth' ||
      validateMcpServerConfig(config) ||
      publicAddress(config)?.href !== config.url
    )
      return summary
    try {
      const code = await deps.probeMcp(config.url)
      if (code === 401) return { ...summary, reachable: true, error: 'Reachable. OAuth required.' }
      if (code >= 500)
        return {
          ...summary,
          reachable: true,
          status: 'error',
          error: `Connector returned HTTP ${code}.`,
          nextAction: 'Retry later'
        }
      return { ...summary, reachable: true }
    } catch {
      return {
        ...summary,
        reachable: false,
        error: 'Reachability check failed or timed out. OAuth required.'
      }
    }
  }

  return {
    'mcp.list': async () => ({ servers: await list(describe) }),
    'mcp.status': async () => ({ servers: await Promise.all(await list(diagnostic)) }),
    'mcp.auth': async ({ id }) => {
      if (typeof id !== 'string' || !SERVER_ID.test(id))
        throw new ControlError('usage', 'Name a connector id.')
      const config = storedServers(storedSettings(store)).find((item) => item.id === id)
      if (!config) throw new ControlError('not-found', 'Unknown MCP connector.')
      if (
        config.enabled === false ||
        config.transport !== 'streamable-http' ||
        config.authentication !== 'oauth' ||
        validateMcpServerConfig(config)
      )
        throw new ControlError('invalid-value', 'Choose an enabled OAuth connector.')
      if (!deps.mcpTrust.isApproved(config))
        throw new ControlError('denied', 'Approve the connector in Settings first.')
      const status = await deps.mcpAuthenticate(id)
      return { server: describe(config, deps.mcpTrust.isApproved(config), status) }
    },
    'mcp.add': async (params) => {
      const { config, env } = serverFrom(params)
      const before = storedSettings(store)
      const replacing = storedServers(before).some((server) => server.id === config.id)
      if (replacing && params.replace !== true) {
        throw new ControlError(
          'invalid-value',
          `A connector named ${config.id} exists. Pass --replace to change it.`
        )
      }
      if (Object.keys(env).length && !deps.credentialStorage().secure) {
        throw new ControlError(
          'storage-locked',
          'Secure credential storage is unavailable, so connector secrets cannot be stored.'
        )
      }
      if (!(await deps.mcpTrust.confirm(config, replacing))) {
        throw new ControlError('denied', 'The connector was declined in SideKick.')
      }
      // The dialog can stay open for a while; apply the change to what is stored now.
      const current = storedSettings(store)
      const servers = storedServers(current)
      const index = servers.findIndex((server) => server.id === config.id)
      const nextServers =
        index === -1
          ? [...servers, config]
          : servers.map((server, at) => (at === index ? config : server))
      let next: SettingsRecord
      try {
        next = deps.mcpTrust.withEnvironment(
          { ...current, mcpServers: nextServers },
          config.id,
          env
        )
      } catch {
        throw new ControlError(
          'storage-locked',
          'Secure credential storage could not encrypt the connector secrets.'
        )
      }
      store.set('settings', next)
      deps.mcpTrust.approve([config])
      deps.settingsChanged(next)
      return {
        server: describe(
          config,
          true,
          config.transport === 'streamable-http'
            ? {
                serverId: config.id,
                serverName: config.name,
                status: config.authentication === 'oauth' ? 'needs_auth' : 'connecting',
                toolCount: 0
              }
            : undefined
        ),
        replaced: index !== -1
      }
    },

    'mcp.remove': async ({ id }) => {
      if (typeof id !== 'string' || !SERVER_ID.test(id)) {
        throw new ControlError('usage', 'Name the connector id from `sidekick mcp list`.')
      }
      const current = storedSettings(store)
      const servers = storedServers(current)
      if (!servers.some((server) => server.id === id)) {
        throw new ControlError('not-found', `No connector named ${id}. Run \`sidekick mcp list\`.`)
      }
      const next = deps.mcpTrust.withEnvironment(
        { ...current, mcpServers: servers.filter((server) => server.id !== id) },
        id,
        {}
      )
      store.set('settings', next)
      deps.mcpTrust.forget(id)
      deps.settingsChanged(next)
      return { id, removed: true }
    }
  }
}
