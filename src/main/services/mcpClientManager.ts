import { withToolProcessContext } from './subprocessDiagnostics'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import {
  getDefaultEnvironment,
  StdioClientTransport
} from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {
  UnauthorizedError,
  type OAuthClientProvider
} from '@modelcontextprotocol/sdk/client/auth.js'
import { shell } from 'electron'
import { validateMcpServerConfig } from '../../shared/mcp'
import type {
  McpHttpServerConfig,
  McpServerConfig,
  McpIcon,
  McpServerStatus,
  McpStdioServerConfig,
  McpToolInfo
} from '../../shared/types'
import packageMetadata from '../../../package.json'
import { createConnectorCredentialStore } from './connectorCredentialStore'
import { createMcpOAuthCallback, McpOAuthSessionStore, type McpOAuthProvider } from './mcpOAuth'
import { resolveMcpIcon } from './mcpIcons'

export interface McpConnectionAdapter {
  connect(): Promise<void>
  close(): Promise<void>
  /** False once the server has gone away, such as a local server that exited. */
  isOpen(): boolean
  /** Tools, plus the raw icons any of them advertised, which only the manager may resolve. */
  listTools(): Promise<{ tools: McpToolInfo[]; toolIcons?: Record<string, unknown> }>
  /** The icons the server advertised when it connected; untrusted. */
  serverIcons?(): unknown
  callTool(
    name: string,
    args: Record<string, unknown>,
    options: { signal: AbortSignal; timeoutMs: number }
  ): Promise<unknown>
  finishAuth?(authorizationCode: string): Promise<void>
}

export interface McpConnectionOptions {
  authProvider?: OAuthClientProvider
  /** Extra variables for a local server, decrypted just before it starts. */
  environment?: Record<string, string>
}

/** Decides which servers may run; see mcpServerTrust for the main process's policy. */
export interface McpServerTrust {
  isApproved(config: McpServerConfig): boolean
  needsRepair?(config: McpServerConfig): boolean
  /** Changes whenever anything that decides what the server runs changes, secrets included. */
  identity(config: McpServerConfig): string
  environment(config: McpServerConfig): Record<string, string>
  /** The secret of the user's own OAuth app, decrypted only to authenticate token requests. */
  oauthClientSecret?(config: McpServerConfig): string | undefined
}

const TRUST_EVERYTHING: McpServerTrust = {
  isApproved: () => true,
  identity: (config) => JSON.stringify(config),
  environment: () => ({})
}

export type McpConnectionFactory = (
  config: McpServerConfig,
  options?: McpConnectionOptions
) => McpConnectionAdapter

interface Connection {
  config: McpServerConfig
  adapter: McpConnectionAdapter
  provider?: McpOAuthProvider
  toolCount?: number
}

interface ConnectionFailure {
  error: string
  status: Extract<
    McpServerStatus['status'],
    'needs_auth' | 'needs_approval' | 'error' | 'auth_failed' | 'auth_expired' | 'authenticating'
  >
}

export interface McpCallOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

const CONNECT_TIMEOUT_MS = 15_000
const LIST_TIMEOUT_MS = 15_000
const CALL_TIMEOUT_MS = 120_000
const CLOSE_TIMEOUT_MS = 3_000
/** Distinct icon sources remembered per app session. */
const MAX_ICON_SOURCES = 256
const ICON_WAIT_MS = 3_000
/** Stops a server whose cursors never end from listing forever. */
const MAX_TOOL_PAGES = 100

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isOAuth(config: McpServerConfig): config is McpHttpServerConfig {
  return config.transport === 'streamable-http' && config.authentication === 'oauth'
}

// Never forward a server's response body, callback parameters or request headers to diagnostics.
function remoteError(error: unknown): string {
  const message = errorMessage(error)
  if (/timed out|timeout/i.test(message)) return 'The connector timed out.'
  if (/secure credential storage/i.test(message)) return 'Secure credential storage is unavailable.'
  if (/declined|cancelled/i.test(message)) return 'Sign-in was cancelled.'
  if (/EADDRINUSE/.test(message)) return 'The OAuth redirect URL port is already in use.'
  if (/callback/i.test(message)) return 'The OAuth callback failed.'
  const code =
    /\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EADDRINUSE|EAI_AGAIN|4\d\d|5\d\d)\b/.exec(
      message
    )?.[1]
  return code
    ? `Connector request failed (${code}).`
    : 'The connector request failed. Check the address and network.'
}

function failureStatus(error: unknown): ConnectionFailure['status'] {
  return error instanceof UnauthorizedError ||
    (error instanceof Error &&
      (error.name === 'UnauthorizedError' ||
        (error as { code?: number }).code === 401 ||
        /\b401\b|invalid_grant|invalid_token|OAuth refresh failed/i.test(error.message)))
    ? 'needs_auth'
    : 'error'
}

function withDeadline<T>(
  operation: Promise<T>,
  label: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) return Promise.reject(new Error(`${label} cancelled`))
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const finish = (callback: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      callback()
    }
    const abort = (): void => finish(() => reject(new Error(`${label} cancelled`)))
    const timeout = setTimeout(
      () => finish(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`))),
      timeoutMs
    )
    signal?.addEventListener('abort', abort, { once: true })
    operation.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error))
    )
  })
}

function sdkAdapter(
  client: Client,
  transport: StdioClientTransport | StreamableHTTPClientTransport,
  config: McpServerConfig
): McpConnectionAdapter {
  return {
    connect: () => withToolProcessContext('mcp', () => client.connect(transport)),
    close: async () => {
      await Promise.allSettled([client.close(), transport.close()])
    },
    // The SDK drops its transport when the connection closes, whichever side closed it.
    isOpen: () => client.transport !== undefined,
    listTools: async () => {
      const tools: McpToolInfo[] = []
      const toolIcons: Record<string, unknown> = {}
      const cursors = new Set<string>()
      let cursor: string | undefined
      for (let pages = 0; pages < MAX_TOOL_PAGES; pages++) {
        const page = await client.listTools(cursor === undefined ? undefined : { cursor })
        for (const tool of page.tools) {
          tools.push({
            serverId: config.id,
            serverName: config.name,
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema as Record<string, unknown>,
            annotations: tool.annotations,
            approvalMode: config.approvalMode ?? 'prompt'
          })
          if (tool.icons?.length) toolIcons[tool.name] = tool.icons
        }
        cursor = page.nextCursor
        if (cursor === undefined || cursors.has(cursor)) break
        cursors.add(cursor)
      }
      return { tools, toolIcons }
    },
    serverIcons: () => client.getServerVersion()?.icons,
    // The signal sends the server a cancellation. SideKick's deadline is the limit that applies;
    // the SDK's own timer, 60 seconds unless set, only backs it up.
    callTool: (name, args, { signal, timeoutMs }) =>
      client.callTool({ name, arguments: args }, undefined, {
        signal,
        timeout: timeoutMs + CLOSE_TIMEOUT_MS
      })
  }
}

function stdioConnection(
  config: McpStdioServerConfig,
  environment: Record<string, string> = {}
): McpConnectionAdapter {
  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args,
    cwd: config.cwd,
    // The SDK replaces the whole environment when one is given; keep its safe defaults.
    env: Object.keys(environment).length
      ? { ...getDefaultEnvironment(), ...environment }
      : undefined,
    // Nothing reads a server's log, and a pipe nobody drains fills up and then blocks the server.
    stderr: 'ignore'
  })
  const client = new Client({ name: 'sidekick-desktop', version: packageMetadata.version })
  return sdkAdapter(client, transport, config)
}

function streamableHttpConnection(
  config: McpHttpServerConfig,
  options: McpConnectionOptions
): McpConnectionAdapter {
  const transport = new StreamableHTTPClientTransport(new URL(config.url), {
    authProvider: options.authProvider,
    fetch: async (url, init) => {
      // Bound token exchange separately from long-running MCP requests.
      const refresh =
        init?.body instanceof URLSearchParams && init.body.get('grant_type') === 'refresh_token'
      if (!refresh) return fetch(url, init)
      const timeout = AbortSignal.timeout(8_000)
      try {
        const response = await fetch(url, {
          ...init,
          signal: init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout
        })
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined)
          throw new UnauthorizedError()
        }
        return response
      } catch {
        throw new UnauthorizedError()
      }
    },
    reconnectionOptions: {
      initialReconnectionDelay: 1_000,
      maxReconnectionDelay: 30_000,
      reconnectionDelayGrowFactor: 1.5,
      maxRetries: 3
    }
  })
  const client = new Client({ name: 'sidekick-desktop', version: packageMetadata.version })
  return {
    ...sdkAdapter(client, transport, config),
    finishAuth: (authorizationCode) => transport.finishAuth(authorizationCode)
  }
}

export function createMcpConnection(
  config: McpServerConfig,
  options: McpConnectionOptions = {}
): McpConnectionAdapter {
  const validationError = validateMcpServerConfig(config)
  if (validationError) throw new Error(`${config.name}: ${validationError}`)
  return config.transport === 'streamable-http'
    ? streamableHttpConnection(config, options)
    : stdioConnection(config, options.environment)
}

export class McpClientManager {
  private readonly connections = new Map<string, Connection>()
  private readonly connectionErrors = new Map<string, ConnectionFailure>()
  private configs = new Map<string, McpServerConfig>()
  private syncQueue: Promise<void> = Promise.resolve()
  private oauthSessions?: McpOAuthSessionStore
  private readonly signIns = new Map<string, { abort: AbortController; done: Promise<void> }>()
  private readonly events = new Map<string, string[]>()

  private record(id: string, event: string): void {
    const history = this.events.get(id) ?? []
    if (history.at(-1) !== event) this.events.set(id, [...history.slice(-7), event])
  }

  snapshot(): McpServerStatus[] {
    return [...this.configs.values()].map((config) => {
      const id = config.id
      const failure = this.connectionErrors.get(id)
      const count = this.connections.get(id)?.toolCount
      const icon = this.serverIcon(id, config).icon
      return {
        serverId: id,
        serverName: config.name,
        toolCount: count ?? 0,
        status:
          config.enabled === false
            ? 'disabled'
            : (failure?.status ?? (count == null ? 'connecting' : 'connected')),
        ...(failure?.status === 'needs_approval' && this.trust.needsRepair?.(config)
          ? { repair: true }
          : {}),
        ...(failure?.error ? { error: failure.error } : {}),
        ...(icon ? { icon } : {}),
        ...(this.events.has(id) ? { events: this.events.get(id) } : {})
      }
    })
  }

  constructor(
    private readonly createConnection: McpConnectionFactory = createMcpConnection,
    private readonly createOAuthSessions: () => McpOAuthSessionStore = () =>
      new McpOAuthSessionStore(createConnectorCredentialStore()),
    private readonly openExternal: (url: string) => Promise<void> = (url) =>
      shell.openExternal(url),
    private readonly trust: McpServerTrust = TRUST_EVERYTHING,
    private readonly callbackTimeoutMs?: number,
    private readonly resolveIcon: typeof resolveMcpIcon = resolveMcpIcon
  ) {}

  private readonly iconLoads = new Map<string, Promise<McpIcon | undefined>>()
  private readonly loadedIcons = new Map<string, McpIcon | undefined>()

  /**
   * An advertised icon once it has loaded. The first ask starts loading it, so a list never waits
   * on a slow icon host unless it asks to.
   */
  private icon(raw: unknown, config: McpServerConfig): { key?: string; icon?: McpIcon } {
    if (!Array.isArray(raw) || !raw.length) return {}
    const serverUrl = config.transport === 'streamable-http' ? config.url : undefined
    const key = `${serverUrl ?? ''}\0${JSON.stringify(raw)}`
    if (!this.iconLoads.has(key) && this.iconLoads.size < MAX_ICON_SOURCES) {
      this.iconLoads.set(
        key,
        this.resolveIcon(raw, serverUrl)
          .catch(() => undefined)
          .then((icon) => {
            this.loadedIcons.set(key, icon)
            return icon
          })
      )
    }
    return { key, icon: this.loadedIcons.get(key) }
  }

  private serverIcon(id: string, config: McpServerConfig): { key?: string; icon?: McpIcon } {
    return this.icon(this.connections.get(id)?.adapter.serverIcons?.(), config)
  }

  private sameConfig(left: McpServerConfig, right: McpServerConfig): boolean {
    return this.trust.identity(left) === this.trust.identity(right)
  }

  private oauth(): McpOAuthSessionStore {
    this.oauthSessions ??= this.createOAuthSessions()
    return this.oauthSessions
  }

  sync(configs: McpServerConfig[]): Promise<void> {
    const operation = this.syncQueue.then(() => this.syncNow(configs))
    this.syncQueue = operation.catch(() => undefined)
    return operation
  }

  private async syncNow(configs: McpServerConfig[]): Promise<void> {
    const ids = new Set<string>()
    for (const config of configs) {
      if (ids.has(config.id)) throw new Error(`Duplicate MCP server id: ${config.id}`)
      ids.add(config.id)
      const validationError = validateMcpServerConfig(config)
      if (config.enabled !== false && validationError) {
        throw new Error(`${config.name || config.id}: ${validationError}`)
      }
    }
    const nextConfigs = new Map(configs.map((config) => [config.id, config]))
    for (const [id, previous] of this.configs) {
      const next = nextConfigs.get(id)
      if (
        next &&
        this.sameConfig(previous, next) &&
        (next.enabled === false || this.trust.isApproved(next))
      )
        continue
      await this.cancelSignIn(id)
      this.events.delete(id)
      this.connectionErrors.delete(id)
      // Tokens belong to one server and one OAuth app.
      if (
        isOAuth(previous) &&
        (!next ||
          !isOAuth(next) ||
          previous.url !== next.url ||
          previous.clientApp?.clientId !== next.clientApp?.clientId)
      ) {
        this.connections.get(id)?.provider?.cancel()
        await this.oauth().disconnect(id)
      }
    }
    this.configs = nextConfigs
    const enabled = new Map(
      configs.filter((config) => config.enabled !== false).map((config) => [config.id, config])
    )
    for (const id of this.connectionErrors.keys()) {
      if (!enabled.has(id)) this.connectionErrors.delete(id)
    }
    for (const [id, connection] of this.connections) {
      const next = enabled.get(id)
      if (
        !next ||
        !this.sameConfig(next, connection.config) ||
        !this.trust.isApproved(next) ||
        !connection.adapter.isOpen()
      ) {
        connection.provider?.cancel()
        await this.closeConnection(connection.adapter)
        this.connections.delete(id)
      }
    }
    // Each connector starts on its own: one slow to start, such as an npx download, or one that
    // never answers, no longer holds up the rest.
    await Promise.all(
      [...enabled.values()]
        .filter((config) => !this.connections.has(config.id) && !this.signIns.has(config.id))
        .map((config) => this.start(config))
    )
  }

  private async start(config: McpServerConfig): Promise<void> {
    if (!this.trust.isApproved(config)) {
      this.record(config.id, 'needs_approval')
      this.connectionErrors.set(config.id, {
        error: 'This connector is new or changed. Approve it in Settings before it runs.',
        status: 'needs_approval'
      })
      return
    }
    let adapter: McpConnectionAdapter | undefined
    let provider: McpOAuthProvider | undefined
    try {
      if (isOAuth(config)) {
        const last = this.connectionErrors.get(config.id)?.status
        if (last === 'auth_failed' || last === 'auth_expired') return
        if (last !== 'needs_auth') this.record(config.id, 'approved')
        provider = await this.oauth().providerForExistingSession(
          config,
          this.trust.oauthClientSecret?.(config)
        )
        if (!provider) {
          this.record(config.id, 'needs_auth')
          this.connectionErrors.set(config.id, {
            error: 'OAuth sign-in is required.',
            status: 'needs_auth'
          })
          return
        }
      }
      adapter = this.createConnection(config, {
        authProvider: provider,
        environment: this.trust.environment(config)
      })
      await withDeadline(
        adapter.connect(),
        `Connecting to MCP server ${config.name}`,
        CONNECT_TIMEOUT_MS
      )
      this.connections.set(config.id, { config, adapter, provider })
      this.connectionErrors.delete(config.id)
    } catch (error) {
      provider?.cancel()
      await this.failed(config, error)
      if (adapter) await this.closeConnection(adapter)
    }
  }

  private async failed(config: McpServerConfig, error: unknown): Promise<string> {
    const status = failureStatus(error)
    if (status === 'needs_auth' && isOAuth(config)) {
      const message = 'OAuth refresh failed. Reconnect in Settings.'
      this.record(config.id, 'refresh_failed')
      this.connectionErrors.set(config.id, { error: message, status: 'auth_expired' })
      await this.oauth().disconnect(config.id)
      return message
    }
    const message =
      config.transport === 'stdio'
        ? errorMessage(error)
        : status === 'needs_auth'
          ? 'Reachable. Authentication required.'
          : remoteError(error)
    this.connectionErrors.set(config.id, { error: message, status })
    return message
  }

  async authenticate(serverId: string): Promise<void> {
    await this.syncQueue
    const config = this.configs.get(serverId)
    if (!config || config.enabled === false) throw new Error('Unknown or disabled MCP connector.')
    if (!isOAuth(config)) throw new Error('This connector does not use OAuth.')
    if (!this.trust.isApproved(config))
      throw new Error('Approve this connector in Settings before signing in.')
    const pending = this.signIns.get(serverId)
    if (pending) return pending.done
    const abort = new AbortController()
    const done = this.signIn(config, abort.signal).finally(() => this.signIns.delete(serverId))
    this.signIns.set(serverId, { abort, done })
    return done
  }

  private async cancelSignIn(id: string): Promise<void> {
    const pending = this.signIns.get(id)
    if (!pending) return
    pending.abort.abort()
    await pending.done.catch(() => undefined)
  }

  private async signIn(config: McpHttpServerConfig, signal: AbortSignal): Promise<void> {
    const id = config.id
    this.record(id, 'oauth_started')
    this.connectionErrors.set(id, { status: 'authenticating', error: '' })
    const existing = this.connections.get(id)
    if (existing) {
      this.connections.delete(id)
      existing.provider?.cancel()
      await this.closeConnection(existing.adapter)
    }
    let callback: Awaited<ReturnType<typeof createMcpOAuthCallback>> | undefined
    let provider: McpOAuthProvider | undefined
    let adapter: McpConnectionAdapter | undefined
    const cancel = (): void => {
      void callback?.close()
    }
    let stage = 'Starting sign-in'
    try {
      callback = await createMcpOAuthCallback(this.callbackTimeoutMs, config.clientApp?.redirectUrl)
      signal.throwIfAborted()
      signal.addEventListener('abort', cancel, { once: true })
      provider = await this.oauth().providerForInteractiveSession(
        config,
        callback,
        async (url) => {
          signal.throwIfAborted()
          await this.openExternal(url.toString())
        },
        this.trust.oauthClientSecret?.(config)
      )
      signal.throwIfAborted()
      adapter = this.createConnection(config, { authProvider: provider })
      try {
        await withDeadline(adapter.connect(), stage, CONNECT_TIMEOUT_MS, signal)
      } catch (error) {
        if (failureStatus(error) !== 'needs_auth' || !adapter.finishAuth) throw error
        stage = 'Browser sign-in'
        const code = await callback.waitForCode()
        stage = 'Token exchange'
        await withDeadline(adapter.finishAuth(code), stage, CONNECT_TIMEOUT_MS, signal)
        // The SDK transport is single-use. Even a challenged initialize has already started it.
        await this.closeConnection(adapter)
        adapter = undefined
        provider.cancel()
        provider = await this.oauth().providerForExistingSession(
          config,
          this.trust.oauthClientSecret?.(config)
        )
        if (!provider) throw new Error('Missing OAuth token')
        stage = 'Connecting after sign-in'
        signal.throwIfAborted()
        adapter = this.createConnection(config, { authProvider: provider })
        await withDeadline(adapter.connect(), stage, CONNECT_TIMEOUT_MS, signal)
      }
      signal.throwIfAborted()
      if (!this.trust.isApproved(config)) throw new Error('Approval changed')
      if (!(await provider.tokens())?.access_token) throw new Error('Missing OAuth token')
      signal.throwIfAborted()
      this.connections.set(id, { config, adapter, provider })
      this.connectionErrors.delete(id)
      this.record(id, 'oauth_completed')
    } catch (error) {
      provider?.cancel()
      const timeout = /timed out|timeout/i.test(errorMessage(error))
      const message = `Sign-in didn’t finish. ${stage}: ${timeout ? 'timed out.' : remoteError(error)}`
      this.record(id, timeout ? 'oauth_timeout' : 'auth_failed')
      this.connectionErrors.set(id, { error: message, status: 'auth_failed' })
      if (adapter) await this.closeConnection(adapter)
      await this.oauth().disconnect(id)
      throw new Error(message)
    } finally {
      signal.removeEventListener('abort', cancel)
      await callback?.close()
    }
  }

  async disconnect(serverId: string): Promise<void> {
    await this.syncQueue
    await this.cancelSignIn(serverId)
    const connection = this.connections.get(serverId)
    if (connection) {
      this.connections.delete(serverId)
      connection.provider?.cancel()
      await this.closeConnection(connection.adapter)
    }
    await this.oauth().disconnect(serverId)
    const config = this.configs.get(serverId)
    if (config) {
      this.record(serverId, 'needs_auth')
      this.connectionErrors.set(serverId, {
        error: 'OAuth sign-in is required.',
        status: 'needs_auth'
      })
    }
  }

  /** `waitForIcons` gives icons still loading a moment, for a list someone is looking at. */
  async listTools(
    options: { waitForIcons?: boolean } = {}
  ): Promise<{ tools: McpToolInfo[]; statuses: McpServerStatus[] }> {
    await this.syncQueue
    const tools: McpToolInfo[] = []
    const iconed: Array<{ tool: McpToolInfo; raw: unknown; config: McpServerConfig }> = []

    // Asked all at once, then reported in the order the user listed the connectors, not the order
    // they happened to start in.
    const order = [...this.configs.keys()]
    const connected = [...this.connections].sort(
      ([left], [right]) => order.indexOf(left) - order.indexOf(right)
    )
    const listed = await Promise.all(
      connected.map(async ([serverId, connection]) => {
        try {
          const page = await withDeadline(
            connection.adapter.listTools(),
            `Listing tools from MCP server ${connection.config.name}`,
            LIST_TIMEOUT_MS
          )
          return { serverId, connection, page }
        } catch (error) {
          return { serverId, connection, error }
        }
      })
    )
    for (const { serverId, connection, page, error } of listed) {
      if (this.connections.get(serverId) !== connection) continue
      if (page) {
        connection.toolCount = page.tools.length
        tools.push(...page.tools)
        for (const tool of page.tools) {
          const raw = page.toolIcons?.[tool.name]
          if (raw !== undefined) iconed.push({ tool, raw, config: connection.config })
        }
        continue
      }
      this.connections.delete(serverId)
      connection.provider?.cancel()
      await this.failed(connection.config, error)
      await this.closeConnection(connection.adapter)
    }
    const keys = [
      ...[...this.connections].map(
        ([id, connection]) => this.serverIcon(id, connection.config).key
      ),
      ...iconed.map(({ raw, config }) => this.icon(raw, config).key)
    ].filter((key): key is string => key !== undefined && !this.loadedIcons.has(key))
    if (options.waitForIcons && keys.length) {
      await Promise.race([
        Promise.allSettled(keys.map((key) => this.iconLoads.get(key))),
        new Promise((resolve) => setTimeout(resolve, ICON_WAIT_MS))
      ])
    }
    for (const { tool, raw, config } of iconed) {
      const own = this.icon(raw, config)
      // A tool that repeats its server's icon needs no copy of it.
      if (own.icon && own.key !== this.serverIcon(tool.serverId, config).key) tool.icon = own.icon
    }
    return { tools, statuses: this.snapshot() }
  }

  async callTool(
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    options: McpCallOptions = {}
  ): Promise<unknown> {
    await this.syncQueue
    const connection = this.connections.get(serverId)
    if (!connection || !this.trust.isApproved(connection.config))
      throw new Error(`MCP server is not connected: ${serverId}`)
    const label = `MCP tool ${connection.config.name}/${name}`
    if (options.signal?.aborted) throw new Error(`${label} cancelled`)
    const timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? CALL_TIMEOUT_MS, CALL_TIMEOUT_MS))
    // A stopped run or a missed deadline cancels the call on the server too, not only here.
    const cancellation = new AbortController()
    let answered = false
    const call = connection.adapter
      .callTool(name, args, { signal: cancellation.signal, timeoutMs })
      .finally(() => {
        answered = true
      })
    try {
      return await withDeadline(call, label, timeoutMs, options.signal)
    } catch (error) {
      if (!answered) cancellation.abort(error)
      if (
        this.connections.get(serverId) === connection &&
        isOAuth(connection.config) &&
        failureStatus(error) === 'needs_auth'
      ) {
        this.connections.delete(serverId)
        connection.provider?.cancel()
        const message = await this.failed(connection.config, error)
        await this.closeConnection(connection.adapter)
        throw new Error(message)
      }
      throw error
    }
  }

  private async closeConnection(adapter: McpConnectionAdapter): Promise<void> {
    await withDeadline(adapter.close(), 'Closing MCP server', CLOSE_TIMEOUT_MS).catch(
      () => undefined
    )
  }

  async close(): Promise<void> {
    await this.syncQueue.catch(() => undefined)
    await Promise.all([...this.signIns.keys()].map((id) => this.cancelSignIn(id)))
    this.events.clear()
    for (const connection of this.connections.values()) connection.provider?.cancel()
    await Promise.allSettled(
      [...this.connections.values()].map((connection) => this.closeConnection(connection.adapter))
    )
    this.connections.clear()
    this.connectionErrors.clear()
    this.configs.clear()
  }
}
