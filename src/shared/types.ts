// Shared types used across main and renderer processes

export interface ToolExecution {
  id: string
  tool: string
  args: Record<string, unknown>
  status: 'pending' | 'running' | 'success' | 'error'
  output?: string
  error?: string
  startTime: number
  endTime?: number
}

export interface ShellCommandResult {
  success: boolean
  exitCode: number
  stdout: string
  stderr: string
  error?: string
  commandId?: string
  cancelled?: boolean
  truncated?: boolean
  outputPath?: string
  /** Ran in a pseudo-terminal: `stdout` is the output as the terminal shows it. */
  terminal?: boolean
  /** The user stopped this command from SideKick, not the agent or a timeout. */
  stoppedByUser?: boolean
  /** Programs it started kept running after its terminal's shell exited, and it waited for them. */
  outlived?: boolean
}

export interface CommandExecutionRequest {
  id: string
  title: string
  command: string
  cwd?: string
  workspaceRoot?: string
  timeoutSecs: number
  background: boolean
  requestedAccess: 'auto' | 'confirm'
  authorizationToken?: string
}

export type ToolRisk = 'read' | 'write' | 'execute' | 'network'

export interface RuntimeToolDefinition<
  TArgs extends Record<string, unknown> = Record<string, unknown>
> {
  name: string
  description: string
  risk: ToolRisk
  validate: (args: unknown) => args is TArgs
}

export interface RuntimeToolContext {
  conversationId?: string
  workspacePath?: string
  signal?: AbortSignal
}

export interface RuntimeTool<
  TArgs extends Record<string, unknown>,
  TResult
> extends RuntimeToolDefinition<TArgs> {
  execute: (args: TArgs, context: RuntimeToolContext) => Promise<TResult>
}

interface McpServerConfigBase {
  id: string
  name: string
  /** Read-only automation is opt-in and still requires conservative tool annotations. */
  approvalMode: 'prompt' | 'reads-auto'
  enabled: boolean
}

export interface McpStdioServerConfig extends McpServerConfigBase {
  transport: 'stdio'
  command: string
  args?: string[]
  cwd?: string
  /**
   * Names of environment variables SideKick sets for this server. Their values are stored
   * encrypted by the main process and never reach the renderer or any command's output.
   */
  envKeys?: string[]
}

export interface McpHttpServerConfig extends McpServerConfigBase {
  transport: 'streamable-http'
  url: string
  authentication: 'none' | 'oauth'
  catalogId?: McpConnectorCatalogId
  /** An OAuth app the user registered themselves, for servers that refuse dynamic registration. */
  clientApp?: McpOAuthClientConfig
}

export interface McpOAuthClientConfig {
  clientId: string
  /** The secret itself is stored encrypted by the main process and never leaves it. */
  hasClientSecret?: boolean
  /** The exact loopback callback registered with the app; a random port is used without it. */
  redirectUrl?: string
}

export type McpServerConfig = McpStdioServerConfig | McpHttpServerConfig

export type McpConnectorCatalogId = 'atlassian' | 'notion' | 'airtable'

export interface McpToolAnnotations {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface McpToolInfo {
  serverId: string
  serverName: string
  name: string
  description?: string
  inputSchema: Record<string, unknown>
  annotations?: McpToolAnnotations
  approvalMode: McpServerConfig['approvalMode']
  /** Set only when the tool has its own icon; otherwise its server's applies. */
  icon?: McpIcon
}

/**
 * An icon a connector advertised, checked and downloaded by the main process. Both are image data
 * URLs, for a light and a dark background; they are the same when the server sent one icon.
 */
export interface McpIcon {
  light: string
  dark: string
}

export interface McpServerStatus {
  serverId: string
  serverName: string
  icon?: McpIcon
  status:
    | 'disabled'
    | 'connecting'
    | 'needs_auth'
    | 'authenticating'
    | 'auth_failed'
    | 'auth_expired'
    | 'needs_approval'
    | 'connected'
    | 'degraded'
    | 'error'
  toolCount: number
  error?: string
  repair?: boolean
  events?: string[]
}

export interface McpListResult {
  ok: boolean
  tools: McpToolInfo[]
  statuses: McpServerStatus[]
  error?: string
}

export interface BackgroundTask {
  id: string
  title: string
  command: string
  status: 'running' | 'success' | 'error' | 'cancelled'
  startedAt: number
  endedAt?: number
  result?: ShellCommandResult
}

export interface ToolDefinition {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: Record<
      string,
      {
        type: string
        description: string
        required?: boolean
      }
    >
    required?: string[]
  }
}

// Focus Chain types
export interface TodoItem {
  id: number
  title: string
  description: string
  status: 'not-started' | 'in-progress' | 'completed'
  /** The worker chat doing this step, shown as a chip with its live state. */
  sessionId?: string
}

export interface FocusChain {
  taskId: string
  conversationId: string
  todoList: TodoItem[]
  createdAt: number
  updatedAt: number
}
