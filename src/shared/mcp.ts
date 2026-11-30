import type { McpServerConfig, McpToolInfo, ToolRisk } from './types'
import { findMcpConnectorCatalogEntry } from './connectorCatalog'

export const MCP_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
export const MAX_MCP_ENV_KEYS = 32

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
  if (config.transport === 'stdio') {
    if (!config.command.trim()) return 'Command is required for a local server.'
    if (config.args && !config.args.every((arg) => typeof arg === 'string')) {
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
  if (!config.url.trim()) return 'URL is required for a remote server.'
  if (!isSecureMcpUrl(config.url)) {
    return 'Remote MCP URLs must use HTTPS (HTTP is allowed only for loopback addresses).'
  }
  if (config.authentication !== 'none' && config.authentication !== 'oauth') {
    return 'Remote connector authentication mode is required.'
  }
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
  if (/^https?:\/\//i.test(text)) {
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
