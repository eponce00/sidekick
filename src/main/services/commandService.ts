import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { mkdirSync } from 'fs'
import { stat } from 'fs/promises'
import { join } from 'path'
import type { BackgroundTask, ShellCommandResult } from '../../shared/types'
import { resolveSecureWorkspacePath, workspaceFolders } from '../utils/workspacePaths'
import { AgentToolExecutionError } from './agentToolRegistry'
import { CommandRunner } from './commandRunner'
import { isolatedShellProcess } from './dockerShellIsolation'
import { TerminalSessionStore } from './terminalSessions'
import type { TerminalSessionState } from '../../shared/terminalSessions'

export interface CommandServiceRunInput {
  runId: string
  /** The conversation the command belongs to; its background commands outlive one reply. */
  conversationId?: string
  toolCallId?: string
  title: string
  command: string
  workspaceRoot: string
  cwd?: string
  timeoutSecs?: number
  background?: boolean
  /**
   * Stored credentials for this command, by environment variable. They are added after the
   * ambient environment is stripped of secret-looking names, and reach only this command.
   */
  secretEnvironment?: Record<string, string>
  signal?: AbortSignal
  onOutput?: (data: { commandId: string; chunk: string; stream: 'stdout' | 'stderr' }) => void
}

export interface OwnedBackgroundTask extends BackgroundTask {
  runId: string
  conversationId?: string
  cwd: string
  /** A foreground command moved to the background before it finished, and why. */
  detached?: CommandDetachReason
  /** For a command moved to the background, its latest lines as its terminal shows them. */
  recentOutput?: string
}

/**
 * Why a foreground command went on in the background: it stopped at a prompt, the user moved it,
 * the user sent the run a message, or it was still running when its call's time was up.
 */
export type CommandDetachReason = 'waiting_for_input' | 'user' | 'user_message' | 'still_running'

/** A background command that ended without the agent having seen it end. */
export interface BackgroundTaskNotice {
  taskId: string
  title: string
  command: string
  status: BackgroundTask['status']
  exitCode?: number
  durationMs: number
  stoppedByUser?: boolean
  /** Its last lines as its terminal showed them. */
  tail: string[]
}

/** Which background commands a caller may see and stop. */
export interface BackgroundTaskScope {
  conversationId?: string
  runId?: string
}

export interface CommandServiceOptions {
  /** The shared record of every command's terminal; one is made when none is given. */
  terminals?: TerminalSessionStore
  /** Run commands in a pseudo-terminal when one is available. */
  terminalEnabled?: () => boolean
}

const MAX_PERSISTED_OUTPUT = 32 * 1024

const SENSITIVE_ENVIRONMENT_NAME =
  /(?:^|_)(?:API_?KEY|AUTH|BEARER|COOKIE|CREDENTIAL|PASSWORD|PRIVATE_?KEY|SECRET|SESSION|TOKEN)(?:_|$)/i

/**
 * Socket and bus addresses of the user's login session, not secret values. Without them git over
 * SSH cannot reach ssh-agent and Linux credential helpers cannot reach the keyring.
 */
const SESSION_ENVIRONMENT_NAME =
  /^(?:SSH_AUTH_SOCK|DBUS_SESSION_BUS_ADDRESS|SESSION_MANAGER|XDG_SESSION_\w+)$/i

/** Build the child environment without ambient provider or application credentials. */
export function shellChildEnvironment(
  source: NodeJS.ProcessEnv,
  workspaceRoot: string,
  scratchDirectory: string,
  skillAssetsPath?: string
): NodeJS.ProcessEnv {
  const safe: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(source)) {
    if (
      value === undefined ||
      (SENSITIVE_ENVIRONMENT_NAME.test(name) && !SESSION_ENVIRONMENT_NAME.test(name))
    )
      continue
    safe[name] = value
  }
  safe.WORKSPACE_FOLDER = workspaceRoot
  safe.SIDEKICK_WORKSPACE = workspaceRoot
  // The project's other folders, by name, as JSON; WORKSPACE_FOLDER stays the primary one.
  const folders = workspaceFolders(workspaceRoot)
  if (folders.length) {
    safe.SIDEKICK_PROJECT_FOLDERS = JSON.stringify(
      Object.fromEntries(folders.map(({ name, path }) => [name, path]))
    )
  } else delete safe.SIDEKICK_PROJECT_FOLDERS
  safe.SIDEKICK_SCRATCH = scratchDirectory
  if (skillAssetsPath) safe.SIDEKICK_SKILLS = skillAssetsPath
  return safe
}

function inScope(task: OwnedBackgroundTask, scope: BackgroundTaskScope): boolean {
  if (scope.conversationId) return task.conversationId === scope.conversationId
  return !scope.runId || task.runId === scope.runId
}

function sessionState(
  result: ShellCommandResult
): Exclude<TerminalSessionState, 'running' | 'waiting_for_input'> {
  if (result.cancelled) return 'stopped'
  if (result.error?.toLowerCase().includes('timed out')) return 'timed_out'
  if (result.exitCode === -1 && result.error) return 'failed'
  return 'exited'
}

const MAX_RENDERED_OUTPUT = 256 * 1024
/**
 * Written at the end of a command whose shell exited while programs it started still ran, where
 * the agent and the user read its output. Reported finished at once with exit code 0 and no
 * output, an agent took its running benchmark for a failed one.
 */
const OUTLIVED_NOTE =
  '[SideKick] The shell exited while programs it started were still running, so this command ' +
  'ran until they ended. What they printed after that is not shown, and the exit code is the ' +
  'shell’s. To see their output, run the program directly instead of with Start-Process, nohup ' +
  'or &, or have it write to a file.'
/** How long a command handed to the background may still run, unless its call asked for longer. */
const BACKGROUND_COMMAND_LIMIT_SECONDS = 3_600
/** Lines of a command's output handed back with it when it moves to the background. */
const RECENT_OUTPUT_LINES = 20

function compactResult(result: ShellCommandResult | undefined): ShellCommandResult | undefined {
  if (!result) return undefined
  return {
    ...result,
    stdout: result.stdout.slice(0, MAX_PERSISTED_OUTPUT),
    stderr: result.stderr.slice(0, MAX_PERSISTED_OUTPUT),
    outputPath: undefined
  }
}

/** How the agent is told background commands ended, kept apart from anything the user wrote. */
export function backgroundNoticeMessage(notices: readonly BackgroundTaskNotice[]): string {
  const lines = notices.map((notice) => {
    const outcome = notice.stoppedByUser
      ? 'was stopped by the user'
      : notice.status === 'success'
        ? 'finished successfully'
        : notice.status === 'cancelled'
          ? 'was cancelled'
          : `failed${notice.exitCode !== undefined && notice.exitCode !== -1 ? ` with exit code ${notice.exitCode}` : ''}`
    const seconds = Math.round(notice.durationMs / 100) / 10
    const tail = notice.tail.length ? `\nLast lines:\n${notice.tail.join('\n')}` : ''
    return `- Task ${notice.taskId} "${notice.title}" (${notice.command}) ${outcome} after ${seconds}s.${tail}`
  })
  return `<background_commands>\nSideKick note, not from the user: these background commands ended.\n${lines.join('\n')}\nRead more with read_command_output.\n</background_commands>`
}

export class CommandService {
  private readonly runner = new CommandRunner()
  private readonly backgroundTasks = new Map<string, OwnedBackgroundTask>()
  readonly terminals: TerminalSessionStore
  private readonly terminalEnabled: () => boolean
  /** Ends a foreground command's wait, leaving it running as a background task. */
  private readonly detachers = new Map<
    string,
    { runId: string; detach: (reason: CommandDetachReason) => void }
  >()
  private readonly stoppedByUser = new Set<string>()
  /** Ended background commands the agent has not yet seen end, by task ID. */
  private readonly notices = new Map<string, BackgroundTaskNotice & { conversationId: string }>()
  /** Endings the agent saw, as from a wait, before their notice was due. */
  private readonly seenEndings = new Set<string>()

  constructor(
    private readonly db: Database.Database,
    private readonly outputRoot: string,
    private readonly onTaskUpdate: (task: OwnedBackgroundTask) => void = () => undefined,
    private readonly skillAssetsPath?: string,
    private readonly isolationEnabled: () => boolean = () => false,
    options: CommandServiceOptions = {}
  ) {
    this.terminals = options.terminals ?? new TerminalSessionStore()
    this.terminalEnabled = options.terminalEnabled ?? (() => false)
    // A foreground command stopped at a prompt cannot be answered while the agent waits on it.
    this.terminals.onStateChange((session) => {
      if (session.state === 'waiting_for_input')
        this.detachers.get(session.id)?.detach('waiting_for_input')
    })
    this.restore()
  }

  private outputPath(id: string): string {
    return join(this.outputRoot, `${id}.log`)
  }

  private shellEnvironment(runId: string, workspaceRoot: string): NodeJS.ProcessEnv {
    const scratchDirectory = join(this.outputRoot, 'scratch', runId)
    mkdirSync(scratchDirectory, { recursive: true })
    return shellChildEnvironment(process.env, workspaceRoot, scratchDirectory, this.skillAssetsPath)
  }

  private persist(task: OwnedBackgroundTask): void {
    this.db
      .prepare(
        `INSERT INTO background_tasks
         (id, run_id, title, command, cwd, status, started_at, ended_at, result_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           run_id = excluded.run_id,
           title = excluded.title,
           command = excluded.command,
           cwd = excluded.cwd,
           status = excluded.status,
           started_at = excluded.started_at,
           ended_at = excluded.ended_at,
           result_json = excluded.result_json`
      )
      .run(
        task.id,
        task.runId,
        task.title,
        task.command,
        task.cwd,
        task.status,
        task.startedAt,
        task.endedAt ?? null,
        task.result ? JSON.stringify(compactResult(task.result)) : null
      )
    this.db
      .prepare(
        `DELETE FROM background_tasks WHERE id NOT IN (
           SELECT id FROM background_tasks ORDER BY started_at DESC LIMIT 200
         )`
      )
      .run()
  }

  private restore(): void {
    const rows = this.db
      .prepare(
        `SELECT task.id, task.run_id, run.thread_id, task.title, task.command, task.cwd,
                task.status, task.started_at, task.ended_at, task.result_json
         FROM background_tasks task LEFT JOIN agent_runs run ON run.id = task.run_id
         ORDER BY task.started_at DESC LIMIT 200`
      )
      .all() as Array<{
      id: string
      run_id: string | null
      thread_id: string | null
      title: string
      command: string
      cwd: string | null
      status: BackgroundTask['status']
      started_at: number
      ended_at: number | null
      result_json: string | null
    }>
    for (const row of rows) {
      const interrupted = row.status === 'running'
      let result: ShellCommandResult | undefined
      if (row.result_json) {
        try {
          result = JSON.parse(row.result_json) as ShellCommandResult
        } catch {
          result = undefined
        }
      }
      const task: OwnedBackgroundTask = {
        id: row.id,
        runId: row.run_id || 'user',
        ...(row.thread_id ? { conversationId: row.thread_id } : {}),
        title: row.title,
        command: row.command,
        cwd: row.cwd || process.cwd(),
        status: interrupted ? 'error' : row.status,
        startedAt: row.started_at,
        endedAt: interrupted ? Date.now() : (row.ended_at ?? undefined),
        result: interrupted
          ? {
              success: false,
              exitCode: -1,
              stdout: '',
              stderr: '',
              error: 'Task was interrupted when SideKick exited'
            }
          : result
      }
      this.backgroundTasks.set(task.id, task)
      if (interrupted) this.persist(task)
    }
  }

  async execute(input: CommandServiceRunInput): Promise<ShellCommandResult | OwnedBackgroundTask> {
    if (input.signal?.aborted) throw new Error('Command cancelled before execution')
    if (!input.command.trim()) throw new Error('Command is required')
    // Relative to the primary folder; `<name>/...` or an absolute path starts in another project
    // folder. Models often echo the absolute project path from the system context.
    const cwd = await resolveSecureWorkspacePath(input.workspaceRoot, input.cwd ?? '')
    // A missing folder would otherwise surface as `spawn <shell> ENOENT`, which reads as a missing shell.
    if (!(await stat(cwd).catch(() => null))?.isDirectory())
      throw new AgentToolExecutionError(
        'invalid_arguments',
        `Working directory "${input.cwd || '.'}" does not exist; cwd is relative to the project folder ${input.workspaceRoot}.`,
        false,
        'Omit cwd to run in the project folder, or list the folder to find the right directory.',
        'correct_input'
      )
    const id = randomUUID()
    const isolate = this.isolationEnabled()
    if (isolate && input.background)
      throw new Error(
        'Background commands are not supported in isolated mode; run a bounded foreground command'
      )
    if (input.background) return this.startBackground(id, cwd, input)
    const env = {
      ...this.shellEnvironment(input.runId, input.workspaceRoot),
      ...input.secretEnvironment
    }
    const sandbox = isolate
      ? await isolatedShellProcess({
          id,
          cwd,
          workspaceRoot: input.workspaceRoot,
          folders: workspaceFolders(input.workspaceRoot),
          command: input.command,
          timeoutSecs: input.timeoutSecs,
          env,
          secretNames: Object.keys(input.secretEnvironment ?? {}),
          skillAssetsPath: this.skillAssetsPath
        })
      : undefined
    if (input.signal?.aborted) throw new Error('Command cancelled before execution')
    const abort = (): void => {
      this.runner.cancel(id)
    }
    input.signal?.addEventListener('abort', abort, { once: true })
    const waitSeconds = Math.max(1, Math.min(86_400, input.timeoutSecs ?? 30))
    const run = this.runner.run({
      id,
      command: input.command,
      process: sandbox,
      cwd,
      // A host command still running when its call's time is up goes on in the background, where
      // the agent can check on it; an isolated one is stopped with its container.
      timeoutMs:
        (sandbox ? waitSeconds : Math.max(waitSeconds, BACKGROUND_COMMAND_LIMIT_SECONDS)) * 1_000,
      outputPath: this.outputPath(id),
      env,
      terminal: !sandbox && this.terminalEnabled(),
      onStart: ({ pty }) => this.openSession(id, cwd, input, false, pty),
      followLeftovers: () => this.backgroundTasks.has(id),
      onOutput: (data) => {
        this.terminals.append(id, data.chunk)
        input.onOutput?.(data)
      }
    })
    // An isolated command runs in a container that is removed when the call returns, so only a
    // host command can go on in the background.
    const detached = sandbox
      ? new Promise<never>(() => undefined)
      : new Promise<CommandDetachReason>((resolve) =>
          this.detachers.set(id, { runId: input.runId, detach: resolve })
        )
    const callTime = sandbox
      ? undefined
      : setTimeout(() => this.detachers.get(id)?.detach('still_running'), waitSeconds * 1_000)
    try {
      const outcome = await Promise.race([
        run.then((result) => ({ result })),
        detached.then((reason) => ({ reason }))
      ])
      if ('reason' in outcome) {
        input.signal?.removeEventListener('abort', abort)
        return await this.continueInBackground(id, cwd, input, run, outcome.reason)
      }
      return await this.completeSession(id, outcome.result)
    } finally {
      clearTimeout(callTime)
      this.detachers.delete(id)
      input.signal?.removeEventListener('abort', abort)
      await sandbox?.cleanup()
    }
  }

  private openSession(
    id: string,
    cwd: string,
    input: CommandServiceRunInput,
    background: boolean,
    pty: boolean
  ): void {
    this.terminals.start({
      id,
      runId: input.runId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
      title: input.title,
      command: input.command,
      cwd,
      background,
      pty
    })
  }

  /**
   * Records how a command ended. Output from a pseudo-terminal is replaced by the text the
   * terminal shows: the raw stream is full of cursor moves and repaints a model cannot read.
   */
  private async completeSession(
    id: string,
    result: ShellCommandResult
  ): Promise<ShellCommandResult> {
    const stoppedByUser = this.stoppedByUser.delete(id)
    if (result.outlived) this.terminals.append(id, `\r\n${OUTLIVED_NOTE}\r\n`)
    await this.terminals.finish(id, { state: sessionState(result), exitCode: result.exitCode })
    let completed: ShellCommandResult = stoppedByUser
      ? {
          ...result,
          stoppedByUser: true,
          error: 'The user stopped this command'
        }
      : result
    if (result.terminal) {
      const text = ((await this.terminals.lines(id)) ?? []).join('\n')
      const cut = text.length > MAX_RENDERED_OUTPUT
      // The raw stream's size says nothing here: a repainted progress bar is long and complete,
      // while the terminal's history keeps only its last lines of a long output.
      const truncated = cut || this.terminals.droppedLines(id)
      completed = {
        ...completed,
        stdout: cut ? text.slice(-MAX_RENDERED_OUTPUT) : text,
        truncated,
        outputPath: truncated ? this.outputPath(id) : undefined
      }
    }
    return completed
  }

  /** Turns a foreground command whose call has returned into a background task. */
  private async continueInBackground(
    id: string,
    cwd: string,
    input: CommandServiceRunInput,
    run: Promise<ShellCommandResult>,
    reason: CommandDetachReason
  ): Promise<OwnedBackgroundTask> {
    const task: OwnedBackgroundTask = {
      id,
      runId: input.runId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      title: input.title,
      command: input.command,
      cwd,
      status: 'running',
      startedAt: this.terminals.get(id)?.startedAt ?? Date.now()
    }
    this.backgroundTasks.set(id, task)
    this.persist(task)
    this.terminals.moveToBackground(id)
    this.followBackground(task, run)
    const lines = (await this.terminals.lines(id)) ?? []
    return {
      ...task,
      detached: reason,
      ...(lines.length ? { recentOutput: lines.slice(-RECENT_OUTPUT_LINES).join('\n') } : {})
    }
  }

  private followBackground(task: OwnedBackgroundTask, run: Promise<ShellCommandResult>): void {
    void run
      .then((result) => this.completeSession(task.id, result))
      .then((result) => {
        task.result = result
        task.endedAt = Date.now()
        task.status = result.cancelled ? 'cancelled' : result.success ? 'success' : 'error'
        this.queueNotice(task, result)
        this.persist(task)
        this.onTaskUpdate({ ...task })
      })
      // A command ending as the app shuts down has nowhere to record it; nothing else to do.
      .catch((error: unknown) =>
        console.warn('[Commands] Could not record a finished task:', error)
      )
  }

  private startBackground(
    id: string,
    cwd: string,
    input: CommandServiceRunInput
  ): OwnedBackgroundTask {
    const task: OwnedBackgroundTask = {
      id,
      runId: input.runId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      title: input.title,
      command: input.command,
      cwd,
      status: 'running',
      startedAt: Date.now()
    }
    this.backgroundTasks.set(id, task)
    this.persist(task)
    this.followBackground(
      task,
      this.runner.run({
        id,
        command: input.command,
        cwd,
        // Never shorter than the default: a model's `timeout: 30` meant waiting for a server to
        // start, and it stopped the server half a minute in.
        timeoutMs:
          Math.min(86_400, Math.max(BACKGROUND_COMMAND_LIMIT_SECONDS, input.timeoutSecs ?? 0)) *
          1_000,
        outputPath: this.outputPath(id),
        env: {
          ...this.shellEnvironment(input.runId, input.workspaceRoot),
          ...input.secretEnvironment
        },
        terminal: this.terminalEnabled(),
        onStart: ({ pty }) => this.openSession(id, cwd, input, true, pty),
        followLeftovers: () => true,
        onOutput: (data) => this.terminals.append(id, data.chunk)
      })
    )
    return { ...task }
  }

  private queueNotice(task: OwnedBackgroundTask, result: ShellCommandResult): void {
    // The agent stopped it itself, or its run was stopped: there is nothing to tell.
    if (this.seenEndings.delete(task.id)) return
    if (!task.conversationId || (result.cancelled && !result.stoppedByUser)) return
    this.notices.set(task.id, {
      conversationId: task.conversationId,
      taskId: task.id,
      title: task.title,
      command: task.command,
      status: task.status,
      exitCode: result.exitCode,
      durationMs: (task.endedAt ?? Date.now()) - task.startedAt,
      ...(result.stoppedByUser ? { stoppedByUser: true } : {}),
      tail: this.terminals.get(task.id)?.tail ?? []
    })
  }

  /** Background commands of the conversation that ended unseen, each reported once. */
  takeNotices(conversationId: string): BackgroundTaskNotice[] {
    const taken: BackgroundTaskNotice[] = []
    for (const [taskId, notice] of this.notices) {
      if (notice.conversationId !== conversationId) continue
      this.notices.delete(taskId)
      const { conversationId: _owner, ...rest } = notice
      taken.push(rest)
    }
    return taken
  }

  /** The agent saw the command end some other way, as from a wait or a read. */
  markSeen(taskId: string): void {
    // A wait can see a command end before the ending is recorded and its notice queued.
    if (!this.notices.delete(taskId) && this.backgroundTasks.get(taskId)?.status === 'running') {
      this.seenEndings.add(taskId)
    }
  }

  listBackground(scope: BackgroundTaskScope = {}): OwnedBackgroundTask[] {
    return [...this.backgroundTasks.values()]
      .filter((task) => inScope(task, scope))
      .sort((left, right) => right.startedAt - left.startedAt)
      .map((task) => ({ ...task, result: compactResult(task.result) }))
  }

  cancelBackground(taskId: string, scope: BackgroundTaskScope = {}): boolean {
    const task = this.backgroundTasks.get(taskId)
    if (!task || !inScope(task, scope)) return false
    const cancelled = this.runner.cancel(taskId)
    if (cancelled) {
      task.status = 'cancelled'
      task.endedAt = Date.now()
      this.persist(task)
      this.onTaskUpdate({ ...task })
    }
    return cancelled
  }

  /** Whether a command, foreground or background, belongs to the conversation. */
  ownsCommand(id: string, scope: BackgroundTaskScope): boolean {
    const session = this.terminals.get(id)
    // A background command's terminal opens once its shell has started, after its ID was handed
    // back: a wait sent right after the shell call found no such command.
    if (!session) {
      const task = this.backgroundTasks.get(id)
      return Boolean(task && inScope(task, scope))
    }
    if (scope.conversationId) return session.conversationId === scope.conversationId
    return !scope.runId || session.runId === scope.runId
  }

  /** The user stopped one command; the agent is told so and goes on. */
  stopByUser(id: string): boolean {
    if (!this.runner.isRunning(id)) return false
    this.stoppedByUser.add(id)
    const task = this.backgroundTasks.get(id)
    if (task) return this.cancelBackground(id)
    return this.runner.cancel(id)
  }

  /** Stops waiting on a foreground command and lets it run on in the background. */
  moveToBackground(id: string): boolean {
    const detacher = this.detachers.get(id)
    if (!detacher) return false
    detacher.detach('user')
    return true
  }

  /**
   * The user sent a run a message: the foreground commands it waits on go on in the background,
   * so their calls return and the model reads the message now rather than when they end.
   */
  detachRun(runId: string): number {
    let moved = 0
    for (const { runId: owner, detach } of this.detachers.values()) {
      if (owner !== runId) continue
      detach('user_message')
      moved++
    }
    return moved
  }

  /** Types into a running command, as at its terminal. */
  write(id: string, data: string): boolean {
    const written = this.runner.write(id, data)
    if (written) this.terminals.inputSent(id)
    return written
  }

  cancelRun(runId: string): void {
    for (const task of this.backgroundTasks.values()) {
      if (task.runId === runId && task.status === 'running')
        this.cancelBackground(task.id, { runId })
    }
  }

  cancelAll(): void {
    this.runner.cancelAll()
  }
}
