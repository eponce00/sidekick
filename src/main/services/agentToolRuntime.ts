import type Database from 'better-sqlite3'
import { createHash } from 'crypto'
import { statSync } from 'fs'
import { delimiter, isAbsolute, join, relative, resolve } from 'path'
import { readFile, stat } from 'node:fs/promises'
import {
  locateWorkspacePath,
  OutsideProjectError,
  projectRelativePath,
  resolveSecureWorkspacePath,
  workspaceAbsolutePath,
  workspaceFolderRoots,
  workspaceFolders,
  workspacePathKey
} from '../utils/workspacePaths'
import {
  normalizeAgentToolParameters,
  type AgentToolDefinition
} from '../../shared/agentToolDefinitions'
import {
  mcpToolLabel,
  searchToolsTitle,
  type AgentToolCatalogOptions,
  type McpDirectoryEntry
} from '../../shared/agentToolCatalog'
import { mcpToolRisk } from '../../shared/mcp'
import {
  toolExecutionFailed,
  toolExecutionSucceeded,
  type AgentRunSurface,
  type McpToolOwner,
  type ToolDiagnostic,
  type ToolExecutionResult,
  type ToolWorkspaceChange
} from '../../shared/agentRuntime'
import type {
  McpServerConfig,
  McpServerStatus,
  McpToolInfo,
  TodoItem,
  ToolRisk
} from '../../shared/types'
import { getSkillById } from '../../shared/skills'
import type { AddedSkill } from '../../shared/skills/added'
import { personalSkillOwning } from './skillLibrary'
import {
  isWorkspaceMutationTool,
  WORKSPACE_MUTATION_TOOL_NAMES,
  workspaceMutationRequestFromTool,
  workspaceMutationResultForModel,
  workspaceMutationTargetPaths
} from '../../shared/workspaceMutations'
import { credentialRedactor } from './credentialRedaction'
import { executeWorkspaceMutation } from './workspaceMutationService'
import { WorkspaceReadService } from './workspaceReadService'
import { pdfPagesLabel, PdfReadError, readPdf } from './pdfReader'
import { saveViewedImagePreview } from './viewedImagePreviews'
import { workspaceFileVersion } from '../utils/workspaceFileVersion'
import { CommandService, type OwnedBackgroundTask } from './commandService'
import { commandOutputForModel } from './commandOutputForModel'
import type { TerminalModelRead } from './terminalSessions'
import {
  MAX_TERMINAL_INPUT_LENGTH,
  terminalSessionIsLive,
  type TerminalSessionSummary
} from '../../shared/terminalSessions'
import {
  MAX_AGENT_CONDITIONAL_WAIT_SECONDS,
  MAX_AGENT_WAIT_SECONDS,
  agentWaitTitle,
  waitForAgentDelay
} from '../../shared/agentWait'
import type { OfficeHelperService } from './officeHelperService'
import { McpClientManager } from './mcpClientManager'
import {
  DEFAULT_TOOL_OUTPUT_TOKENS,
  ToolOutputStore,
  type ToolOutputPolicy
} from './toolOutputStore'
import type { AgentCredentialContext, AgentKernelToolRouter } from './agentRunKernel'
import { AgentToolExecutionError, type AgentToolExecutionContext } from './agentToolRegistry'
import { resolveWorkspaceInstructionsForPath } from './workspaceRules'
import type {
  CodeIntelligenceInput,
  WorkspaceVerificationTerminalController
} from '../../shared/verification'
import { LanguageIntelligenceService } from './languageIntelligence/languageIntelligenceService'
import {
  WorkspaceVerificationService,
  type WorkspaceCommandSnapshot
} from './workspaceVerificationService'
import { AgentToolHandlerRegistry } from './agentToolHandlerRegistry'
import { registerCoreToolHandlers } from './agentCoreToolHandlers'
import { registerWebToolHandlers } from './agentWebToolHandlers'
import { registerConversationToolHandlers } from './agentConversationToolHandlers'
import {
  PROVIDER_REQUEST_KEY_TOOL,
  SETTINGS_PROPOSE_CHANGE_TOOL,
  SETTINGS_READ_TOOL
} from '../../shared/appSettingsTools'
import {
  registerSettingsToolHandlers,
  type AppSettingsToolAccess
} from './agentSettingsToolHandlers'
import { fileChangeApprovalPreview } from './agentFileChangePreview'
import { registerScheduleToolHandlers, type ScheduleToolAccess } from './agentScheduleToolHandlers'
import { scheduleToolTitle } from '../../shared/scheduleTools'
import {
  registerCredentialToolHandlers,
  type CredentialToolAccess
} from './agentCredentialToolHandlers'
import { registerHttpToolHandlers } from './agentHttpToolHandlers'
import { credentialApprovalFor, credentialReference, credentialRequestsFor } from './credentialUses'
import { credentialVariableRefusal, simpleCommandProgram } from '../../shared/credentials'
import { registerSkillToolHandlers } from './agentSkillToolHandlers'
import type { ArtifactInspectorLike } from './artifactInspector'
import type { InspectedArtifactType } from '../../shared/artifactInspection'
import { registerMcpToolHandlers } from './agentMcpToolHandlers'
import { registerVisionToolHandlers } from './agentVisionToolHandlers'
import { registerComputerToolHandlers } from './agentComputerToolHandlers'
import type { ChromeUseService } from './chromeUseService'
import type { ComputerUseService } from './computerUseService'
import { externalImageApprovalForMode } from './externalImageApproval'
import type { PermissionMode } from '../../shared/permissions'
import {
  AgentBrowserSessionManager,
  browserScope,
  registerBrowserToolHandlers,
  webMcpCallAccess
} from './agentBrowserToolHandlers'
import { webMcpSite } from '../../shared/webMcp'
import type { NativeBrowserSessionService } from './nativeBrowserSessionService'
import { shellCommandHint } from './shellCommandHints'

/** Starts, messages and lists other chats for a conversation run; see SessionService. */
export interface AgentSessionToolHandler {
  role: 'manager' | 'worker'
  execute(
    name: string,
    args: Record<string, unknown>,
    context: AgentToolExecutionContext
  ): Promise<unknown>
}

export const SESSION_TOOL_NAMES = [
  'start_session',
  'send_message',
  'list_sessions',
  'stop_session',
  'import_attachment'
] as const

export interface AgentGoalToolHandler {
  execute(args: Record<string, unknown>, context: AgentToolExecutionContext): Promise<unknown>
  onTodosUpdated?(todos: TodoItem[]): void
}

export interface AgentPlanToolHandler {
  stage: () => import('../../shared/agentPlans').AgentPlanStage
  complete: (completion: unknown) => {
    accepted: boolean
    errors: string[]
    completion?: import('../../shared/agentPlans').AgentPlanCompletion
  }
}

/** What an artifact builder returns: the version it settled on and how it got there. */
export interface ArtifactBuildResult {
  childRunId: string
  artifact: { type: InspectedArtifactType; title: string; code: string }
  /** Every version rendered, the agent's first included. */
  versions: number
  status: 'completed' | 'failed' | 'cancelled'
}

export interface AgentChildRunLauncher {
  launch(
    task: string,
    context: string | undefined,
    parent: AgentToolExecutionContext
  ): Promise<unknown>
  /**
   * Refines an artifact out of the chat's sight: a builder run renders it,
   * reviews what it shows, and fixes defects until it is right or out of turns.
   */
  buildArtifact(
    first: {
      artifact: { type: InspectedArtifactType; title: string; code: string }
      /** How the first version rendered, as the agent would have been told. */
      review: ToolExecutionResult
    },
    parent: AgentToolExecutionContext
  ): Promise<ArtifactBuildResult>
}

export interface AgentToolRuntimeSessionInput {
  permissionMode?: PermissionMode
  runId: string
  /** The chat the run replies in: what the agent read in its earlier replies still counts. */
  conversationId?: string
  surface: AgentRunSurface
  workspaceRoot?: string
  webSearchEnabled: boolean
  /** Enable SideKick's built-in visual browser for this model/run. */
  browserEnabled?: boolean
  /** Operating other apps on this computer. Only ever set from the user's settings. */
  computer?: { service: ComputerUseService; vision: boolean }
  /** Working in the user's own Chrome. Only ever set from the user's settings. */
  chrome?: { service: ChromeUseService; manager: AgentBrowserSessionManager }
  /** Page images one PDF read may attach: the provider's image budget, or 0 for a text model. */
  pageImages?: number
  /** The previous reply made an artifact, so the web-artifacts guidance is already in history. */
  artifactContinuation?: boolean
  /**
   * This run is an artifact's builder, starting from this version: its create_artifact renders
   * directly, never through another builder, and it may edit the version in place.
   */
  artifactBuilder?: { type: InspectedArtifactType; title: string; code: string }
  /** The current version of each artifact earlier replies made, by title, oldest first. */
  conversationArtifacts?: () => ReadonlyMap<
    string,
    { type: InspectedArtifactType; title: string; code: string }
  >
  editingDialect?: AgentToolCatalogOptions['editingDialect']
  capabilities?: AgentToolCatalogOptions['capabilities']
  persistentSkillIds?: readonly string[]
  /** Skills found on disk that this run may load, and how to read one's instructions. */
  addedSkills?: {
    skills: readonly AddedSkill[]
    instructions: (skill: AddedSkill) => Promise<string>
  }
  /** Connector tools an earlier run in the chat enabled, by function name. */
  persistentMcpTools?: readonly string[]
  mcpConfigs?: readonly McpServerConfig[]
  sessions?: AgentSessionToolHandler
  goal?: AgentGoalToolHandler
  plan?: AgentPlanToolHandler
  instructionScopeId?: string
  /**
   * Called before a tool may change files, with the project folders it may change: History
   * captures each one, and another run writing there refuses the change.
   */
  onWorkspaceWillMutate?: (folderRoots: readonly string[]) => Promise<void>
}

export interface AgentToolRuntimeSession {
  catalog: () => AgentToolCatalogOptions
  router: AgentKernelToolRouter
  persistentSkillIds: () => string[]
  persistentMcpTools: () => string[]
  verificationController?: WorkspaceVerificationTerminalController
}

interface AgentToolRuntimeSessionState {
  codeIntelligenceRisk: ToolRisk
  baselineRevision: number
}

function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number)
    ? Math.max(minimum, Math.min(maximum, Math.trunc(number)))
    : fallback
}

/** How long a reply to command input waits for the program to react before reading it. */
const COMMAND_INPUT_SETTLE_MS = 1_500
/** Chats whose read receipts are kept for their next reply. */
const MAX_CONVERSATION_RECEIPTS = 50
/** How many connector tools a chat keeps enabled between runs: the ones it called most recently. */
const MAX_PERSISTENT_MCP_TOOLS = 10
/** The whole file is parsed in memory; the model providers' own PDF limits are 32-50 MB. */
const MAX_PDF_READ_BYTES = 100 * 1024 * 1024

function backgroundNote(task: OwnedBackgroundTask): string {
  if (task.detached === 'waiting_for_input') {
    return (
      `The command stopped at a prompt and is waiting for input, so it now runs in the background as task ${task.id}; ` +
      'its last lines are below. Answer with send_command_input, read more with read_command_output, or stop it ' +
      'with cancel_background_task. Ask the user instead when the answer is their decision or a secret.'
    )
  }
  if (task.detached === 'user') {
    return `The user moved this command to the background; it keeps running as task ${task.id}. You will be told when it ends; check on it with read_command_output.`
  }
  if (task.detached === 'user_message') {
    return (
      `The user sent you a message while this command ran, so it goes on in the background as task ${task.id}; ` +
      'below is what it printed so far. Read the message and act on it. You will be told when the command ends; ' +
      'wait for it with its task ID, or stop it with cancel_background_task if the message makes it unnecessary.'
    )
  }
  if (task.detached === 'still_running') {
    return (
      `The command was still running when its time was up, so it goes on in the background as task ${task.id}; ` +
      'below is what it printed so far. Keep working and you will be told when it ends, or call wait with ' +
      'its task ID to wait for it. Stop it with cancel_background_task if it is stuck.'
    )
  }
  return `Running in the background as task ${task.id}. You will be told when it ends; read its output with read_command_output, or wait for it with wait.`
}

// eslint-disable-next-line no-control-regex
const TERMINAL_CONTROL = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g

/** What woke a wait, as the model is told. */
type WaitWake =
  | { woke: 'task_ended' | 'waiting_for_input' | 'pattern_matched'; task: TerminalSessionSummary }
  | { woke: 'user_message' }

function stringList(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  return [...new Set(values.filter((item): item is string => typeof item === 'string' && !!item))]
}

/** Terminal text as the model reads it: plain lines under a tag, never a JSON string. */
function outputBlock(text: string): string {
  return text ? `<output>\n${text}${text.endsWith('\n') ? '' : '\n'}</output>` : 'No new output.'
}

/** Earlier lines a read left out are marked read; only a larger `lines` or a pattern reaches them. */
function omittedLinesNote(omitted: number | undefined): string[] {
  return omitted
    ? [
        `${omitted} earlier lines are not shown and now count as read; to see them, read again with mode "tail" and a larger lines value (up to 400) or a pattern.`
      ]
    : []
}

function commandReadContent(read: TerminalModelRead): string {
  return [
    `Task ${read.id}: ${read.state.replaceAll('_', ' ')}` +
      (read.exitCode !== undefined ? `, exit code ${read.exitCode}` : ''),
    ...omittedLinesNote(read.omittedLines),
    outputBlock(read.text)
  ].join('\n')
}

/** A command that went on in the background, with what it printed so far. */
function backgroundContent(task: OwnedBackgroundTask): string {
  return [
    `Background task ${task.id}: ${task.status}`,
    backgroundNote(task),
    ...(task.recentOutput ? [outputBlock(task.recentOutput)] : [])
  ].join('\n')
}

/**
 * The file a bare program name runs, looked up as a shell would: each PATH directory, and on
 * Windows the working directory first, with each PATHEXT extension.
 */
export function resolveProgram(
  program: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const windows = process.platform === 'win32'
  const directories = [
    ...(windows ? [cwd] : []),
    ...(env.PATH ?? '')
      .split(delimiter)
      .filter(Boolean)
      .map((directory) => resolve(cwd, directory))
  ]
  const extensions = windows
    ? ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)]
    : ['']
  for (const directory of directories) {
    for (const extension of extensions) {
      const candidate = join(directory, `${program}${extension}`)
      try {
        if (statSync(candidate).isFile()) return candidate
      } catch {
        // Not here; keep looking.
      }
    }
  }
  return null
}

/** The project folders a change to these paths touches; a path outside them adds none. */
function mutationFolderRoots(workspaceRoot: string, paths: readonly string[]): string[] {
  const roots = new Set<string>()
  for (const path of paths) {
    try {
      roots.add(locateWorkspacePath(workspaceRoot, path).root)
    } catch {
      // The mutation service refuses it before anything is written.
    }
  }
  return roots.size ? [...roots] : [resolve(workspaceRoot)]
}

function isInside(path: string, root: string): boolean {
  const offset = relative(root, path)
  return Boolean(offset) && !offset.startsWith('..') && !isAbsolute(offset)
}

function stringArg(args: Record<string, unknown>, key: string, fallback = ''): string {
  return typeof args[key] === 'string' ? args[key] : fallback
}

function mcpNameSegment(value: string): string {
  const readable = value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 18) || 'unnamed'
  const digest = createHash('sha256').update(value).digest('hex').slice(0, 8)
  return `${readable}_${digest}`
}

export function mcpFunctionName(tool: Pick<McpToolInfo, 'serverId' | 'name'>): string {
  return `mcp__${mcpNameSegment(tool.serverId)}__${mcpNameSegment(tool.name)}`
}

const MCP_STATUS_PROBLEMS: Partial<Record<McpServerStatus['status'], string>> = {
  needs_auth: 'needs the user to sign in, in Settings',
  auth_expired: 'needs the user to reconnect in Settings because sign-in expired',
  auth_failed: 'sign-in did not finish. Retry Connect in Settings',
  authenticating: 'waiting for the user to sign in in the browser',
  needs_approval: 'needs the user to approve it, in Settings'
}

/** Each enabled connector with its tools, or why the run can't use it. */
export function mcpDirectoryFor(listed: {
  tools: readonly McpToolInfo[]
  statuses: readonly McpServerStatus[]
}): McpDirectoryEntry[] {
  return listed.statuses
    .filter(({ status }) => status !== 'disabled')
    .map(({ serverId, serverName, status, error }) =>
      status === 'connected'
        ? {
            server: serverName,
            tools: listed.tools.filter((tool) => tool.serverId === serverId).map(({ name }) => name)
          }
        : {
            server: serverName,
            tools: [],
            problem: MCP_STATUS_PROBLEMS[status] ?? error ?? `connector is ${status}`
          }
    )
}

function mcpDefinition(tool: McpToolInfo): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name: mcpFunctionName(tool),
      description: `[MCP: ${tool.serverName}] ${tool.description || tool.name}`,
      parameters: normalizeAgentToolParameters(tool.inputSchema)
    }
  }
}

/** Longest edit text kept in the run ledger; later turns replay it as the model's own call. */
export const MAX_RECORDED_EDIT_CHARACTERS = 16_000

function recordedEditText(value: string): string {
  return value.length > MAX_RECORDED_EDIT_CHARACTERS
    ? `${value.slice(0, MAX_RECORDED_EDIT_CHARACTERS)}\n[${(value.length - MAX_RECORDED_EDIT_CHARACTERS).toLocaleString('en-US')} more characters were not kept]`
    : value
}

export function safeToolArguments(
  name: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  if (name === 'office_preflight') return { workflow: stringArg(args, 'workflow') }
  if (name === 'office_validate') return { path: stringArg(args, 'path') }
  if (isWorkspaceMutationTool(name)) {
    // Keep the tool's own argument names and (bounded) text. Follow-up turns replay these
    // calls; a byte-count stand-in taught models to call apply_patch with patch_bytes.
    const text = (key: string) =>
      key in args ? { [key]: recordedEditText(stringArg(args, key)) } : {}
    return {
      ...('file_path' in args ? { file_path: args.file_path } : {}),
      ...('replace_all' in args ? { replace_all: args.replace_all } : {}),
      ...text('old_string'),
      ...text('new_string'),
      ...text('patch'),
      ...text('content')
    }
  }
  if (name === 'shell') {
    return {
      title: args.title,
      command: stringArg(args, 'command').slice(0, 2_000),
      cwd: args.cwd,
      timeout: args.timeout,
      background: args.background,
      accessLevel: args.accessLevel,
      // Variable names and aliases only; values never enter the arguments.
      ...(args.secrets && typeof args.secrets === 'object' ? { secrets: args.secrets } : {})
    }
  }
  if (name === 'browser_type') {
    const { value: _value, ...safe } = args
    return {
      ...safe,
      value_redacted: true,
      value_bytes: Buffer.byteLength(stringArg(args, 'value'))
    }
  }
  if (name === 'browser_fill_form') {
    const fields = Array.isArray(args.fields) ? args.fields : []
    return {
      fields: fields.map((raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { invalid: true }
        const field = raw as Record<string, unknown>
        const safe = {
          kind: field.kind,
          ref: field.ref,
          selector: field.selector,
          text: field.text
        }
        if ('value' in field) {
          return {
            ...safe,
            value_redacted: true,
            value_bytes: Buffer.byteLength(typeof field.value === 'string' ? field.value : '')
          }
        }
        if ('values' in field) {
          const values = Array.isArray(field.values)
            ? field.values.filter((value): value is string => typeof value === 'string')
            : []
          return {
            ...safe,
            values_redacted: true,
            value_count: values.length,
            values_bytes: values.reduce((sum, value) => sum + Buffer.byteLength(value), 0)
          }
        }
        return { ...safe, checked_redacted: 'checked' in field }
      })
    }
  }
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [
      key,
      // The preview also reaches the model through replayed history, where a
      // bare ellipsis read as part of the value and was copied into new calls.
      typeof value === 'string' && value.length > 2_000
        ? `${value.slice(0, 2_000)}… [${value.length - 2_000} more characters not kept]`
        : value
    ])
  )
}

export class AgentToolRuntime {
  private childLauncher?: AgentChildRunLauncher
  private artifactInspector?: ArtifactInspectorLike
  private appSettings?: AppSettingsToolAccess
  private credentials?: CredentialToolAccess
  private schedules?: ScheduleToolAccess
  private readonly recordedBackgroundVerification = new Set<string>()
  private readonly backgroundVerificationSnapshots = new Map<string, WorkspaceCommandSnapshot>()
  private readonly languageIntelligence: LanguageIntelligenceService
  private readonly verification: WorkspaceVerificationService
  readonly browser?: AgentBrowserSessionManager

  constructor(
    private readonly db: Database.Database,
    private readonly workspaceReads: WorkspaceReadService,
    private readonly commands: CommandService,
    private readonly outputs: ToolOutputStore,
    private readonly mcp: McpClientManager,
    languageIntelligence?: LanguageIntelligenceService,
    verification?: WorkspaceVerificationService,
    browser?: NativeBrowserSessionService,
    private readonly officeHelpers?: OfficeHelperService
  ) {
    this.languageIntelligence = languageIntelligence ?? new LanguageIntelligenceService()
    this.verification = verification ?? new WorkspaceVerificationService(db)
    this.browser = browser ? new AgentBrowserSessionManager(browser) : undefined
  }

  private computerUse: ComputerUseService | undefined
  /** Waits in a run that end when the user sends it a message. */
  private readonly userMessageWaiters = new Map<string, Set<() => void>>()
  /**
   * The file versions the agent last read or wrote, per chat and project. Kept per reply, a
   * follow-up such as "now rename it" was refused for files the agent itself wrote one reply
   * earlier until it read them again. A version is the file's content hash, so a file changed
   * since is still refused as stale.
   */
  private readonly conversationReceipts = new Map<string, Map<string, string>>()

  setChildLauncher(launcher: AgentChildRunLauncher): void {
    this.childLauncher = launcher
  }

  /** Lets create_artifact render what it made and show the model the result. */
  setArtifactInspector(inspector: ArtifactInspectorLike): void {
    this.artifactInspector = inspector
  }

  /** Lets the agent read and propose changes to SideKick's own settings. */
  setAppSettings(access: AppSettingsToolAccess): void {
    this.appSettings = access
  }

  setCredentials(access: CredentialToolAccess): void {
    this.credentials = access
  }

  /** Lets the agent list the user's schedules and, with approval each time, change them. */
  setSchedules(access: ScheduleToolAccess): void {
    this.schedules = access
  }

  private receiptsFor(input: AgentToolRuntimeSessionInput): Map<string, string> {
    if (!input.conversationId || !input.workspaceRoot) return new Map()
    const key = `${input.conversationId}|${input.workspaceRoot}`
    const receipts = this.conversationReceipts.get(key) ?? new Map<string, string>()
    // Most recently used last; only the latest chats are kept.
    this.conversationReceipts.delete(key)
    this.conversationReceipts.set(key, receipts)
    while (this.conversationReceipts.size > MAX_CONVERSATION_RECEIPTS) {
      this.conversationReceipts.delete(this.conversationReceipts.keys().next().value!)
    }
    return receipts
  }

  /**
   * Drops what a chat's replies read or wrote. A rewind, retry or edit takes those replies out of
   * the history, so the next reply must read a file again before changing it even when the file's
   * content is unchanged.
   */
  forgetConversation(conversationId: string): void {
    const prefix = `${conversationId}|`
    for (const key of [...this.conversationReceipts.keys()]) {
      if (key.startsWith(prefix)) this.conversationReceipts.delete(key)
    }
  }

  async createSession(input: AgentToolRuntimeSessionInput): Promise<AgentToolRuntimeSession> {
    const activeSkillIds = new Set(input.persistentSkillIds ?? [])
    const officeSession = this.officeHelpers?.session(input.workspaceRoot)
    const readReceipts = this.receiptsFor(input)
    const mcpByFunction = new Map<string, McpToolInfo>()
    const mcpToolLabels: Record<string, string> = {}
    const mcpToolOwners: Record<string, McpToolOwner> = {}
    const enabledMcpByFunction = new Map<string, McpToolInfo>()
    const unavailableMcpNames = new Set<string>()
    // The chat's connector tools, least recently called first. A tool a search only listed does
    // not join it, so one broad search does not leave its schemas in every later request.
    const calledMcpNames = [...(input.persistentMcpTools ?? [])]
    const baselineRevision = this.verification.beginSession(input.workspaceRoot)
    // Every project folder can start its own language servers; one the project ships itself runs
    // its code, so any such folder makes the tool a command.
    const intelligenceStatuses = input.workspaceRoot
      ? workspaceFolderRoots(input.workspaceRoot).map((root) =>
          this.languageIntelligence.workspaceStatus(root)
        )
      : []
    const codeIntelligenceAvailable = intelligenceStatuses.some((status) => status.available)
    const sessionState: AgentToolRuntimeSessionState = {
      codeIntelligenceRisk: intelligenceStatuses.some((status) =>
        status.availableServers.some((server) => server.origin === 'workspace')
      )
        ? 'execute'
        : 'read',
      baselineRevision
    }
    const mcpDirectory: McpDirectoryEntry[] = []
    if (input.mcpConfigs?.length) {
      await this.mcp.sync([...input.mcpConfigs])
      const listed = await this.mcp.listTools()
      for (const tool of listed.tools) {
        const name = mcpFunctionName(tool)
        mcpByFunction.set(name, tool)
        mcpToolLabels[name] = mcpToolLabel(tool.serverName, tool.name)
        mcpToolOwners[name] = { serverId: tool.serverId, tool: tool.name }
      }
      // A tool found once stays usable for the rest of the chat, as long as its connector has it.
      for (const name of input.persistentMcpTools ?? []) {
        const tool = mcpByFunction.get(name)
        if (tool) enabledMcpByFunction.set(name, tool)
        else if (
          // A connector that is offline, starting or signed out has no tools to offer right now,
          // so the chat keeps its choice until the connector answers again.
          listed.statuses.some(
            ({ serverId, status }) =>
              status !== 'connected' &&
              status !== 'disabled' &&
              name.startsWith(`mcp__${mcpNameSegment(serverId)}__`)
          )
        )
          unavailableMcpNames.add(name)
      }
      mcpDirectory.push(...mcpDirectoryFor(listed))
    }
    const browserOf = (conversationId: string): AgentBrowserSessionManager =>
      input.chrome?.service.inChrome.has(conversationId) ? input.chrome.manager : this.browser!
    const handlers = new AgentToolHandlerRegistry()
    registerCoreToolHandlers(handlers, this.outputs)
    registerWebToolHandlers(handlers, this.outputs)
    registerHttpToolHandlers(handlers, {
      outputs: this.outputs,
      credentials: () => this.credentials?.uses
    })
    registerVisionToolHandlers(handlers, externalImageApprovalForMode(input.permissionMode))
    if (input.computer) {
      this.computerUse = input.computer.service
      registerComputerToolHandlers(handlers, input.computer.service, this.outputs, {
        vision: input.computer.vision
      })
    }
    if (input.browserEnabled === true && this.browser) {
      registerBrowserToolHandlers(handlers, this.browser, this.outputs, {
        credentials: () => this.credentials?.uses,
        ...(input.chrome ? { chrome: input.chrome } : {})
      })
    }
    registerConversationToolHandlers(handlers, this.db, { goal: input.goal, plan: input.plan })
    if (this.appSettings) registerSettingsToolHandlers(handlers, this.appSettings)
    const scheduleTools = this.schedules
      ? registerScheduleToolHandlers(handlers, this.schedules, {
          permissionMode: input.permissionMode
        })
      : undefined
    if (this.credentials) registerCredentialToolHandlers(handlers, this.credentials)
    registerSkillToolHandlers(handlers, {
      activeSkillIds,
      addedSkills: input.addedSkills,
      officeHelpersAvailable: () => officeSession?.available() ?? false,
      readReceipts,
      childLauncher: () => this.childLauncher,
      artifactInspector: () => this.artifactInspector,
      // The visual browser is enabled exactly when the model accepts images.
      visionEnabled: input.browserEnabled === true,
      artifactContinuation: input.artifactContinuation === true,
      // A chat's artifacts are refined out of sight; a builder renders its own directly.
      buildArtifacts: input.surface === 'conversation' && !input.artifactBuilder,
      builderArtifact: input.artifactBuilder,
      conversationArtifacts: input.conversationArtifacts
    })
    handlers.register(
      ['office_preflight', 'office_validate'],
      async ({ name, title, arguments: args, context }) => {
        if (!officeSession?.available())
          return toolExecutionFailed({
            title,
            code: 'unsupported',
            message: 'Direct Office helpers are not configured for this host run'
          })
        try {
          const targetPath = name === 'office_validate' ? stringArg(args, 'path') : ''
          const isDirectory =
            name === 'office_validate'
              ? (
                  await stat(
                    await resolveSecureWorkspacePath(this.requireWorkspace(input), targetPath)
                  )
                ).isDirectory()
              : true
          const instructions = await this.scopedInstructions(input, targetPath, isDirectory, false)
          if (instructions.retryRequired)
            return this.success(
              title,
              { executed: false, retryRequired: true },
              instructions.content
            )
          const receipt = await officeSession.execute(name, args, context, [...activeSkillIds])
          if ('outcome' in receipt && receipt.outcome === 'cancelled')
            return toolExecutionFailed({
              title,
              code: 'cancelled',
              status: 'cancelled',
              message: 'Office helper execution cancelled'
            })
          if ('outcome' in receipt && receipt.outcome === 'timed_out')
            return toolExecutionFailed({
              title,
              code: 'timeout',
              message: 'Office helper execution timed out'
            })
          if (
            !('outcome' in receipt) ||
            receipt.outcome !== 'exited' ||
            !receipt.report ||
            receipt.report.status === 'unusable_output'
          )
            return toolExecutionFailed({
              title,
              code: 'command_failed',
              message: 'Office helper did not produce a usable result'
            })
          return toolExecutionSucceeded({
            title,
            data: { helper: receipt.helper, report: receipt.report },
            modelContent:
              instructions.content +
              JSON.stringify({ helper: receipt.helper, report: receipt.report })
          })
        } catch {
          return toolExecutionFailed({
            title,
            code: 'command_failed',
            message:
              'Office helper request is invalid, unavailable, or its trusted configuration changed'
          })
        }
      }
    )
    registerMcpToolHandlers(handlers, {
      mcp: this.mcp,
      available: mcpByFunction,
      directory: mcpDirectory,
      enabled: enabledMcpByFunction,
      onCalled: (name) => {
        const known = calledMcpNames.indexOf(name)
        if (known >= 0) calledMcpNames.splice(known, 1)
        calledMcpNames.push(name)
      },
      readReceipts,
      outputs: this.outputs
    })
    handlers.register(
      [
        'read',
        'code_intelligence',
        'shell',
        'wait',
        'list_background_tasks',
        'cancel_background_task',
        'read_command_output',
        'send_command_input'
      ],
      ({ name, arguments: args, context }) =>
        this.execute(input, readReceipts, sessionState, name, args, context)
    )
    for (const mutation of WORKSPACE_MUTATION_TOOL_NAMES) {
      handlers.register(
        mutation,
        ({ name, arguments: args, context }) =>
          this.execute(input, readReceipts, sessionState, name, args, context),
        {
          // The card shows the change against the files as they are when it is asked.
          preview: async (args) =>
            input.workspaceRoot
              ? fileChangeApprovalPreview(input.workspaceRoot, mutation, args)
              : undefined
        }
      )
    }
    if (input.sessions) {
      handlers.register([...SESSION_TOOL_NAMES], ({ name, arguments: args, context }) =>
        this.execute(input, readReceipts, sessionState, name, args, context)
      )
    }
    // A connector tool's result and approval card name the connector and the tool, as its step does.
    const toolTitle = (name: string, args: Record<string, unknown>): string =>
      Object.hasOwn(mcpToolLabels, name) ? mcpToolLabels[name] : this.title(name, args)
    const catalog = (): AgentToolCatalogOptions => ({
      surface: input.surface,
      sessionRole: input.sessions?.role,
      workspaceRoot: input.workspaceRoot,
      webSearchEnabled: input.webSearchEnabled,
      browserEnabled: input.browserEnabled === true && Boolean(this.browser),
      computerEnabled: Boolean(input.computer),
      chromeEnabled: input.browserEnabled === true && Boolean(input.chrome),
      activeSkillIds: [...activeSkillIds],
      officeHelpersAvailable: officeSession?.available() ?? false,
      capabilities: input.capabilities,
      mcpDirectory,
      mcpTools: [...enabledMcpByFunction.values()].map(mcpDefinition),
      mcpToolRisks: Object.fromEntries(
        [...enabledMcpByFunction.entries()].map(([name, tool]) => [name, mcpToolRisk(tool)])
      ),
      mcpToolLabels,
      mcpToolOwners,
      goalEnabled: Boolean(input.goal),
      planStage: input.plan?.stage() ?? 'inactive',
      codeIntelligenceAvailable,
      codeIntelligenceRisk: sessionState.codeIntelligenceRisk,
      editingDialect: input.editingDialect
    })
    // A model that can see pages is asked to look at what it changed before it finishes.
    const verificationController = this.verification.createTerminalController(
      input.runId,
      input.workspaceRoot,
      baselineRevision,
      { visualCheck: catalog().browserEnabled === true && input.surface === 'conversation' }
    )
    // A sign-in is checked against the page the conversation's browser is on. When that cannot be
    // read, the address is empty, so the use is refused rather than run without its approval.
    const credentialRequests = (
      name: string,
      args: Record<string, unknown>,
      context: AgentCredentialContext
    ) =>
      credentialRequestsFor(
        name,
        args,
        context,
        name === 'browser_sign_in' && this.browser
          ? browserOf(browserScope(context)).activeAddress(browserScope(context))
          : undefined
      )
    return {
      catalog,
      persistentSkillIds: () =>
        [...activeSkillIds].filter((id) => getSkillById(id)?.activationScope === 'conversation'),
      persistentMcpTools: () =>
        calledMcpNames
          .filter((name) => enabledMcpByFunction.has(name) || unavailableMcpNames.has(name))
          .slice(-MAX_PERSISTENT_MCP_TOOLS),
      verificationController,
      router: {
        execute: async (name, args, context) => {
          const title = toolTitle(name, args)
          const result = await handlers.execute({ name, title, arguments: args, context })
          if (
            name.startsWith('browser_') &&
            result.status === 'success' &&
            result.media?.some((item) => item.type === 'image')
          )
            verificationController?.recordVisualLook?.()
          return result
        },
        title: toolTitle,
        safeArguments: safeToolArguments,
        approvalPreview: (name, args, context) => handlers.preview(name, args, context),
        requestedAccess: (name, args, context) =>
          name === 'browser_call_webmcp_tool' && this.browser
            ? webMcpCallAccess(
                browserOf(browserScope(context)),
                browserScope(context),
                args,
                context
              )
            : scheduleTools?.requestedAccess(name, args, context),
        credentialApproval: (name, args, context) => {
          const uses = this.credentials?.uses
          return uses
            ? credentialApprovalFor(uses, credentialRequests(name, args, context))
            : undefined
        },
        credentialApproved: (name, args, context) => {
          for (const request of credentialRequests(name, args, context)) {
            this.credentials?.uses?.permit(request)
          }
        },
        credentialDenied: (name, args, context) => {
          for (const request of credentialRequests(name, args, context)) {
            this.credentials?.uses?.denied(request)
          }
        },
        releaseRun: (runId) => {
          this.credentials?.uses?.releaseRun(runId)
          input.computer?.service.runEnded(input.conversationId ?? runId)
          input.chrome?.service.runEnded(input.conversationId ?? runId)
        },
        ...(this.browser
          ? {
              reserveBrowserForHumanCheck: async (conversationId: string) => {
                const session = await browserOf(conversationId).reserveForHumanCheck(conversationId)
                // It's the user's to do, and they may not be looking at Chrome.
                if (browserOf(conversationId) !== this.browser) {
                  input.chrome?.service.showToUser(conversationId)
                }
                return session
              },
              waitForBrowserHumanCheck: (
                conversationId: string,
                expectedSessionId: string,
                signal: AbortSignal
              ) =>
                browserOf(conversationId).waitForHumanCheck(
                  conversationId,
                  expectedSessionId,
                  signal
                ),
              releaseBrowserHumanCheck: (conversationId: string, expectedSessionId: string) =>
                browserOf(conversationId).releaseHumanCheck(conversationId, expectedSessionId)
            }
          : {})
      }
    }
  }

  /**
   * The environment variables a command's stored credentials go in, taken from the vault only now,
   * after approval, with scope checked again. A refusal is the tool's result.
   */
  private commandSecrets(
    title: string,
    command: string,
    raw: unknown,
    context: AgentToolExecutionContext,
    where: { workspaceRoot: string; cwd: string }
  ): { environment?: Record<string, string> } | { refused: ToolExecutionResult } {
    if (raw === undefined) return {}
    const refuse = (message: string, denied = false): { refused: ToolExecutionResult } => ({
      refused: toolExecutionFailed({
        title,
        code: denied ? 'permission_denied' : 'invalid_arguments',
        message,
        retryable: false,
        ...(denied ? { status: 'denied' as const, recoveryAction: 'change_strategy' as const } : {})
      })
    })
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return refuse('secrets must map environment variable names to credential aliases')
    }
    const entries = Object.entries(raw as Record<string, unknown>)
    if (entries.length > 10) return refuse('A command can receive at most 10 credentials')
    const uses = this.credentials?.uses
    if (entries.length && !uses) return refuse('Stored credentials cannot be used in this run.')
    // A program file the agent could have written must not receive a value in place of the
    // installed program the user allowed or approved.
    const program = simpleCommandProgram(command)
    const found = program ? resolveProgram(program, where.cwd) : null
    if (
      found &&
      [...workspaceFolderRoots(where.workspaceRoot), where.cwd].some((root) =>
        isInside(found, root)
      )
    ) {
      return refuse(
        `${program} would run ${relative(where.workspaceRoot, found) || found}, a file in this project rather than an installed program, so it is not given credentials.`,
        true
      )
    }
    const environment: Record<string, string> = {}
    for (const [variable, value] of entries) {
      const refusal = credentialVariableRefusal(variable)
      if (refusal) return refuse(refusal)
      if (typeof value !== 'string' || !value.trim()) {
        return refuse(`secrets.${variable} must be a credential alias`)
      }
      const { alias, field } = credentialReference(value)
      const taken = uses!.take({
        alias,
        tool: 'shell',
        kind: 'command',
        target: command,
        variable,
        conversationId: context.conversationId,
        runId: context.runId,
        toolCallId: context.toolCallId
      })
      if (!taken.ok) return refuse(taken.message, true)
      const chosen =
        field === 'username'
          ? taken.values.username
          : field === 'password'
            ? taken.values.password
            : (taken.values.secret ?? taken.values.password)
      if (!chosen) return refuse(`${value} names a field ${alias} does not have`)
      environment[variable] = chosen
    }
    return entries.length ? { environment } : {}
  }

  private title(name: string, args: Record<string, unknown>): string {
    if (name === 'shell') return stringArg(args, 'title', 'Run command')
    if (name === SETTINGS_PROPOSE_CHANGE_TOOL) {
      return `Change SideKick setting ${stringArg(args, 'key')}`.trim()
    }
    if (name === SETTINGS_READ_TOOL) return 'Read SideKick settings'
    if (name === 'search_tools') return searchToolsTitle(args)
    const scheduleTitle = scheduleToolTitle(name, args)
    if (scheduleTitle) return scheduleTitle
    if (name === PROVIDER_REQUEST_KEY_TOOL) return 'Ask for a provider key in Settings'
    if (name === 'read') return `Read ${stringArg(args, 'path', '.')}`
    if (name === 'code_intelligence') {
      return `${stringArg(args, 'operation', 'Inspect code').replaceAll('_', ' ')} ${stringArg(args, 'file_path')}`.trim()
    }
    if (isWorkspaceMutationTool(name))
      return `${name.replaceAll('_', ' ')} ${stringArg(args, 'file_path')}`.trim()
    if (name === 'web_search') return `Search: ${stringArg(args, 'query')}`
    if (name === 'web_image_search') return `Image search: ${stringArg(args, 'query')}`
    if (name === 'web_fetch') return `Fetch: ${stringArg(args, 'url')}`
    if (name === 'browser_open') return `Open ${stringArg(args, 'url', 'browser')}`
    if (name === 'browser_observe') return 'Inspect browser'
    if (name === 'browser_screenshot') return 'Capture browser screenshot'
    if (name === 'browser_click')
      return `Click ${stringArg(args, 'text') || stringArg(args, 'selector') || stringArg(args, 'ref') || 'browser element'}`
    if (name === 'browser_hold') return 'Press and hold browser control'
    if (name === 'browser_batch') return 'Run browser steps'
    if (name === 'browser_request_human') {
      const reason = stringArg(args, 'reason')
      return reason ? `Waiting for you in the browser: ${reason}` : 'Waiting for you in the browser'
    }
    if (name === 'browser_type') return 'Type in browser'
    if (name === 'browser_select') return 'Select browser option'
    if (name === 'browser_fill_form') return 'Fill browser form'
    if (name === 'browser_press') return `Press ${stringArg(args, 'key', 'key')}`
    if (name === 'browser_scroll') return 'Scroll browser'
    if (name === 'browser_hover') return 'Hover browser element'
    if (name === 'browser_wait') return 'Wait for browser'
    if (name === 'browser_navigate') {
      const action = stringArg(args, 'action', 'url')
      return action === 'url'
        ? `Navigate to ${stringArg(args, 'url', 'page')}`
        : `${action[0]?.toUpperCase() || ''}${action.slice(1)} browser`
    }
    if (name === 'browser_resize') {
      return `Resize browser to ${String(args.width || '?')} × ${String(args.height || '?')}`
    }
    if (name === 'browser_tabs') return `${stringArg(args, 'action', 'List')} browser tabs`
    if (name === 'browser_console') return 'Read browser console'
    if (name === 'browser_network') return 'Read browser network failures'
    if (name === 'browser_evaluate') return 'Inspect page state'
    if (name === 'browser_verify') return `Verify ${stringArg(args, 'criterion', 'UI visually')}`
    if (name === 'browser_close') return 'Close browser'
    if (name === 'browser_list_webmcp_tools') return 'List page tools'
    if (name === 'browser_call_webmcp_tool') {
      return `Call ${stringArg(args, 'tool', 'page tool')} on ${webMcpSite(stringArg(args, 'origin'))}`
    }
    if (name === 'use_skill') return `Load ${stringArg(args, 'skill_id')} skill`
    if (name === 'update_goal') {
      return args.status === 'complete' ? 'Complete goal' : 'Report goal blocker'
    }
    if (name === 'enter_plan_mode') return 'Suggest Plan mode'
    if (name === 'present_plan') return 'Review plan'
    if (name === 'complete_plan') return 'Complete plan contract'
    if (name === 'wait') return agentWaitTitle(args)
    return name.replaceAll('_', ' ')
  }

  /** Reads a file or folder of an added skill: its own folder is all the path may name. */
  private async readSkillFile(
    skill: AddedSkill,
    title: string,
    path: string,
    args: Record<string, unknown>,
    context: AgentToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const result = await this.workspaceReads.readPath(
      skill.directory,
      relative(skill.directory, resolve(path)) || '.',
      {
        startLine: args.start_line as number | undefined,
        endLine: args.end_line as number | undefined,
        cursor: args.cursor as number | undefined,
        maxEntries: args.max_entries as number | undefined,
        maxTokens: DEFAULT_TOOL_OUTPUT_TOKENS - 1_024,
        glob: stringArg(args, 'glob') || undefined,
        signal: context.signal
      }
    )
    if (result.kind === 'directory') {
      return this.success(
        title,
        result,
        `[Directory: ${path} | next_cursor ${result.nextCursor ?? 'none'}]\n${result.files.join('\n')}`
      )
    }
    if (result.binary) {
      return this.success(
        title,
        result,
        `[File: ${path} | binary, ${result.size} bytes]\nThis is a binary file, so its contents are not shown as text.`
      )
    }
    const more = result.nextLine
      ? `\n[Showing lines ${result.startLine}-${result.endLine} of ${result.totalLines}. Read again with start_line ${result.nextLine} to continue.]`
      : ''
    return this.success(
      title,
      result,
      `[File: ${path} | lines ${result.startLine}-${result.endLine} of ${result.totalLines} | part of the ${skill.id} skill, read-only]\n${result.content}${more}`
    )
  }

  /** A PDF's pages as text, with images of the pages text alone misses; null for a folder. */
  private async readPdfFile(
    input: AgentToolRuntimeSessionInput,
    readReceipts: Map<string, string>,
    title: string,
    path: string,
    args: Record<string, unknown>,
    context: AgentToolExecutionContext
  ): Promise<ToolExecutionResult | null> {
    const workspace = this.requireWorkspace(input)
    const fullPath = await resolveSecureWorkspacePath(workspace, path)
    const info = await stat(fullPath)
    if (!info.isFile()) return null
    if (info.size > MAX_PDF_READ_BYTES)
      throw new AgentToolExecutionError(
        'unsupported',
        `${path} is larger than ${MAX_PDF_READ_BYTES / 1024 / 1024} MB, too large to read here.`,
        false,
        'Split it into smaller files with the PDF skill, or ask the user which part matters.',
        'change_strategy'
      )
    const bytes = await readFile(fullPath)
    const version = workspaceFileVersion(info)
    readReceipts.set(workspacePathKey(projectRelativePath(workspace, path)), version)
    let pdf: Awaited<ReturnType<typeof readPdf>>
    try {
      pdf = await readPdf(bytes, {
        pages: stringArg(args, 'pages') || undefined,
        maxTokens: DEFAULT_TOOL_OUTPUT_TOKENS - 1_024,
        imageBudget: input.pageImages ?? 0,
        label: path,
        signal: context.signal
      })
    } catch (error) {
      if (!(error instanceof PdfReadError)) throw error
      throw error.code === 'pages'
        ? new AgentToolExecutionError(
            'invalid_arguments',
            error.message,
            false,
            undefined,
            'correct_input'
          )
        : new AgentToolExecutionError(
            'unsupported',
            error.message,
            false,
            error.code === 'password'
              ? 'Ask the user for an unlocked copy; never guess or crack the password.'
              : undefined,
            'change_strategy'
          )
    }
    const instructions = await this.scopedInstructions(input, path, false, false)
    const metadata =
      `[PDF: ${path} | ${pdf.totalPages} page${pdf.totalPages === 1 ? '' : 's'}` +
      ` | read ${pdfPagesLabel(pdf.pagesRead)} | version ${version}` +
      `${pdf.nextPage ? ` | next_page ${pdf.nextPage}` : ''}]
`
    const bounded = await this.outputs.apply(instructions.content + metadata + pdf.content)
    const pagePreviews: Array<{ page: number; url: string }> = []
    for (const { page, image } of pdf.shownPages) {
      const url = await saveViewedImagePreview(image)
      if (url) pagePreviews.push({ page, url })
    }
    return toolExecutionSucceeded({
      title,
      data: {
        path,
        totalPages: pdf.totalPages,
        pagesRead: pdf.pagesRead,
        pageImages: pdf.media.length,
        ...(pagePreviews.length ? { pagePreviews } : {})
      },
      modelContent: bounded.content,
      output: bounded.output,
      media: pdf.media
    })
  }

  private async success(
    title: string,
    data: unknown,
    content?: string,
    options: {
      policy?: ToolOutputPolicy
      changes?: ToolWorkspaceChange[]
      diagnostics?: ToolDiagnostic[]
    } = {}
  ): Promise<ToolExecutionResult> {
    const serialized = content ?? JSON.stringify(data)
    const bounded = await this.outputs.apply(serialized, options.policy)
    return toolExecutionSucceeded({
      title,
      data,
      modelContent: bounded.content,
      output: bounded.output,
      changes: options.changes,
      diagnostics: options.diagnostics
    })
  }

  private requireWorkspace(input: AgentToolRuntimeSessionInput): string {
    if (!input.workspaceRoot)
      throw new AgentToolExecutionError(
        'workspace_scope',
        'This chat has no project folder, so it cannot use project files or run commands',
        false,
        'Continue without this tool. If the task needs files or commands, tell the user: they can move this chat into a project, or ask again in a chat inside one.',
        'change_strategy'
      )
    return input.workspaceRoot
  }

  private async scopedInstructions(
    input: AgentToolRuntimeSessionInput,
    targetPath: string,
    isDirectory: boolean,
    mutation: boolean
  ): Promise<{ content: string; retryRequired: boolean }> {
    if (!input.workspaceRoot || !input.instructionScopeId) {
      return { content: '', retryRequired: false }
    }
    const result = await resolveWorkspaceInstructionsForPath(
      input.instructionScopeId,
      input.workspaceRoot,
      targetPath,
      isDirectory,
      mutation
    )
    return {
      content: result.content
        ? `<project_instructions trust="app-loaded-project-instructions">\n${result.content}\n</project_instructions>\n\n`
        : '',
      retryRequired: result.retryRequired
    }
  }

  private async execute(
    input: AgentToolRuntimeSessionInput,
    readReceipts: Map<string, string>,
    sessionState: AgentToolRuntimeSessionState,
    name: string,
    args: Record<string, unknown>,
    context: AgentToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const title = this.title(name, args)
    if (name === 'read') {
      const path = stringArg(args, 'path', '.')
      // A personal skill's folder is outside the project, and its instructions name files in it.
      const skill = personalSkillOwning(input.addedSkills?.skills ?? [], path)
      if (skill) return this.readSkillFile(skill, title, path, args, context)
      if (/\.pdf$/i.test(path)) {
        const pdf = await this.readPdfFile(input, readReceipts, title, path, args, context)
        if (pdf) return pdf
      }
      const result = await this.workspaceReads.readPath(this.requireWorkspace(input), path, {
        startLine: args.start_line as number | undefined,
        endLine: args.end_line as number | undefined,
        cursor: args.cursor as number | undefined,
        maxEntries: args.max_entries as number | undefined,
        // Room under the result budget for the header and any scoped instructions, so a long file
        // ends on a whole line the model can continue from instead of being cut mid-line.
        maxTokens: DEFAULT_TOOL_OUTPUT_TOKENS - 1_024,
        glob: stringArg(args, 'glob') || undefined,
        signal: context.signal
      })
      const instructions = await this.scopedInstructions(
        input,
        path,
        result.kind === 'directory',
        false
      )
      if (result.kind === 'directory') {
        const metadata = `[Directory: ${path} | next_cursor ${result.nextCursor ?? 'none'}]\n`
        // The project root lists the primary folder; the other folders are read by their names.
        const located = locateWorkspacePath(this.requireWorkspace(input), path)
        const others =
          !located.folder && !located.path && !args.cursor
            ? workspaceFolders(this.requireWorkspace(input)).map(({ name }) => `${name}/`)
            : []
        const otherFolders = others.length
          ? `\n[Other project folders, read as <name>/path: ${others.join(', ')}]`
          : ''
        return this.success(
          title,
          result,
          instructions.content + metadata + result.files.join('\n') + otherFolders
        )
      }
      // Keyed like change records, so ./a.ts, an absolute path, src/../a.ts and (where names
      // ignore case) A.ts share one receipt.
      readReceipts.set(
        workspacePathKey(projectRelativePath(this.requireWorkspace(input), path)),
        result.version
      )
      if (result.binary) {
        // A receipt without text: the agent may now delete or replace the file through the
        // mutation service, instead of falling back to the shell.
        const image = /\.(png|jpe?g|webp|gif)$/i.test(path)
        return this.success(
          title,
          result,
          instructions.content +
            `[File: ${path} | binary, ${result.size} bytes | version ${result.version}]\n` +
            'This is a binary file, so its contents are not shown as text.' +
            (image ? ' Use view_image to look at it.' : '') +
            ' You may delete or replace it with the editing tools.'
        )
      }
      if (input.workspaceRoot) this.languageIntelligence.observeFile(input.workspaceRoot, path)
      const lines =
        result.totalLines === 0
          ? 'empty'
          : result.startLine > result.totalLines
            ? `start_line ${result.startLine} is past the end; the file has ${result.totalLines} lines`
            : `lines ${result.startLine}-${result.endLine} of ${result.totalLines}`
      const metadata =
        `[File: ${path} | ${lines}` +
        ` | version ${result.version}${result.nextLine ? ` | next_line ${result.nextLine}` : ''}]\n`
      const continuation = result.nextLine
        ? `\n[Showing lines ${result.startLine}-${result.endLine} of ${result.totalLines}. ` +
          `Read again with start_line ${result.nextLine} to continue.]`
        : ''
      return this.success(
        title,
        result,
        instructions.content + metadata + result.content + continuation
      )
    }
    if (name === 'code_intelligence') {
      const operation = stringArg(args, 'operation') as CodeIntelligenceInput['operation']
      const filePath = stringArg(args, 'file_path')
      const result = await this.languageIntelligence.execute(
        this.requireWorkspace(input),
        {
          operation,
          filePath,
          line: args.line as number | undefined,
          column: args.column as number | undefined,
          query: stringArg(args, 'query') || undefined
        },
        context.signal
      )
      // The project-local process crossed the normal permission boundary on its first successful
      // request. Further semantic queries in this run are read-only.
      sessionState.codeIntelligenceRisk = 'read'
      if (operation === 'diagnostics' && Array.isArray(result.result) && !result.truncated) {
        const changedPaths = this.verification.changedPaths(
          input.runId,
          this.requireWorkspace(input),
          sessionState.baselineRevision
        )
        const checkedPaths = changedPaths.filter(
          (path) =>
            workspaceAbsolutePath(this.requireWorkspace(input), path) ===
            workspaceAbsolutePath(this.requireWorkspace(input), filePath)
        )
        if (checkedPaths.length) {
          this.verification.recordDiagnostics(
            input.runId,
            this.requireWorkspace(input),
            result.result as ToolDiagnostic[],
            checkedPaths,
            `${result.serverId} diagnostics`
          )
        }
      }
      return this.success(title, result, JSON.stringify(result), {
        policy: { preview: 'head-tail' }
      })
    }
    if (isWorkspaceMutationTool(name)) {
      const request = workspaceMutationRequestFromTool(name, args)
      const instructionBlocks: string[] = []
      let retryRequired = false
      for (const targetPath of workspaceMutationTargetPaths(request)) {
        const resolution = await this.scopedInstructions(input, targetPath, false, true)
        if (resolution.content) instructionBlocks.push(resolution.content)
        if (resolution.retryRequired) retryRequired = true
      }
      if (retryRequired) {
        return this.success(
          title,
          { changed: false, retryRequired: true },
          instructionBlocks.join('') +
            'New directory-scoped project instructions apply. Review them, re-read the target if needed, then retry the mutation.'
        )
      }
      await input.onWorkspaceWillMutate?.(
        mutationFolderRoots(this.requireWorkspace(input), workspaceMutationTargetPaths(request))
      )
      const result = await executeWorkspaceMutation(this.requireWorkspace(input), request, {
        requireReadReceipt: true,
        expectedVersions: Object.fromEntries(readReceipts)
      })
      if (!result.ok) {
        const failureCode = result.failure?.code
        // Labelled and explained like every other path outside the project.
        if (failureCode === 'outside_project')
          throw new OutsideProjectError(result.error ?? 'Path is outside the project')
        const stale = failureCode
          ? failureCode === 'read_required' || failureCode === 'stale_read'
          : /stale|re-?read|read receipt/i.test(result.error || '')
        const correctable =
          failureCode === 'multiple_matches' ||
          failureCode === 'text_not_found' ||
          failureCode === 'secret_placeholder'
        const patchSyntax =
          name === 'apply_patch' &&
          /^Invalid (?:patch|Add File|Delete File|Update File|hunk)/i.test(result.error || '')
        return toolExecutionFailed({
          title,
          code:
            patchSyntax || correctable ? 'invalid_arguments' : stale ? 'stale_read' : 'conflict',
          message: result.error || 'Workspace mutation failed',
          retryable: true,
          recoveryAction:
            patchSyntax || correctable
              ? 'correct_input'
              : stale
                ? 'refresh_state'
                : 'change_strategy',
          recovery:
            (patchSyntax
              ? 'Send one corrected apply_patch call. Use *** Begin Patch and *** End Patch, a file header, then bare @@ (no unified-diff line numbers). Put *** Move to: immediately after *** Update File:. Prefix hunk lines with space, - or +. Example:\n*** Begin Patch\n*** Update File: path/file.txt\n@@\n-old text\n+new text\n*** End Patch'
              : result.failure?.recovery) ||
            (stale
              ? 'Re-read the affected file, then submit one corrected mutation.'
              : 'Change the mutation arguments or use a different editing strategy.'),
          data: workspaceMutationResultForModel(result)
        })
      }
      const modelResult = workspaceMutationResultForModel(result)
      // Keep the complete bounded aggregate diff for the expandable human review,
      // while the provider receives only the compact modelResult below. Per-file
      // diffs are omitted from presentation data to avoid storing them twice.
      const presentationResult = {
        ...modelResult,
        diff: result.diff,
        diffTruncated: result.diffTruncated === true
      }
      for (const file of result.files) {
        const previousPath = file.path.replaceAll('\\', '/')
        if (file.action === 'delete' || file.action === 'move')
          readReceipts.delete(workspacePathKey(previousPath))
        const currentPath = (file.movePath || file.path).replaceAll('\\', '/')
        if (file.action !== 'delete') {
          const version = await this.workspaceReads.getFileVersion(
            this.requireWorkspace(input),
            currentPath
          )
          if (version) readReceipts.set(workspacePathKey(currentPath), version)
          else readReceipts.delete(workspacePathKey(currentPath))
        }
      }
      const changes: ToolWorkspaceChange[] = result.files.map((file) => ({
        path: file.movePath || file.path,
        kind:
          file.action === 'add'
            ? 'create'
            : file.action === 'delete'
              ? 'delete'
              : file.action === 'move'
                ? 'move'
                : 'update',
        previousPath: file.movePath ? file.path : undefined,
        beforeHash: file.beforeHash,
        afterHash: file.afterHash
      }))
      this.verification.recordChanges(
        input.runId,
        this.requireWorkspace(input),
        'workspace_tool',
        changes
      )
      const diagnosticBatch = await this.languageIntelligence
        .diagnosticsAfterChanges(this.requireWorkspace(input), changes, context.signal)
        .catch(() => ({
          diagnostics: [],
          attemptedFiles: [],
          failedFiles: [],
          complete: false
        }))
      const diagnostics = diagnosticBatch.diagnostics
      if (diagnosticBatch.complete) {
        this.verification.recordDiagnostics(
          input.runId,
          this.requireWorkspace(input),
          diagnostics,
          changes.map((change) => change.path)
        )
      }
      const diagnosticErrors = diagnostics.filter(
        (diagnostic) => diagnostic.severity === 'error' && diagnostic.state !== 'resolved'
      )
      const diagnosticContent = diagnosticBatch.attemptedFiles.length
        ? `\n\nLanguage diagnostics: ${
            diagnosticBatch.failedFiles.length
              ? `unavailable for ${diagnosticBatch.failedFiles.length} changed file(s); run a project check before completion`
              : diagnosticErrors.length
                ? `${diagnosticErrors.length} current error(s)`
                : 'no current errors'
          }${diagnostics.length ? `\n${JSON.stringify(diagnostics.slice(0, 30))}` : ''}`
        : ''
      return this.success(
        title,
        presentationResult,
        JSON.stringify(modelResult) + diagnosticContent,
        {
          changes,
          diagnostics
        }
      )
    }
    if (name === 'shell') {
      const command = stringArg(args, 'command')
      const workspaceRoot = this.requireWorkspace(input)
      const cwdFolder = locateWorkspacePath(workspaceRoot, stringArg(args, 'cwd'))
      const secrets = this.commandSecrets(title, command, args.secrets, context, {
        workspaceRoot,
        cwd: resolve(cwdFolder.root, cwdFolder.path || '.')
      })
      if ('refused' in secrets) return secrets.refused
      const instructions = await this.scopedInstructions(input, stringArg(args, 'cwd'), true, true)
      if (instructions.retryRequired) {
        return this.success(
          title,
          { executed: false, retryRequired: true },
          instructions.content +
            'New directory-scoped project instructions apply. Review them, then retry the command.'
        )
      }
      // A shell command may mutate files, but receipts are content-versioned and the mutation
      // service compares them with the current file immediately before applying a patch. Keep
      // still-valid receipts; an actually changed file is rejected as stale without forcing
      // redundant reads after every diagnostic command.
      const verificationSnapshot = this.verification.captureCommandWorkspace(workspaceRoot, command)
      // A command may write anywhere, but History keeps the folders it starts in.
      await input.onWorkspaceWillMutate?.([...new Set([resolve(workspaceRoot), cwdFolder.root])])
      const commandStartedAt = Date.now()
      const result = await this.commands.execute({
        runId: context.runId,
        ...(context.conversationId ? { conversationId: context.conversationId } : {}),
        ...(context.toolCallId ? { toolCallId: context.toolCallId } : {}),
        title,
        command,
        workspaceRoot,
        cwd: stringArg(args, 'cwd') || undefined,
        timeoutSecs: boundedNumber(args.timeout, args.background === true ? 3_600 : 30, 1, 86_400),
        background: args.background === true,
        ...(secrets.environment ? { secretEnvironment: secrets.environment } : {}),
        signal: context.signal,
        onOutput: ({ chunk, stream }) => context.onOutput?.({ chunk, stream })
      })
      const publicResult = { ...result, outputPath: undefined }
      if ('stdout' in result) {
        this.verification.recordCommand(
          input.runId,
          workspaceRoot,
          command,
          stringArg(args, 'cwd') || undefined,
          result,
          commandStartedAt,
          verificationSnapshot
        )
      } else if (verificationSnapshot) {
        this.backgroundVerificationSnapshots.set(result.id, verificationSnapshot)
      }
      if (!('stdout' in result)) return this.success(title, publicResult, backgroundContent(result))
      const bounded = await commandOutputForModel(this.outputs, result)
      if (!result.success) {
        const timedOut = result.error?.toLowerCase().includes('timed out') === true
        const cancelled = result.cancelled === true
        if (result.stoppedByUser) {
          return toolExecutionFailed({
            title,
            code: 'cancelled',
            message: 'The user stopped this command',
            retryable: false,
            recoveryAction: 'change_strategy',
            recovery:
              'The user stopped this command. Do not run it again unless they ask; continue with what you have, or ask them how to proceed.',
            data: publicResult,
            modelContent: bounded.content,
            output: bounded.output,
            status: 'error'
          })
        }
        // The model reads the command's output, not the recovery field, so a hint about the
        // command itself goes into that output.
        const hint =
          cancelled || timedOut
            ? null
            : shellCommandHint(command, `${result.stderr}\n${result.stdout}`)
        return toolExecutionFailed({
          title,
          code: cancelled ? 'cancelled' : timedOut ? 'timeout' : 'command_failed',
          message:
            result.error ||
            `Command exited with code ${result.exitCode}${result.stderr.trim() ? `: ${result.stderr.trim().slice(0, 500)}` : ''}`,
          retryable: !cancelled,
          recoveryAction: cancelled ? 'stop' : timedOut ? 'retry_later' : 'change_strategy',
          recovery: cancelled
            ? 'The command was cancelled. Do not retry unless the user requests it.'
            : timedOut
              ? 'Reduce the command scope, increase the timeout when justified, or run it as a background task.'
              : (hint ??
                'Inspect the exit code and bounded stderr, correct the command or use a different diagnostic approach, then retry only if it can make progress.'),
          data: publicResult,
          modelContent: hint
            ? `${bounded.content}\n<sidekick_command_hint trust="app-policy">${hint}</sidekick_command_hint>`
            : bounded.content,
          output: bounded.output,
          status: cancelled ? 'cancelled' : 'error'
        })
      }
      return toolExecutionSucceeded({
        title,
        data: publicResult,
        modelContent: bounded.content,
        output: bounded.output
      })
    }
    // A conversation's background commands outlive the reply that started them.
    const commandScope = { conversationId: context.conversationId, runId: context.runId }
    if (name === 'wait') return this.waitUntil(title, args, context)
    if (name === 'list_background_tasks') {
      const tasks = this.commands.listBackground(commandScope)
      for (const task of tasks) if (task.status !== 'running') this.commands.markSeen(task.id)
      if (input.workspaceRoot) {
        for (const task of tasks) {
          if (!task.result || this.recordedBackgroundVerification.has(task.id)) continue
          this.verification.recordCommand(
            input.runId,
            input.workspaceRoot,
            task.command,
            task.cwd,
            task.result,
            task.startedAt,
            this.backgroundVerificationSnapshots.get(task.id)
          )
          this.recordedBackgroundVerification.add(task.id)
          this.backgroundVerificationSnapshots.delete(task.id)
        }
      }
      return this.success(title, { tasks })
    }
    if (name === 'cancel_background_task') {
      const cancelled = this.commands.cancelBackground(stringArg(args, 'taskId'), commandScope)
      if (cancelled) this.commands.markSeen(stringArg(args, 'taskId'))
      return cancelled
        ? this.success(title, { cancelled: true, taskId: args.taskId })
        : toolExecutionFailed({
            title,
            code: 'not_found',
            message: 'No running background task with that ID in this conversation'
          })
    }
    if (name === 'read_command_output') {
      const taskId = stringArg(args, 'taskId')
      if (!this.commands.ownsCommand(taskId, commandScope)) {
        return toolExecutionFailed({
          title,
          code: 'not_found',
          message: 'No command with that ID in this conversation'
        })
      }
      let pattern: RegExp | undefined
      const source = stringArg(args, 'pattern')
      if (source) {
        try {
          pattern = new RegExp(source, 'i')
        } catch (error) {
          return toolExecutionFailed({
            title,
            code: 'invalid_arguments',
            message: `Invalid pattern: ${error instanceof Error ? error.message : String(error)}`
          })
        }
      }
      const read = await this.commands.terminals.readForModel(taskId, {
        mode: args.mode === 'tail' ? 'tail' : 'new',
        maxLines: boundedNumber(args.lines, 80, 1, 400),
        pattern
      })
      if (!read) {
        if (this.commands.ownsCommand(taskId, commandScope)) {
          return this.success(
            title,
            { id: taskId, state: 'starting' },
            `Task ${taskId}: starting\nNo output yet.`
          )
        }
        return toolExecutionFailed({ title, code: 'not_found', message: 'Command output is gone' })
      }
      if (!terminalSessionIsLive(read.state)) this.commands.markSeen(taskId)
      return this.success(title, read, commandReadContent(read))
    }
    if (name === 'send_command_input') {
      const taskId = stringArg(args, 'taskId')
      const session = this.commands.terminals.get(taskId)
      if (!session || !this.commands.ownsCommand(taskId, commandScope)) {
        return toolExecutionFailed({
          title,
          code: 'not_found',
          message: 'No command with that ID in this conversation'
        })
      }
      const text = stringArg(args, 'input')
      if (text.length > MAX_TERMINAL_INPUT_LENGTH) {
        return toolExecutionFailed({
          title,
          code: 'invalid_arguments',
          message: `Input is limited to ${MAX_TERMINAL_INPUT_LENGTH} characters`
        })
      }
      // A terminal's Enter is a carriage return; a pipe reads lines.
      const enter = args.enter === false ? '' : session.pty ? '\r' : '\n'
      if (!this.commands.write(taskId, text + enter)) {
        return toolExecutionFailed({
          title,
          code: 'not_found',
          message: 'The command is no longer running'
        })
      }
      // Give the program a moment to answer, so the result shows what the input did.
      await new Promise((resolve) => setTimeout(resolve, COMMAND_INPUT_SETTLE_MS))
      const read = await this.commands.terminals.readForModel(taskId, { mode: 'new' })
      return this.success(
        title,
        { sent: true, taskId },
        read ? commandReadContent(read) : JSON.stringify({ sent: true, taskId })
      )
    }
    if (input.sessions && (SESSION_TOOL_NAMES as readonly string[]).includes(name)) {
      if (name === 'import_attachment') {
        await input.onWorkspaceWillMutate?.([resolve(this.requireWorkspace(input))])
        readReceipts.clear()
      }
      return this.success(title, await input.sessions.execute(name, args, context))
    }
    return toolExecutionFailed({
      title,
      code: 'unknown_tool',
      message: `No runtime implementation exists for ${name}`
    })
  }

  /**
   * Waits at most `seconds` for what the agent named: a command to end, its output to match a
   * pattern, or, for a plain wait, any background command of the conversation to end. A message
   * from the user always ends it, so the agent never sleeps through what they said.
   */
  private async waitUntil(
    title: string,
    args: Record<string, unknown>,
    context: AgentToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const scope = { conversationId: context.conversationId, runId: context.runId }
    const taskIds = stringList(args.taskIds ?? args.taskId)
    const unknown = taskIds.find((id) => !this.commands.ownsCommand(id, scope))
    if (unknown) {
      return toolExecutionFailed({
        title,
        code: 'not_found',
        message: `No command with ID ${unknown} in this conversation`
      })
    }
    let pattern: RegExp | undefined
    const source = stringArg(args, 'pattern')
    if (source) {
      try {
        pattern = new RegExp(source, 'i')
      } catch (error) {
        return toolExecutionFailed({
          title,
          code: 'invalid_arguments',
          message: `Invalid pattern: ${error instanceof Error ? error.message : String(error)}`
        })
      }
    }
    const conditional = taskIds.length > 0 || pattern !== undefined
    const terminals = this.commands.terminals
    const alreadyEnded = taskIds
      .map((id) => terminals.get(id))
      .find((session) => session && !terminalSessionIsLive(session.state))
    if (alreadyEnded) {
      return this.waitResult(title, { woke: 'task_ended', task: alreadyEnded }, 0, 0)
    }

    const relevant = (session: TerminalSessionSummary): boolean =>
      taskIds.length
        ? taskIds.includes(session.id)
        : Boolean(context.conversationId) && session.conversationId === context.conversationId
    // What happened before the call never fires again: a prompt shown, or a ready line printed,
    // while the model wrote its call left the wait sleeping out its whole time.
    const prompting = taskIds
      .map((id) => terminals.get(id))
      .find((session) => session?.state === 'waiting_for_input')
    if (prompting)
      return this.waitResult(title, { woke: 'waiting_for_input', task: prompting }, 0, 0)
    if (pattern) {
      const candidates = taskIds.length
        ? taskIds.map((id) => terminals.get(id)).filter((session) => session !== undefined)
        : terminals.list(context.conversationId).filter(relevant)
      for (const session of candidates.filter((candidate) =>
        terminalSessionIsLive(candidate.state)
      )) {
        const unread = (await terminals.unreadLines(session.id)).join('\n')
        if (pattern.test(credentialRedactor.redact(unread))) {
          return this.waitResult(title, { woke: 'pattern_matched', task: session }, 0, 0)
        }
      }
    }
    const printed = new Map<string, string>()
    const result = await waitForAgentDelay<WaitWake>(args.seconds ?? (conditional ? 600 : 30), {
      signal: context.signal,
      maxSeconds: conditional ? MAX_AGENT_CONDITIONAL_WAIT_SECONDS : MAX_AGENT_WAIT_SECONDS,
      wake: (wake) => {
        const stopStates = terminals.onStateChange((session) => {
          if (!relevant(session)) return
          if (session.state === 'waiting_for_input')
            wake({ woke: 'waiting_for_input', task: session })
          // A foreground command of another tool call ending is that call's business.
          else if (!terminalSessionIsLive(session.state) && (taskIds.length || session.background))
            wake({ woke: 'task_ended', task: session })
        })
        const stopOutput = pattern
          ? terminals.onOutput((id, data) => {
              const session = terminals.get(id)
              if (!session || !relevant(session)) return
              const text = ((printed.get(id) ?? '') + data.replace(TERMINAL_CONTROL, '')).slice(
                -16_384
              )
              printed.set(id, text)
              // Matched on redacted text: a pattern must not tell the agent what a value holds.
              if (pattern!.test(credentialRedactor.redact(text))) {
                wake({ woke: 'pattern_matched', task: session })
              }
            })
          : () => undefined
        const userMessage = (): void => wake({ woke: 'user_message' })
        const waiters = this.userMessageWaiters.get(context.runId) ?? new Set<() => void>()
        waiters.add(userMessage)
        this.userMessageWaiters.set(context.runId, waiters)
        return () => {
          stopStates()
          stopOutput()
          waiters.delete(userMessage)
          if (!waiters.size) this.userMessageWaiters.delete(context.runId)
        }
      }
    })
    if (result.reason === 'cancelled') {
      return toolExecutionFailed({
        title,
        code: 'cancelled',
        message: 'Wait cancelled',
        status: 'cancelled',
        data: result
      })
    }
    return this.waitResult(title, result.event, result.waitedMs, result.requestedSeconds)
  }

  private async waitResult(
    title: string,
    wake: WaitWake | undefined,
    waitedMs: number,
    requestedSeconds: number
  ): Promise<ToolExecutionResult> {
    const task = wake && 'task' in wake ? wake.task : undefined
    const read = task
      ? await this.commands.terminals.readForModel(task.id, { mode: 'new', maxLines: 60 })
      : undefined
    if (task && read && !terminalSessionIsLive(read.state)) this.commands.markSeen(task.id)
    const summary = {
      woke: wake?.woke ?? 'timeout',
      waitedSeconds: Math.round(waitedMs / 100) / 10,
      requestedSeconds,
      ...(task
        ? {
            taskId: task.id,
            title: task.title,
            state: read?.state ?? task.state,
            ...((read?.exitCode ?? task.exitCode) !== undefined
              ? { exitCode: read?.exitCode ?? task.exitCode }
              : {})
          }
        : {}),
      ...(wake?.woke === 'user_message'
        ? { note: 'The user sent a message; it is in the conversation now.' }
        : {}),
      ...(read?.text ? { output: read.text } : {})
    }
    const lines = [
      `Woke: ${summary.woke.replaceAll('_', ' ')} after ${summary.waitedSeconds} s (asked for ${summary.requestedSeconds} s)`,
      ...(task
        ? [
            `Task ${task.id} (${task.title}): ${String(summary.state).replaceAll('_', ' ')}` +
              ('exitCode' in summary ? `, exit code ${summary.exitCode}` : '')
          ]
        : []),
      ...(summary.note ? [summary.note] : []),
      ...omittedLinesNote(read?.omittedLines),
      ...(read?.text ? [outputBlock(read.text)] : [])
    ]
    return this.success(title, summary, lines.join('\n'))
  }

  /**
   * The user sent a message to the run. A wait in it ends, and a foreground command it waits on
   * goes on in the background, so the agent reads the message now rather than when they end.
   */
  notifyUserMessage(runId: string): void {
    for (const wake of [...(this.userMessageWaiters.get(runId) ?? [])]) wake()
    this.commands.detachRun(runId)
  }

  cancelRun(runId: string): void {
    this.commands.cancelRun(runId)
  }

  async close(): Promise<void> {
    await Promise.all([
      this.languageIntelligence.close(),
      this.browser?.dispose(),
      this.computerUse?.close()
    ])
  }
}
