import { useSyncExternalStore } from 'react'
import type { McpToolOwner } from '../../../shared/agentRuntime'
import type { McpIcon, McpServerStatus, McpToolInfo } from '../../../shared/types'

/** Connector icons by server, and tools' own icons by server and tool, from the last listing. */
interface ConnectorIcons {
  servers: ReadonlyMap<string, McpIcon>
  tools: ReadonlyMap<string, McpIcon>
}

let icons: ConnectorIcons = { servers: new Map(), tools: new Map() }
let requested = false
const listeners = new Set<() => void>()

function toolKey(serverId: string, tool: string): string {
  return `${serverId}\0${tool}`
}

/** Settings shares every listing it makes, so chat rows follow what it shows. */
export function publishConnectorIcons(result: {
  statuses: McpServerStatus[]
  tools: McpToolInfo[]
}): void {
  requested = true
  icons = {
    servers: new Map(
      result.statuses.flatMap((status) => (status.icon ? [[status.serverId, status.icon]] : []))
    ),
    tools: new Map(
      result.tools.flatMap((tool) =>
        tool.icon ? [[toolKey(tool.serverId, tool.name), tool.icon]] : []
      )
    )
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!requested) {
    requested = true
    void window.api.mcp
      .listTools()
      .then((result: { statuses?: McpServerStatus[]; tools?: McpToolInfo[] }) =>
        publishConnectorIcons({ statuses: result.statuses ?? [], tools: result.tools ?? [] })
      )
      .catch(() => undefined)
  }
  return () => listeners.delete(listener)
}

const ignore = (): (() => void) => () => undefined

/** The icon a connector tool's step shows: the tool's own, else its server's. */
export function useConnectorIcon(owner: McpToolOwner | undefined): McpIcon | undefined {
  // Only a connector step asks for the list, so a chat without one never starts connectors.
  const current = useSyncExternalStore(owner ? subscribe : ignore, () => icons)
  if (!owner) return undefined
  return (
    current.tools.get(toolKey(owner.serverId, owner.tool)) ?? current.servers.get(owner.serverId)
  )
}
