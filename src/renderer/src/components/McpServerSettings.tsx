import { useCallback, useEffect, useState } from 'react'
import { ConnectorIcon } from './ConnectorIcon'
import { publishConnectorIcons } from '../utils/connectorIcons'
import { Plug, ChevronDown, CircleAlert, Globe, Plus, Refresh, Terminal, Trash } from '../icons'
import { createCatalogMcpConfig, MCP_CONNECTOR_CATALOG } from '../../../shared/connectorCatalog'
import {
  catalogRepair,
  mcpNextAction,
  joinCommandLine,
  mcpConfigFromInput,
  splitCommandLine,
  validateMcpServerConfig
} from '../../../shared/mcp'
import type {
  McpServerConfig,
  McpServerStatus,
  McpStdioServerConfig,
  McpToolInfo
} from '../../../shared/types'
import { SettingsEmptyState, SettingsSection, SettingsSwitch } from './SettingsLayout'
import './McpServerSettings.css'

interface McpServerSettingsProps {
  servers: McpServerConfig[]
  onChange: (servers: McpServerConfig[]) => void
  /** Why Save was refused, shown under the connectors. */
  validationError?: string | null
}

/** What a connector runs or contacts, on one line. */
function connectorSummary(server: McpServerConfig): string {
  if (server.transport === 'stdio') return joinCommandLine(commandParts(server))
  try {
    const url = new URL(server.url)
    return url.host + (url.pathname === '/' ? '' : url.pathname)
  } catch {
    return server.url
  }
}

function commandParts(server: McpStdioServerConfig): string[] {
  return server.command ? [server.command, ...(server.args ?? [])] : (server.args ?? [])
}

/** The program and its arguments as one line, the way they are pasted from a README. */
function CommandLineField({
  server,
  onChange
}: {
  server: McpStdioServerConfig
  onChange: (command: string, args: string[]) => void
}): React.JSX.Element {
  const parts = commandParts(server)
  const [draft, setDraft] = useState(() => joinCommandLine(parts))
  // The typed text stays as typed, trailing space and open quote included, while it still means
  // the saved command.
  const shown =
    JSON.stringify(splitCommandLine(draft)) === JSON.stringify(parts)
      ? draft
      : joinCommandLine(parts)
  return (
    <input
      className="mcp-code-input"
      value={shown}
      spellCheck={false}
      placeholder="npx -y some-mcp-server"
      onChange={(event) => {
        setDraft(event.target.value)
        const [command = '', ...args] = splitCommandLine(event.target.value)
        onChange(command, args)
      }}
    />
  )
}

export function McpServerSettings({
  servers,
  onChange,
  validationError: saveValidationError
}: McpServerSettingsProps): React.JSX.Element {
  const [statuses, setStatuses] = useState<McpServerStatus[] | null>(null)
  const [tools, setTools] = useState<McpToolInfo[]>([])
  const [checking, setChecking] = useState(false)
  const [actingOn, setActingOn] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [pasted, setPasted] = useState('')
  const refreshStatuses = useCallback(async (): Promise<void> => {
    setChecking(true)
    try {
      const result = await window.api.mcp.listTools()
      setActionError(result.ok ? null : (result.error ?? 'Could not check connectors.'))
      setStatuses(result.statuses)
      setTools(result.tools)
      publishConnectorIcons(result)
    } finally {
      setChecking(false)
    }
  }, [])

  const runAuthAction = async (
    serverId: string,
    action: 'connect' | 'disconnect' | 'approve'
  ): Promise<void> => {
    setActingOn(serverId)
    setActionError(null)
    try {
      let result =
        action === 'connect'
          ? await window.api.mcp.authenticate(serverId)
          : action === 'approve'
            ? await window.api.mcp.approve(serverId)
            : await window.api.mcp.disconnect(serverId)
      if (
        action === 'approve' &&
        result.ok &&
        servers.some(
          (item) =>
            item.id === serverId &&
            item.transport === 'streamable-http' &&
            item.catalogId === 'atlassian'
        ) &&
        result.statuses.some((item) => item.serverId === serverId && item.status === 'needs_auth')
      ) {
        result = await window.api.mcp.authenticate(serverId)
      }
      setStatuses(result.statuses)
      setTools(result.tools)
      publishConnectorIcons(result)
      // A cancelled approval is not an error; the status still says it needs approval.
      if (!result.ok && result.error)
        setActionError(
          result.statuses.some((item) => item.error === result.error) ? null : result.error
        )
      else if (!result.ok && action !== 'approve') {
        setActionError(`Could not ${action} this connector.`)
      }
    } finally {
      setActingOn(null)
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshStatuses(), 0)
    return () => window.clearTimeout(timer)
  }, [refreshStatuses])

  useEffect(() => {
    if (!statuses?.some((item) => item.status === 'authenticating') || actingOn) return
    const timer = window.setTimeout(() => void refreshStatuses(), 2500)
    return () => window.clearTimeout(timer)
  }, [statuses, actingOn, refreshStatuses])

  const update = (index: number, updater: (server: McpServerConfig) => McpServerConfig): void => {
    onChange(servers.map((server, itemIndex) => (itemIndex === index ? updater(server) : server)))
  }
  const add = (server: McpServerConfig): void => {
    onChange([...servers, server])
    setOpenIndex(servers.length)
    setAdding(false)
    setPasted('')
  }
  const pastedConnector = mcpConfigFromInput(pasted, servers)
  const suggestions = MCP_CONNECTOR_CATALOG.filter(
    (connector) =>
      !servers.some((server) => 'catalogId' in server && server.catalogId === connector.id)
  )

  return (
    <SettingsSection
      icon={Plug}
      title="Connectors"
      description="Tools from other apps and services, through MCP servers."
      actions={
        <>
          <button
            type="button"
            className="settings-ghost-action is-small is-icon"
            onClick={() => void refreshStatuses()}
            disabled={checking}
            aria-label="Check connections"
            title="Check connections"
          >
            <Refresh size={14} className={checking ? 'icon-spin' : ''} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="settings-secondary-action is-small"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            <Plus size={14} aria-hidden="true" /> Add connector
          </button>
        </>
      }
    >
      {adding && (
        <form
          className="mcp-add"
          onSubmit={(event) => {
            event.preventDefault()
            if (pastedConnector) add(pastedConnector)
          }}
        >
          <div className="mcp-add-line">
            <input
              className="mcp-code-input"
              autoFocus
              value={pasted}
              spellCheck={false}
              aria-label="Connector address or command"
              placeholder="https://mcp.example.com/mcp  or  npx -y some-mcp-server"
              onChange={(event) => setPasted(event.target.value)}
            />
            <button type="submit" className="settings-primary-action" disabled={!pastedConnector}>
              Add
            </button>
          </div>
          <p className="mcp-hint">
            {pastedConnector?.transport === 'streamable-http' &&
            pastedConnector.catalogId === 'atlassian'
              ? 'SideKick will use the official Atlassian connector and open your browser for sign-in when you connect.'
              : 'Paste a connector’s web address or a command that starts it on this computer.'}
          </p>
          {suggestions.length > 0 && (
            <div className="mcp-suggestions">
              <span>Or pick one</span>
              {suggestions.map((connector) => (
                <button
                  type="button"
                  key={connector.id}
                  title={connector.endpoint}
                  onClick={() => add(createCatalogMcpConfig(connector.id, servers))}
                >
                  <Plus size={12} aria-hidden="true" />{' '}
                  {connector.id === 'atlassian' ? 'Atlassian · Jira + Confluence' : connector.name}
                </button>
              ))}
            </div>
          )}
        </form>
      )}
      {servers.length === 0 && !adding && (
        <SettingsEmptyState
          icon={Plug}
          title="No connectors yet"
          description="SideKick works without them. Add one to give the agent tools from another app."
        />
      )}
      {servers.map((server, index) => {
        const repaired = catalogRepair(server)
        const enabled = server.enabled !== false
        const validationError = enabled ? validateMcpServerConfig(server) : null
        const status = statuses?.find((item) => item.serverId === server.id)
        const remote = server.transport === 'streamable-http'
        const oauth = remote && server.authentication === 'oauth'
        const atlassian = remote && server.catalogId === 'atlassian'
        const authState = status?.status
        const open = openIndex === index
        const busy = actingOn === server.id
        const serverTools = tools.filter((tool) => tool.serverId === server.id)
        const Icon = remote ? Globe : Terminal
        const name = server.name || 'Untitled connector'
        return (
          <div className={`mcp-connector${open ? ' is-open' : ''}`} key={`${server.id}-${index}`}>
            <div className="mcp-connector-row">
              <button
                type="button"
                className="mcp-connector-main"
                aria-expanded={open}
                onClick={() => setOpenIndex(open ? null : index)}
              >
                <span className="mcp-connector-icon" aria-hidden="true">
                  {status?.icon ? (
                    <ConnectorIcon icon={status.icon} size={18} />
                  ) : (
                    <Icon size={16} />
                  )}
                </span>
                <span className="mcp-connector-copy">
                  <strong>
                    {name}
                    {remote && server.catalogId && !atlassian && <em>Official</em>}
                  </strong>
                  {atlassian && (
                    <span className="mcp-hint">
                      Official Atlassian Remote MCP (Jira + Confluence)
                    </span>
                  )}
                  <small title={connectorSummary(server)}>
                    {atlassian ? server.url : connectorSummary(server) || 'Not set up yet'}
                  </small>
                </span>
              </button>
              {repaired !== server ? (
                <button
                  type="button"
                  className="settings-secondary-action is-small"
                  onClick={() => update(index, () => repaired)}
                >
                  Repair
                </button>
              ) : validationError ? (
                <span className="mcp-status mcp-status-error">
                  <i aria-hidden="true" />
                  Needs a fix
                </span>
              ) : !enabled ? null : status?.status === 'needs_approval' ? (
                <button
                  type="button"
                  className="settings-secondary-action is-small"
                  disabled={busy}
                  onClick={() => void runAuthAction(server.id, 'approve')}
                  title={
                    status.repair
                      ? 'Review the new official endpoint and connect again'
                      : 'Review exactly what this connector runs, then allow it'
                  }
                >
                  {busy
                    ? 'Waiting…'
                    : status.repair && atlassian
                      ? 'Repair'
                      : atlassian
                        ? 'Review and connect'
                        : 'Review and allow'}
                </button>
              ) : authState === 'authenticating' ? (
                <span className="mcp-status">Finish in browser…</span>
              ) : oauth &&
                (authState === 'needs_auth' ||
                  authState === 'auth_expired' ||
                  authState === 'auth_failed') ? (
                <button
                  type="button"
                  className="settings-secondary-action is-small"
                  disabled={busy}
                  onClick={() => void runAuthAction(server.id, 'connect')}
                >
                  {busy ? 'Finish in browser…' : mcpNextAction(authState)}
                </button>
              ) : status?.status === 'needs_auth' ? (
                <span className="mcp-status mcp-status-needs_auth">
                  <i aria-hidden="true" />
                  Needs sign-in
                </span>
              ) : status?.status === 'connected' ? (
                <span className="mcp-status mcp-status-connected">
                  <i aria-hidden="true" />
                  {status.toolCount === 1 ? '1 tool' : `${status.toolCount} tools`}
                </span>
              ) : status?.status === 'connecting' ? (
                <span className="mcp-status">Connecting…</span>
              ) : status && status.status !== 'disabled' ? (
                <span className="mcp-status mcp-status-error" title={status.error}>
                  <i aria-hidden="true" />
                  Can&apos;t connect
                </span>
              ) : statuses && !status ? (
                <span className="mcp-status">Save to connect</span>
              ) : null}
              <SettingsSwitch
                checked={enabled}
                label={`Use ${name}`}
                onChange={(next) => update(index, (current) => ({ ...current, enabled: next }))}
              />
              <button
                type="button"
                className="settings-ghost-action is-small is-icon mcp-connector-toggle"
                aria-label={open ? `Hide ${name} details` : `Show ${name} details`}
                aria-expanded={open}
                onClick={() => setOpenIndex(open ? null : index)}
              >
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </div>
            {enabled && status?.repair && (
              <p className="mcp-hint">
                The connector address changed. Review the new address and sign in again.
              </p>
            )}
            {enabled &&
              (authState === 'auth_failed' || authState === 'auth_expired') &&
              status?.error && (
                <p role="alert" className="settings-note error">
                  {status.error}
                </p>
              )}
            {open && (
              <div className="mcp-connector-details">
                {[validationError, status?.status === 'error' ? status.error : null]
                  .filter(Boolean)
                  .map((message) => (
                    <p key={message} className="settings-note error">
                      <CircleAlert size={14} aria-hidden="true" />
                      {message}
                    </p>
                  ))}
                <label className="mcp-field">
                  <span>Name</span>
                  <input
                    value={server.name}
                    placeholder="Filesystem"
                    onChange={(event) =>
                      update(index, (current) => ({ ...current, name: event.target.value }))
                    }
                  />
                </label>
                {server.transport === 'stdio' ? (
                  <>
                    <label className="mcp-field">
                      <span>Command</span>
                      <CommandLineField
                        server={server}
                        onChange={(command, args) =>
                          update(index, (current) =>
                            current.transport === 'stdio' ? { ...current, command, args } : current
                          )
                        }
                      />
                    </label>
                    <label className="mcp-field">
                      <span>
                        Folder to run in <em>optional</em>
                      </span>
                      <input
                        className="mcp-code-input"
                        value={server.cwd ?? ''}
                        spellCheck={false}
                        onChange={(event) =>
                          update(index, (current) =>
                            current.transport === 'stdio'
                              ? { ...current, cwd: event.target.value || undefined }
                              : current
                          )
                        }
                      />
                    </label>
                    {server.envKeys?.length ? (
                      <p className="mcp-hint">
                        Environment: {server.envKeys.join(', ')}. Values are stored encrypted and
                        never shown; change them with <code>sidekick mcp add --replace</code>.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <label className="mcp-field">
                    <span>Address</span>
                    <input
                      className="mcp-code-input"
                      value={server.url}
                      spellCheck={false}
                      disabled={Boolean(server.catalogId)}
                      placeholder="https://mcp.example.com/mcp"
                      onChange={(event) =>
                        update(index, (current) =>
                          current.transport === 'streamable-http'
                            ? { ...current, url: event.target.value }
                            : current
                        )
                      }
                    />
                  </label>
                )}
                {server.transport === 'streamable-http' && server.clientApp && (
                  <p className="mcp-hint">
                    Signs in with your OAuth app <code>{server.clientApp.clientId}</code>
                    {server.clientApp.hasClientSecret ? ', whose secret is stored encrypted' : ''}
                    {server.clientApp.redirectUrl ? (
                      <>
                        {' '}
                        and callback <code>{server.clientApp.redirectUrl}</code>
                      </>
                    ) : null}
                    . Change it with <code>sidekick mcp add --replace</code>.
                  </p>
                )}
                {server.transport === 'streamable-http' && !server.catalogId && (
                  <label className="mcp-option">
                    <span>
                      <strong>Sign in to this connector</strong>
                      <small>For one that opens a sign-in page in your browser.</small>
                    </span>
                    <SettingsSwitch
                      checked={server.authentication === 'oauth'}
                      onChange={(checked) =>
                        update(index, (current) =>
                          current.transport === 'streamable-http'
                            ? checked
                              ? { ...current, authentication: 'oauth' }
                              : { ...current, authentication: 'none', clientApp: undefined }
                            : current
                        )
                      }
                    />
                  </label>
                )}
                <label className="mcp-option">
                  <span>
                    <strong>Run read-only tools without asking</strong>
                    <small>SideKick still asks before a tool that can change something.</small>
                  </span>
                  <SettingsSwitch
                    checked={server.approvalMode === 'reads-auto'}
                    onChange={(checked) =>
                      update(index, (current) => ({
                        ...current,
                        approvalMode: checked ? 'reads-auto' : 'prompt'
                      }))
                    }
                  />
                </label>
                {serverTools.length > 0 && (
                  <div className="mcp-tools">
                    <span>Tools</span>
                    <ul>
                      {serverTools.map((tool) => (
                        <li key={tool.name} title={tool.description}>
                          {tool.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mcp-connector-footer">
                  <span className="mcp-hint">
                    ID <code>{server.id}</code>
                  </span>
                  {oauth && status?.status === 'connected' && (
                    <button
                      type="button"
                      className="settings-ghost-action is-small"
                      disabled={busy}
                      onClick={() => void runAuthAction(server.id, 'connect')}
                    >
                      Reconnect
                    </button>
                  )}
                  {oauth &&
                    (status?.status === 'connected' ||
                      status?.status === 'authenticating' ||
                      status?.status === 'error') && (
                      <button
                        type="button"
                        className="settings-ghost-action is-small"
                        disabled={busy}
                        onClick={() => void runAuthAction(server.id, 'disconnect')}
                      >
                        Disconnect
                      </button>
                    )}
                  <button
                    type="button"
                    className="settings-ghost-action is-small is-flush-end settings-remove-action"
                    onClick={() => {
                      onChange(servers.filter((_, itemIndex) => itemIndex !== index))
                      setOpenIndex(null)
                    }}
                  >
                    <Trash size={14} aria-hidden="true" /> Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
      {[saveValidationError, actionError].filter(Boolean).map((message) => (
        <p key={message} className="settings-note error" role="alert">
          <CircleAlert size={14} aria-hidden="true" />
          {message}
        </p>
      ))}
    </SettingsSection>
  )
}
