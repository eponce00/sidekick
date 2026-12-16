import type { McpHttpServerConfig, McpServerConfig, McpToolInfo, ToolRisk } from './types'
import {
  createCatalogMcpConfig,
  findMcpConnectorCatalogEntry,
  mcpConnectorCatalogEntry
} from './connectorCatalog'

function atlassianAddress(value: string): boolean {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  if (url.href === mcpConnectorCatalogEntry('atlassian').endpoint) return true
  return (
    url.origin === 'https://mcp.atlassian.com' &&
    !url.username &&
    !url.password &&
    /^\/(?:v1\/(?:sse|mcp(?:\/authv2)?)|v2\/mcp)\/?$/.test(url.pathname)
  )
}

/** Match the actual destination, never a display name, id or URL substring. */
export function catalogRepair(config: McpServerConfig): McpServerConfig {
  let entry
  if (config.transport === 'streamable-http') {
    entry = config.catalogId
      ? findMcpConnectorCatalogEntry(config.catalogId)
      : atlassianAddress(config.url)
        ? mcpConnectorCatalogEntry('atlassian')
        : undefined
    if (
      !entry ||
      (entry.id === config.catalogId &&
        config.url === entry.endpoint &&
        config.authentication === 'oauth')
    )
      return config
  } else {
    if (typeof config.command !== 'string' || !Array.isArray(config.args ?? [])) return config
    const parts = [...splitCommandLine(config.command), ...(config.args ?? [])]
    const proxy = parts.findIndex(
      (part) =>
        typeof part === 'string' &&
        /(?:^|[\\/])mcp-remote(?:@[\w.-]+|\.(?:cmd|exe|bat))?$/i.test(part)
    )
    if (proxy < 0) return config
    const target = parts
      .slice(proxy + 1)
      .find((part) => typeof part === 'string' && /^https?:\/\//i.test(part))
    if (!target || !atlassianAddress(target)) return config
    entry = mcpConnectorCatalogEntry('atlassian')
  }
  return {
    ...createCatalogMcpConfig(entry.id, []),
    id: config.id,
    name: config.name || entry.name,
    enabled: config.enabled !== false,
    approvalMode: config.approvalMode
  }
}

export function mcpNextAction(status: string): string | undefined {
  switch (status) {
    case 'needs_approval':
      return 'Approve in Settings'
    case 'needs_auth':
      return 'Connect'
    case 'authenticating':
      return 'Finish sign-in in your browser'
    case 'auth_failed':
      return 'Retry Connect'
    case 'auth_expired':
      return 'Reconnect'
    case 'error':
      return 'Check the connector in Settings'
    default:
      return undefined
  }
}

export const MCP_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
export const MAX_MCP_ENV_KEYS = 32
/** A remote connector's OAuth client secret is stored encrypted beside local environments. */
export const MCP_OAUTH_CLIENT_SECRET = 'OAUTH_CLIENT_SECRET'
const OAUTH_CLIENT_ID = /^[\x21-\x7e]{1,256}$/

/** A fixed OAuth callback must be a loopback address with an explicit, unprivileged port. */
export function mcpOAuthRedirectError(value: string): string | null {
  const url = URL.canParse(value) ? new URL(value) : undefined
  if (
    !url ||
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return 'The OAuth redirect URL must be http://localhost or http://127.0.0.1 with a port.'
  const port = Number(url.port)
  if (!url.port || port < 1024 || port > 65535)
    return 'The OAuth redirect URL needs a port from 1024 to 65535.'
  return null
}

function oauthClientError(config: McpHttpServerConfig): string | null {
  const client = config.oauthClient
  if (client === undefined) return null
  if (!client || typeof client !== 'object') return 'OAuth app settings are invalid.'
  if (config.authentication !== 'oauth' || config.catalogId)
    return 'An OAuth app applies only to a remote connector that signs in.'
  if (typeof client.clientId !== 'string' || !OAUTH_CLIENT_ID.test(client.clientId))
    return 'The OAuth client ID must be printable text without spaces.'
  if (client.hasClientSecret !== undefined && typeof client.hasClientSecret !== 'boolean')
    return 'OAuth app settings are invalid.'
  if (client.redirectUrl !== undefined)
    return typeof client.redirectUrl === 'string'
      ? mcpOAuthRedirectError(client.redirectUrl)
      : 'OAuth app settings are invalid.'
  return null
}

export function isSecureMcpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

export function validateMcpServerConfig(config: McpServerConfig): string | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(config.id)) return 'Server ID is invalid.'
  if (!config.name.trim()) return 'Display name is required.'
  if (config.transport !== 'stdio' && config.transport !== 'streamable-http') {
    return 'Connection transport is required.'
  }
  if ((config.transport === 'stdio' || !config.catalogId) && catalogRepair(config) !== config)
    return 'Use the built-in connector with native OAuth. Choose Repair to switch.'
  if (config.transport === 'stdio') {
    if (typeof config.command !== 'string' || !config.command.trim())
      return 'Command is required for a local server.'
    if (
      config.args &&
      (!Array.isArray(config.args) || !config.args.every((arg) => typeof arg === 'string'))
    ) {
      return 'Every command argument must be text.'
    }
    if (config.envKeys !== undefined) {
      if (
        !Array.isArray(config.envKeys) ||
        config.envKeys.length > MAX_MCP_ENV_KEYS ||
        !config.envKeys.every((key) => typeof key === 'string' && MCP_ENV_KEY.test(key)) ||
        new Set(config.envKeys).size !== config.envKeys.length
      ) {
        return 'Environment variable names must be unique letters, digits, and underscores.'
      }
    }
    return null
  }
  if (typeof config.url !== 'string' || !config.url.trim())
    return 'URL is required for a remote server.'
  if (!isSecureMcpUrl(config.url)) {
    return 'Remote MCP URLs must use HTTPS (HTTP is allowed only for loopback addresses).'
  }
  if (config.authentication !== 'none' && config.authentication !== 'oauth') {
    return 'Remote connector authentication mode is required.'
  }
  const clientError = oauthClientError(config)
  if (clientError) return clientError
  if (config.catalogId) {
    const official = findMcpConnectorCatalogEntry(config.catalogId)
    if (!official) return 'Connector catalog identity is invalid.'
    if (config.url !== official.endpoint || config.authentication !== 'oauth') {
      return `${official.name} must use its verified official OAuth endpoint.`
    }
  }
  return null
}

/**
 * MCP annotations are untrusted hints. They only lower risk after the user explicitly opts in,
 * and only for the narrowest possible combination of hints.
 */
export function mcpToolRisk(tool: McpToolInfo): ToolRisk {
  if (
    tool.approvalMode === 'reads-auto' &&
    tool.annotations?.readOnlyHint === true &&
    tool.annotations.destructiveHint !== true &&
    tool.annotations.openWorldHint !== true
  ) {
    return 'read'
  }
  return 'network'
}

/** Splits a command line into its program and arguments. Quotes group; nothing is expanded. */
export function splitCommandLine(line: string): string[] {
  const parts: string[] = []
  let part = ''
  let started = false
  let quote = ''
  for (const character of line) {
    if (quote) {
      if (character === quote) quote = ''
      else part += character
    } else if (character === '"' || character === "'") {
      quote = character
      started = true
    } else if (/\s/.test(character)) {
      if (started) parts.push(part)
      part = ''
      started = false
    } else {
      part += character
      started = true
    }
  }
  if (started) parts.push(part)
  return parts
}

/** The command line that `splitCommandLine` reads back as these parts. */
export function joinCommandLine(parts: readonly string[]): string {
  return parts
    .map((part) => {
      if (part && !/[\s"']/.test(part)) return part
      if (!part.includes('"')) return `"${part}"`
      if (!part.includes("'")) return `'${part}'`
      return part
        .split('"')
        .map((piece) => `"${piece}"`)
        .join(`'"'`)
    })
    .join(' ')
}

/** Programs that run the package named after them, so the package names the connector. */
const PACKAGE_RUNNERS = new Set(['npx', 'bunx', 'pnpx', 'uvx', 'pipx', 'deno', 'docker'])

/** Labels that sit before a country's top level, as in example.co.uk, and name no one. */
const SECOND_LEVEL_LABELS = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'])

function connectorNameFor(config: McpServerConfig): string {
  let source: string
  if (config.transport === 'streamable-http') {
    const { hostname, port } = new URL(config.url)
    const host = hostname.replace(/^\[|\]$/g, '')
    // A local or numeric address has no company in it; the address and port tell two apart.
    if (host === 'localhost' || host.includes(':') || /^\d+(\.\d+){3}$/.test(host)) {
      const name = port ? `${host} ${port}` : host
      return name.charAt(0).toUpperCase() + name.slice(1)
    }
    const labels = host.split('.')
    // mcp.notion.com is Notion's, not "Mcp"; example.co.uk is Example's, not "Co".
    if (labels.length > 1) labels.pop()
    while (labels.length > 1 && SECOND_LEVEL_LABELS.has(labels[labels.length - 1])) labels.pop()
    source = labels[labels.length - 1]
  } else {
    const program = config.command.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat)$/i, '')
    const named = PACKAGE_RUNNERS.has(program.toLowerCase())
      ? (config.args ?? []).find((arg) => !arg.startsWith('-') && !/^(run|dlx|x)$/.test(arg))
      : ['node', 'python', 'python3', 'bun'].includes(program.toLowerCase())
        ? config.args?.[0]
        : program
    source = (named ?? program)
      .replace(/^.*[\\/]/, '')
      .replace(/\.[a-z]+$/i, '')
      .replace(/@[\w.-]+$/, '')
  }
  const words = source
    .split(/[^a-zA-Z0-9]+/)
    .filter((word) => word && !/^(mcp|server)$/i.test(word))
  const name = words.join(' ') || source || 'Connector'
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * The connector a pasted web address or command describes: a remote one for an address, else a
 * program to run on this computer. Null when the text is neither.
 */
export function mcpConfigFromInput(
  input: string,
  existing: readonly McpServerConfig[]
): McpServerConfig | null {
  const text = input.trim()
  if (!text) return null
  const base = { approvalMode: 'prompt' as const, enabled: true }
  let config: McpServerConfig
  if (text.startsWith('{') || text.startsWith('[')) {
    // Accept only a single identifiable Atlassian destination. Never run a pasted
    // JSON document as a shell command or import its headers or environment.
    try {
      const parsed = JSON.parse(text)
      const entry =
        parsed.mcp?.atlassian ?? parsed.mcpServers?.atlassian ?? parsed.atlassian ?? parsed
      if (typeof entry.url === 'string' && atlassianAddress(entry.url))
        return createCatalogMcpConfig('atlassian', existing)
      const command = Array.isArray(entry)
        ? entry
        : Array.isArray(entry.command)
          ? entry.command
          : typeof entry.command === 'string' && Array.isArray(entry.args)
            ? [entry.command, ...entry.args]
            : []
      if (!command.length || !command.every((part: unknown) => typeof part === 'string'))
        return null
      config = {
        ...base,
        id: '',
        name: '',
        transport: 'stdio',
        command: command[0],
        args: command.slice(1)
      }
      if (catalogRepair(config) === config) return null
      return createCatalogMcpConfig('atlassian', existing)
    } catch {
      return null
    }
  } else if (/^https?:\/\//i.test(text)) {
    if (/\s/.test(text) || !URL.canParse(text)) return null
    config = {
      ...base,
      id: '',
      name: '',
      transport: 'streamable-http',
      url: text,
      authentication: 'none'
    }
  } else {
    const [command, ...args] = splitCommandLine(text)
    if (!command) return null
    config = { ...base, id: '', name: '', transport: 'stdio', command, args }
  }
  const repaired = catalogRepair(config)
  if (repaired !== config) return createCatalogMcpConfig('atlassian', existing)
  const name = connectorNameFor(config)
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'connector'
  const taken = new Set(existing.map((server) => server.id))
  let id = slug
  for (let suffix = 2; taken.has(id); suffix++) id = `${slug}-${suffix}`
  return { ...config, id, name }
}
