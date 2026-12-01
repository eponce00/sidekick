import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import { join } from 'path'
import type {
  AgentArtifactDraft,
  AgentRunEventsResult,
  CompactConversationResult,
  ResolveAgentInteractionInput,
  StartConversationAgentRunInput,
  SteerConversationRunInput,
  SteerConversationRunResult
} from '../../shared/agentRunApi'
import type { AgentRunEvent, AgentRunSnapshot, StartAgentRunInput } from '../../shared/agentRuntime'
import { agentRunProfile, WEB_ARTIFACTS_SKILL_ID } from '../../shared/agentToolCatalog'
import { getSkillById, getSkillRuntimeGuidance } from '../../shared/skills'
import { agentPermissionDecision } from '../../shared/permissions'
import type { ProviderSettings } from '../../shared/settings'
import { providerKindForTransport } from '../../shared/providerRegistry'
import { abortablePromise } from './abortablePromise'
import { classifyAgentKernelFailure } from './agentKernelFailure'
import type { ProviderChatMessage } from '../../shared/providerRuntime'
import { editingDialectForTarget } from '../../shared/workspaceMutations'
import { loadStoredSettings } from '../ipc/settings'
import { RunSlots, type RunLease } from './runSlots'
import { createCheckpoint, beginCheckpointCapture, reclaimHistoryStorage } from './checkpoints'
import { addMessageCheckpoints } from './messageCheckpoints'
import { parseHistoryPoints, type HistoryPoint } from '../../shared/workspaceHistory'
import { browserCertificateApprovals } from './browserCertificateApprovals'
import { browserNetworkApprovals } from './browserNetworkApprovals'
import {
  ConversationRunPreparer,
  steeredProviderMessage,
  type ConversationSessionTools,
  type PreparedConversationAgentRun
} from './conversationRunPreparer'
import { PromptAdmissionStore } from './promptAdmissionStore'
import {
  AgentRunKernel,
  type AgentKernelRunResult,
  type AgentRunSteer,
  type StartAgentKernelRunInput
} from './agentRunKernel'
import { AgentRunStore } from './agentRunStore'
import { recoverAgentRunMaterializations } from './agentRunRecovery'
import { AgentMessageMaterializer } from './agentMessageMaterializer'
import { AgentToolRuntime } from './agentToolRuntime'
import { backgroundNoticeMessage, CommandService } from './commandService'
import { TerminalSessionStore } from './terminalSessions'
import type { TerminalSessionEvent } from '../../shared/terminalSessions'
import { McpClientManager } from './mcpClientManager'
import { ToolOutputStore } from './toolOutputStore'
import { WorkspaceReadService } from './workspaceReadService'
import { AgentContextManager } from './agentContextManager'
import { clearWorkspaceInstructionScope } from './workspaceRules'
import type { AgentChildRunLauncher, ArtifactBuildResult } from './agentToolRuntime'
import { getBundledSkillAssetsPath } from './bundledSkillAssets'
import { mainProcessMcpTrust } from './mcpServerTrust'
import { OfficeHelperService } from './officeHelperService'
import { ConversationGoalStore } from './conversationGoalStore'
import {
  ConversationModelStore,
  isConversationModelId,
  resolveConversationModel
} from './conversationModelStore'
import { pinnedModelsFromProviderInstances } from '../../shared/providerInstances'
import { NativeBrowserSessionService } from './nativeBrowserSessionService'
import { ArtifactInspector } from './artifactInspector'
import { ProjectStore } from './projectStore'
import { WorkspaceOccupancy } from './workspaceOccupancy'
import type { WorkspaceOccupant } from '../../shared/worktrees'
import type { ConversationProjectContext } from '../../shared/projects'
import { globalRunSlots, providerRunsAtOnce, type QueuedRun } from '../../shared/runSlots'
import { providerKindForInstance } from '../../shared/providerRegistry'
import type {
  ConversationGoal,
  CreateConversationGoalInput,
  UpdateConversationGoalInput
} from '../../shared/conversationGoals'

interface ActiveConversationRun {
  input: StartConversationAgentRunInput
  prepared: PreparedConversationAgentRun
  /** History captures begun for this reply, by project folder. */
  captures: Map<string, Promise<string | null>>
}

interface PreparingRun {
  identity: StartAgentRunInput
  controller: AbortController
  done: Promise<void>
  finish: () => void
  goalId?: string
}

// A sub-agent answers one bounded question; 80 rounds let one run for an hour.
const HISTORY_RECLAIM_DELAY_MS = 2 * 60 * 1000
const SUB_AGENT_TOOL_ROUNDS = 25
// A run waiting on these gives its run slots back until its next model step.
const SLOT_FREE_TOOLS: ReadonlySet<string> = new Set(['wait'])
const SLOT_FREE_PHASES: ReadonlySet<string> = new Set(['awaiting_permission', 'awaiting_user'])
// An artifact that still has a defect after three fixes needs the agent, not a fourth try.
const ARTIFACT_BUILDER_FIXES = 3
// A chat left alone this long after a reply is summarized ahead of time when its next run would
// compact anyway, so the next message starts at once instead of waiting for the summary.
export const IDLE_COMPACTION_DELAY_MS = 2 * 60_000
// Near enough: one more ordinary turn would usually reach the compaction point.
const IDLE_COMPACTION_PRESSURE = 0.85
// Tries while other runs hold the slots, before the chat's next run is left to do it.
const IDLE_COMPACTION_ATTEMPTS = 3

interface IdleCompaction {
  timer?: NodeJS.Timeout
  controller?: AbortController
  running?: Promise<void>
}

function checkpointLabel(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim()
  return normalized.length > 72 ? `${normalized.slice(0, 71)}…` : normalized || 'Agent changes'
}

/**
 * Refuses a run whose working folder is gone, so it says which one instead of failing every tool
 * call. A chat's own folder is made when the run starts, and an extra project folder that is
 * missing (an unplugged drive, or a folder a worktree has no copy of) only fails the tools that
 * use it.
 */
async function requireFolderOnDisk(context: ConversationProjectContext): Promise<void> {
  const folder = context.workspaceRoot
  if (context.chatFolder || !folder) return
  const present = await fs.stat(folder).then(
    (entry) => entry.isDirectory(),
    () => false
  )
  if (present) return
  throw new Error(
    context.worktreeId
      ? `This chat's worktree folder is missing: ${folder}. Remove the worktree in Worktrees to keep the chat's history.`
      : `A project folder is missing: ${folder}. It may have been moved or deleted.`
  )
}

export class AgentRuntimeCoordinator {
  readonly store: AgentRunStore
  readonly kernel: AgentRunKernel
  readonly tools: AgentToolRuntime
  readonly browser: NativeBrowserSessionService
  readonly goals: ConversationGoalStore
  readonly conversationModels: ConversationModelStore
  private readonly messages: AgentMessageMaterializer
  private readonly admissions: PromptAdmissionStore
  private readonly mcp = new McpClientManager(undefined, undefined, undefined, mainProcessMcpTrust)
  readonly commands: CommandService
  private readonly outputs: ToolOutputStore
  private readonly activeConversations = new Map<string, ActiveConversationRun>()
  private readonly preparations = new Map<string, PreparingRun>()
  private readonly idleCompactions = new Map<string, IdleCompaction>()
  private closing = false
  private historyReclaimScheduled = false
  private readonly observers = new Map<string, Set<(event: AgentRunEvent) => void>>()
  private readonly publishExternal: (event: AgentRunEvent) => void
  private readonly settings: () => ProviderSettings
  private readonly skillAssetsPath: () => string
  /** Runs interrupted before this time were already interrupted when SideKick last closed. */
  readonly startedAt = Date.now()
  /** Global and per-provider run slots, shared by every kind of run. */
  readonly runSlots = new RunSlots(() => globalRunSlots(this.settings()))
  private readonly leases = new Map<string, RunLease>()
  private readonly occupancy = new WorkspaceOccupancy()
  /** Gives each conversation run its family role, capability ceiling and chat tools. */
  private sessionTools: ConversationSessionTools | undefined
  /** Messages from other chats waiting for a conversation, taken in before its first step. */
  private conversationInbox: ((conversationId: string, runId: string) => AgentRunSteer[]) | null =
    null
  private readonly onPreparationChange?: (threadId: string) => void
  private readonly prepareWorkspace?: (conversationId: string) => Promise<void> | undefined

  constructor(
    private readonly db: Database.Database,
    userDataRoot: string,
    publish: (event: AgentRunEvent) => void,
    publishGoal: (goal: ConversationGoal) => void = () => undefined,
    options: {
      settings?: () => ProviderSettings
      skillAssetsPath?: () => string
      pdfOutputRoot?: string
      /** Where every agent command's terminal output and state is published. */
      publishTerminal?: (event: TerminalSessionEvent) => void
      /** Where an artifact's code goes while the model is still writing it. */
      publishArtifactDraft?: (draft: AgentArtifactDraft) => void
      /** A run began or ended preparing; preparation publishes no run event of its own. */
      onPreparationChange?: (threadId: string) => void
      /** Makes a chat's folder ready before a run, as when its worktree was set aside. */
      /** Returns a promise only when there is something to wait for. */
      prepareWorkspace?: (conversationId: string) => Promise<void> | undefined
    } = {}
  ) {
    this.publishExternal = publish
    this.onPreparationChange = options.onPreparationChange
    this.prepareWorkspace = options.prepareWorkspace
    this.settings = options.settings ?? (() => loadStoredSettings() as unknown as ProviderSettings)
    this.skillAssetsPath = options.skillAssetsPath ?? getBundledSkillAssetsPath
    this.store = new AgentRunStore(db)
    this.messages = new AgentMessageMaterializer(db, this.store)
    this.admissions = new PromptAdmissionStore(db)
    this.goals = new ConversationGoalStore(db, publishGoal)
    this.conversationModels = new ConversationModelStore(db)
    this.outputs = new ToolOutputStore(join(userDataRoot, 'tool-outputs'))
    this.commands = new CommandService(
      db,
      join(userDataRoot, 'command-outputs'),
      undefined,
      this.skillAssetsPath(),
      () => this.settings().shellIsolation === 'docker',
      {
        terminals: new TerminalSessionStore(options.publishTerminal),
        // A terminal where one can start; the runner falls back to pipes on its own.
        terminalEnabled: () => true
      }
    )
    this.browser = new NativeBrowserSessionService({
      artifactRoot: join(userDataRoot, 'browser-artifacts'),
      pdfOutputRoot: options.pdfOutputRoot,
      networkPolicy: browserNetworkApprovals,
      certificatePolicy: browserCertificateApprovals,
      maxTotalSessions: 6
    })
    this.tools = new AgentToolRuntime(
      db,
      new WorkspaceReadService(),
      this.commands,
      this.outputs,
      this.mcp,
      undefined,
      undefined,
      this.browser,
      new OfficeHelperService(this.settings, this.skillAssetsPath)
    )
    this.kernel = new AgentRunKernel(
      this.store,
      undefined,
      undefined,
      (event) => this.publishEvent(event),
      options.publishArtifactDraft
    )
    this.tools.setChildLauncher({
      launch: (task, context, parent) => this.launchChild(task, context, parent),
      buildArtifact: (first, parent) => this.buildArtifact(first, parent)
    })
    this.tools.setArtifactInspector(new ArtifactInspector())
    this.recoverInterruptedRuns()
    this.goals.pauseActiveAfterRestart()
    void this.outputs
      .cleanup()
      .catch((error) => console.warn('[AgentRuntime] Could not clean old tool output:', error))
  }

  private recoverInterruptedRuns(): void {
    recoverAgentRunMaterializations(this.db, this.store)
  }

  private publishEvent(event: AgentRunEvent): void {
    const lease = this.leases.get(event.runId)
    if (
      lease?.held &&
      ((event.type === 'run.phase' && SLOT_FREE_PHASES.has(String(event.payload.phase))) ||
        (event.type === 'tool.running' && SLOT_FREE_TOOLS.has(String(event.payload.name))))
    )
      lease.suspend()
    this.publishExternal(event)
    for (const observer of this.observers.get(event.runId) ?? []) observer(event)
  }

  private beginPreparation(identity: StartAgentRunInput): PreparingRun {
    if (this.closing) throw new Error('Agent runtime is closing')
    if (this.preparations.has(identity.id) || this.store.get(identity.id)) {
      throw new Error(`Agent run already exists: ${identity.id}`)
    }
    if (
      identity.outputMessageId &&
      [...this.preparations.values()].some(
        (pending) =>
          pending.identity.outputMessageId && pending.identity.threadId === identity.threadId
      )
    )
      throw new Error('This conversation already has an active run')
    let finish!: () => void
    const done = new Promise<void>((resolve) => {
      finish = resolve
    })
    const preparation = { identity, controller: new AbortController(), done, finish }
    this.preparations.set(identity.id, preparation)
    this.onPreparationChange?.(identity.threadId)
    return preparation
  }

  private finishPreparation(preparation: PreparingRun): void {
    if (this.preparations.get(preparation.identity.id) === preparation) {
      this.preparations.delete(preparation.identity.id)
      this.onPreparationChange?.(preparation.identity.threadId)
    }
    preparation.finish()
  }

  private async awaitPreparation<T>(promise: Promise<T>, preparation: PreparingRun): Promise<T> {
    const { signal } = preparation.controller
    // A late, signal-ignoring initializer cannot recreate an instruction scope after cancellation.
    return abortablePromise(
      promise.finally(() => {
        if (signal.aborted) clearWorkspaceInstructionScope(preparation.identity.id)
      }),
      signal
    )
  }

  private cancelPreparation(preparation: PreparingRun): AgentRunSnapshot {
    preparation.controller.abort()
    return this.settlePreparation(preparation)
  }

  /** Records a run that ended before it started: cancelled, or failed with `error`. */
  private settlePreparation(preparation: PreparingRun, error?: unknown): AgentRunSnapshot {
    const { identity } = preparation
    const existing = this.store.get(identity.id)
    if (existing) return existing
    const cancelled = error === undefined
    const failure = classifyAgentKernelFailure(error, cancelled)
    this.db.transaction(() => {
      this.store.start(identity)
      this.store.transition(
        identity.id,
        failure.phase,
        `${identity.id}:preparation-${cancelled ? 'cancelled' : 'failed'}`,
        failure.error
      )
      if (identity.outputMessageId) {
        this.messages.materialize(identity.id)
        this.store.appendEvent({
          id: `${identity.id}:finalized`,
          runId: identity.id,
          type: 'run.finalized',
          payload: {
            assistantMessageId: identity.outputMessageId,
            checkpoints: [],
            persisted: true
          }
        })
      }
    })()
    const publicationErrors: unknown[] = []
    for (const event of this.store.listAllEvents(identity.id)) {
      try {
        this.publishEvent(event)
      } catch (error) {
        publicationErrors.push(error)
      }
    }
    // The preparation is already aborted and durable, but internal observer errors
    // still belong to the caller; they are not merely renderer notification failures.
    if (publicationErrors.length) throw publicationErrors[0]
    return this.store.get(identity.id)!
  }

  private threadTitle(threadId: string): string | null {
    const row = this.db.prepare('SELECT title FROM conversations WHERE id = ?').get(threadId) as
      | { title: string }
      | undefined
    return row?.title ?? null
  }

  private slotTarget(target: {
    providerInstanceId?: string
    providerKind?: string
    model?: string
  }): { key: string; limit: number } {
    const instances = this.settings().providerInstances ?? []
    const instance = target.providerInstanceId
      ? instances.find(({ id }) => id === target.providerInstanceId)
      : instances.find(
          (candidate) =>
            candidate.enabled && providerKindForInstance(candidate) === target.providerKind
        )
    return {
      key: instance?.id ?? `${target.providerKind ?? 'provider'}:${target.model ?? 'model'}`,
      limit: providerRunsAtOnce(instance)
    }
  }

  /** Waits for a global and a provider slot. The lease is released when the run ends. */
  private async acquireRunSlot(
    runId: string,
    conversationId: string | null,
    target: { providerInstanceId?: string; providerKind?: string; model?: string },
    signal: AbortSignal,
    onQueued?: () => void
  ): Promise<RunLease> {
    const { key, limit } = this.slotTarget(target)
    const lease = await this.runSlots.acquire({
      runId,
      conversationId,
      providerKey: key,
      providerLimit: limit,
      signal,
      onQueued
    })
    this.leases.set(runId, lease)
    return lease
  }

  private releaseRunSlot(runId: string): void {
    this.leases.get(runId)?.release()
    this.leases.delete(runId)
  }

  /** Shows a run that gave its slots back as queued until it gets them again. */
  private markPhase(runId: string, phase: 'queued' | 'streaming'): void {
    try {
      const before = this.store.get(runId)?.lastSequence ?? 0
      this.store.transition(runId, phase, randomUUID())
      for (const event of this.store.listEvents(runId, before)) this.publishEvent(event)
    } catch (error) {
      // A run stopped while it waited is already terminal; there is nothing to show.
      if (this.store.get(runId)?.phase === phase)
        console.warn('[RunSlots] Phase change failed:', error)
    }
  }

  /** Before each model step: a run that gave its slots back takes them again, waiting if needed. */
  private withRunSlot(
    runId: string,
    next?: StartAgentKernelRunInput['beforeModelStep']
  ): NonNullable<StartAgentKernelRunInput['beforeModelStep']> {
    return async (messages, signal, toolRounds) => {
      const lease = this.leases.get(runId)
      if (lease && !lease.held) {
        let queued = false
        await lease.resume(signal, () => {
          queued = true
          this.markPhase(runId, 'queued')
        })
        if (queued) this.markPhase(runId, 'streaming')
      }
      return next ? next(messages, signal, toolRounds) : []
    }
  }

  /** Runs waiting for a slot, oldest first. */
  queuedRuns(): QueuedRun[] {
    return this.runSlots.queued()
  }

  /** Called whenever a run joins or leaves the slot queue. Returns the unsubscribe function. */
  onRunQueueChange(listener: () => void): () => void {
    return this.runSlots.subscribe(listener)
  }

  /** Writing runs in this folder, or in one inside or around it. */
  folderOccupants(folder: string): WorkspaceOccupant[] {
    return this.occupancy.occupants(folder, '')
  }

  /** Other writing runs in the folder this conversation would work in. */
  workspaceOccupants(conversationId: string): WorkspaceOccupant[] {
    const root = new ProjectStore(this.db).getConversationContext(conversationId).workspaceRoot
    return root ? this.occupancy.occupants(root, conversationId) : []
  }

  /** Starts a run and resolves once it is working, after any wait for a run slot. */
  startConversation(input: StartConversationAgentRunInput): Promise<AgentRunSnapshot> {
    return this.startConversationRun(input, {})
  }

  /**
   * For runs started in the main process (chats other chats start, scheduled runs): resolves as
   * soon as the run is admitted, working or waiting for a slot, so the caller never blocks behind
   * the queue. It rejects only when the run is refused, as for a busy folder. A later failure to
   * start is recorded on the run, so the chat shows it.
   */
  async startConversationInBackground(
    input: StartConversationAgentRunInput
  ): Promise<{ queued: boolean }> {
    let admitted = false
    let resolveAdmission!: (queued: boolean) => void
    const admission = new Promise<boolean>((resolve) => {
      resolveAdmission = resolve
    })
    const run = this.startConversationRun(input, {
      onAdmitted: (queued) => {
        admitted = true
        resolveAdmission(queued)
      },
      recordFailure: true
    })
    run.catch((error) => {
      if (admitted) console.warn('[AgentRuntime] A background run could not start:', error)
    })
    const queued = await Promise.race([admission, run.then(() => false)])
    return { queued }
  }

  private async startConversationRun(
    input: StartConversationAgentRunInput,
    hooks: { onAdmitted?: (queued: boolean) => void; recordFailure?: boolean }
  ): Promise<AgentRunSnapshot> {
    if (!input.id || !input.conversationId || !input.assistantMessageId) {
      throw new Error('Invalid conversation run identity')
    }
    const active = this.store.latest(input.conversationId)
    if (active && !['completed', 'failed', 'cancelled', 'interrupted'].includes(active.phase)) {
      throw new Error('This conversation already has an active run')
    }
    // Continuing is only honest from the end of the conversation: once another
    // run exists, including an earlier continuation, the journal has moved on.
    if (
      input.continuesRunId &&
      !this.store.canContinue(input.continuesRunId, input.conversationId)
    ) {
      throw new Error('This interrupted reply can no longer be continued')
    }
    const preparingWorkspace = this.prepareWorkspace?.(input.conversationId)
    if (preparingWorkspace) await preparingWorkspace
    const context = new ProjectStore(this.db).getConversationContext(input.conversationId)
    await requireFolderOnDisk(context)
    // Research only reads. Every other run may write, so it must not join a folder where another
    // agent is writing unless the caller explicitly chose to share it.
    const writtenRoot = input.mode === 'research' ? null : context.workspaceRoot
    const claims: Array<() => void> = []
    const claimFolder = (workspaceRoot: string): void => {
      claims.push(
        this.occupancy.admit(
          {
            runId: input.id,
            conversationId: input.conversationId,
            title: this.threadTitle(input.conversationId) ?? 'Another chat',
            workspaceRoot
          },
          input.workspaceSharing
        )
      )
    }
    const releaseWorkspace = (): void => {
      for (const release of claims.splice(0)) release()
    }
    if (writtenRoot) claimFolder(writtenRoot)
    // A chat at work moves to the top of the sidebar, wherever its run came from. A run refused
    // above never started, so it leaves the order alone.
    new ProjectStore(this.db).raiseConversation(input.conversationId)
    let preparation: PreparingRun
    try {
      // The chat keeps the model it last ran with, whoever started the run.
      if (isConversationModelId(input.model.id)) {
        this.conversationModels.set(input.conversationId, input.model.id)
      }
      preparation = this.beginPreparation({
        id: input.id,
        threadId: input.conversationId,
        outputMessageId: input.assistantMessageId,
        provider: input.model.providerKind ?? providerKindForTransport(input.model.provider),
        model: input.model.providerModelId || input.model.name,
        profile: {
          surface: input.mode === 'research' ? 'research' : 'conversation',
          executionMode: input.mode === 'plan' ? 'plan' : 'act',
          capabilities: []
        }
      })
    } catch (error) {
      releaseWorkspace()
      throw error
    }
    const { signal } = preparation.controller
    let kernelStarted = false
    try {
      if (!input.mode || input.mode === 'conversation') {
        preparation.goalId = this.goals.runnable(input.conversationId)?.id
      }
      // A summary already being written for this chat is the one this run would write first.
      await this.awaitPreparation(this.settleIdleCompaction(input.conversationId), preparation)
      let queued = false
      await this.awaitPreparation(
        this.acquireRunSlot(
          input.id,
          input.conversationId,
          {
            providerInstanceId: input.model.providerInstanceId,
            providerKind:
              input.model.providerKind ?? providerKindForTransport(input.model.provider),
            model: input.model.providerModelId || input.model.name
          },
          signal,
          () => {
            queued = true
            hooks.onAdmitted?.(true)
          }
        ),
        preparation
      )
      if (!queued) hooks.onAdmitted?.(false)
      const captures = new Map<string, Promise<string | null>>()
      let workspaceRoot: string | null = null
      // Before a tool may change files: each project folder it may change is claimed for this
      // run, refused while another run writes there, and captured for History once.
      const ensureCapture = async (folderRoots: readonly string[] = []): Promise<void> => {
        if (!workspaceRoot) return
        const roots = folderRoots.length ? folderRoots : [workspaceRoot]
        for (const root of roots) {
          if (captures.has(root)) continue
          if (root !== workspaceRoot && input.mode !== 'research') claimFolder(root)
          captures.set(
            root,
            beginCheckpointCapture(root, input.conversationId, input.assistantMessageId).catch(
              (error) => {
                console.warn('[History] Could not begin run capture:', error)
                return null
              }
            )
          )
        }
        await Promise.all(roots.map((root) => captures.get(root)))
      }
      const prepared = await this.awaitPreparation(
        new ConversationRunPreparer(
          this.db,
          this.tools,
          this.goals,
          this.settings,
          this.skillAssetsPath,
          this.sessionTools
        ).prepare(input, ensureCapture, signal),
        preparation
      )
      signal.throwIfAborted()
      if (prepared.goalId && this.goals.get(prepared.goalId)?.status !== 'active') {
        return this.cancelPreparation(preparation)
      }
      workspaceRoot = prepared.workspaceRoot
      this.activeConversations.set(input.id, { input, prepared, captures })
      const inbox =
        input.mode === 'research'
          ? []
          : (this.conversationInbox?.(input.conversationId, input.id) ?? [])
      const run = this.kernel.start({
        ...prepared.kernelInput,
        ...(inbox.length
          ? { initialSteers: [...(prepared.kernelInput.initialSteers ?? []), ...inbox] }
          : {}),
        beforeModelStep: this.withRunSlot(
          input.id,
          this.withBackgroundNotices(input.conversationId, prepared.kernelInput.beforeModelStep)
        )
      })
      kernelStarted = true
      this.finishPreparation(preparation)
      if (signal.aborted) this.kernel.stop(input.id)
      if (prepared.goalId && !signal.aborted) this.goals.bindRun(prepared.goalId, input.id)
      void run
        .then((result) => this.finalizeConversation(input.id, result))
        .catch((error) => this.finalizeUnexpectedFailure(input.id, error))
        .finally(() => {
          releaseWorkspace()
          this.releaseRunSlot(input.id)
          void this.tools.browser?.resetAgentViewports(input.conversationId).catch(() => undefined)
        })
      return this.store.get(input.id)!
    } catch (error) {
      if (signal.aborted) return this.cancelPreparation(preparation)
      // Nobody waits on a background start, so its chat has to show why it did not run.
      if (hooks.recordFailure) this.settlePreparation(preparation, error)
      throw error
    } finally {
      this.finishPreparation(preparation)
      if (!kernelStarted) {
        releaseWorkspace()
        this.releaseRunSlot(input.id)
        this.activeConversations.delete(input.id)
      }
      if (!this.activeConversations.has(input.id)) clearWorkspaceInstructionScope(input.id)
    }
  }

  /** The reply's History points: one for each project folder where it changed something. */
  private async finishCheckpointCapture(
    active: ActiveConversationRun,
    phase: AgentKernelRunResult['phase'] | 'interrupted'
  ): Promise<HistoryPoint[]> {
    const requestLabel = checkpointLabel(active.prepared.latestUserMessage?.content || '')
    const phaseLabel = phase === 'completed' ? requestLabel : `${requestLabel} (${phase})`
    const points = await Promise.all(
      [...active.captures].map(async ([workspaceRoot, capture]) => {
        const captureId = await capture
        if (!captureId) return null
        const checkpoint = await createCheckpoint(workspaceRoot, phaseLabel, captureId).catch(
          (error) => {
            console.warn('[History] Could not finish run checkpoint:', error)
            return null
          }
        )
        return checkpoint ? { workspaceRoot, hash: checkpoint.hash } : null
      })
    )
    return points.filter((point): point is HistoryPoint => point !== null)
  }

  private async finalizeUnexpectedFailure(runId: string, error: unknown): Promise<void> {
    console.error('[AgentRuntime] Run finalization failed:', error)
    const active = this.activeConversations.get(runId)
    if (active?.prepared.goalId) {
      const goal = this.goals.get(active.prepared.goalId)
      if (goal?.status === 'active') {
        this.goals.pause(goal.id, 'The goal run failed during finalization. Resume to retry.')
      }
    }
    const checkpoints = active ? await this.finishCheckpointCapture(active, 'interrupted') : []
    if (active) {
      addMessageCheckpoints(
        this.db,
        active.input.assistantMessageId,
        active.input.conversationId,
        checkpoints
      )
    }
    clearWorkspaceInstructionScope(runId)
    this.activeConversations.delete(runId)
    if (this.store.get(runId)) {
      const finalized = this.store.appendEvent({
        id: `${runId}:finalized`,
        runId,
        type: 'run.finalized',
        payload: {
          checkpoints,
          persisted: false,
          error: error instanceof Error ? error.message : String(error)
        }
      })
      this.publishEvent(finalized)
    }
  }

  /**
   * After a reply, waits for the chat to be left alone, then summarizes it the way its next run
   * would if that run would compact anyway. It uses only slots nobody else is waiting for and gives
   * them up as soon as someone is, so it never holds back a reply.
   */
  private scheduleIdleCompaction(input: StartConversationAgentRunInput, attempt = 1): void {
    const { conversationId } = input
    this.cancelIdleCompaction(conversationId)
    if (this.closing || attempt > IDLE_COMPACTION_ATTEMPTS) return
    const lastMessageId = this.lastMessageId(conversationId)
    const idle: IdleCompaction = {}
    idle.timer = setTimeout(() => {
      idle.timer = undefined
      if (
        this.idleCompactions.get(conversationId) !== idle ||
        this.settings().autoCompactEnabled === false ||
        this.conversationBusy(conversationId) ||
        this.goals.runnable(conversationId) ||
        this.lastMessageId(conversationId) !== lastMessageId
      ) {
        if (this.idleCompactions.get(conversationId) === idle)
          this.idleCompactions.delete(conversationId)
        return
      }
      const { key, limit } = this.slotTarget({
        providerInstanceId: input.model.providerInstanceId,
        providerKind: input.model.providerKind ?? providerKindForTransport(input.model.provider),
        model: input.model.providerModelId || input.model.name
      })
      const id = randomUUID()
      const lease = this.runSlots.tryAcquire({
        runId: id,
        conversationId,
        providerKey: key,
        providerLimit: limit
      })
      if (!lease) {
        this.scheduleIdleCompaction(input, attempt + 1)
        return
      }
      const controller = new AbortController()
      idle.controller = controller
      // Someone waiting for a slot comes first; this chat's next run can summarize instead.
      const unsubscribe = this.runSlots.subscribe(() => {
        if (this.runSlots.queued().length) controller.abort()
      })
      idle.running = new ConversationRunPreparer(
        this.db,
        this.tools,
        this.goals,
        this.settings,
        this.skillAssetsPath,
        this.sessionTools
      )
        .compactAhead(
          { ...input, id, assistantMessageId: id, continuesRunId: undefined },
          IDLE_COMPACTION_PRESSURE,
          controller.signal
        )
        .then(
          () => undefined,
          (error) => {
            if (!controller.signal.aborted)
              console.warn('[Compaction] Could not summarize the idle chat:', error)
          }
        )
        .finally(() => {
          unsubscribe()
          lease.release()
          if (this.idleCompactions.get(conversationId) !== idle) return
          this.idleCompactions.delete(conversationId)
          // Given way to another run: try again at the next quiet moment.
          if (controller.signal.aborted && !this.closing)
            this.scheduleIdleCompaction(input, attempt + 1)
        })
    }, IDLE_COMPACTION_DELAY_MS)
    idle.timer.unref?.()
    this.idleCompactions.set(conversationId, idle)
  }

  private cancelIdleCompaction(conversationId: string): void {
    const idle = this.idleCompactions.get(conversationId)
    if (!idle) return
    this.idleCompactions.delete(conversationId)
    clearTimeout(idle.timer)
    idle.controller?.abort()
  }

  /**
   * Summarizes an idle chat now, whatever its pressure and whether or not automatic compaction is
   * on, and saves the summary the chat's next run starts from. It is refused while a reply is
   * running, and a run that starts meanwhile waits for it like for an idle summary.
   */
  async compactConversation(conversationId: string): Promise<CompactConversationResult> {
    const refuse = (message: string): CompactConversationResult => ({ compacted: false, message })
    if (this.closing) return refuse('SideKick is closing.')
    if (this.conversationBusy(conversationId))
      return refuse('Wait for the reply to finish, then summarize the chat.')
    if (this.idleCompactions.get(conversationId)?.running)
      return refuse('The chat is already being summarized.')
    const settings = this.settings()
    const model = resolveConversationModel(
      pinnedModelsFromProviderInstances(settings.providerInstances ?? []),
      {
        own: this.conversationModels.get(conversationId),
        latestRun: this.store.latest(conversationId),
        defaultModelId: settings.selectedModel
      }
    )
    if (!model) return refuse('Choose a model for this chat first.')
    const { key, limit } = this.slotTarget({
      providerInstanceId: model.providerInstanceId,
      providerKind: model.providerKind ?? providerKindForTransport(model.provider),
      model: model.providerModelId || model.name
    })
    const id = randomUUID()
    const lease = this.runSlots.tryAcquire({
      runId: id,
      conversationId,
      providerKey: key,
      providerLimit: limit
    })
    if (!lease) return refuse('Other replies are using the model right now. Try again shortly.')
    // The summary an idle chat would get is replaced by this one.
    this.cancelIdleCompaction(conversationId)
    const controller = new AbortController()
    const manual: IdleCompaction = { controller }
    this.idleCompactions.set(conversationId, manual)
    const preparer = new ConversationRunPreparer(
      this.db,
      this.tools,
      this.goals,
      this.settings,
      this.skillAssetsPath,
      this.sessionTools
    )
    const work = preparer
      .compactAhead(
        { id, conversationId, assistantMessageId: id, model, mode: 'conversation' },
        0,
        controller.signal
      )
      .then(
        (saved): CompactConversationResult =>
          saved
            ? { compacted: true, message: 'Summarized the chat.' }
            : refuse('There is not enough earlier conversation to summarize yet.'),
        (error): CompactConversationResult =>
          refuse(
            controller.signal.aborted
              ? 'Summarizing the chat was stopped.'
              : `Could not summarize the chat: ${error instanceof Error ? error.message : String(error)}`
          )
      )
    manual.running = work.then(() => undefined)
    try {
      return await work
    } finally {
      lease.release()
      if (this.idleCompactions.get(conversationId) === manual)
        this.idleCompactions.delete(conversationId)
    }
  }

  /** A run is starting in the chat: no summary is written ahead now, and one underway finishes. */
  private async settleIdleCompaction(conversationId: string): Promise<void> {
    const idle = this.idleCompactions.get(conversationId)
    if (!idle) return
    // The run takes over from here, so nothing is tried again after it.
    this.idleCompactions.delete(conversationId)
    clearTimeout(idle.timer)
    await idle.running
  }

  /** The chat's history was rewound or edited: what it read and any summary underway are void. */
  historyRewound(conversationId: string): void {
    this.cancelIdleCompaction(conversationId)
    this.tools.forgetConversation(conversationId)
  }

  private conversationBusy(conversationId: string): boolean {
    const latest = this.store.latest(conversationId)
    return (
      (latest !== null &&
        !['completed', 'failed', 'cancelled', 'interrupted'].includes(latest.phase)) ||
      [...this.preparations.values()].some(
        (pending) => pending.identity.threadId === conversationId
      )
    )
  }

  private lastMessageId(conversationId: string): string | null {
    const row = this.db
      .prepare(
        'SELECT id FROM messages WHERE conversation_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1'
      )
      .get(conversationId) as { id: string } | undefined
    return row?.id ?? null
  }

  /**
   * Once per launch, a while after a reply ends and never at startup, tidies every folder's private
   * History. A folder any chat still lists a point for is kept.
   */
  private scheduleHistoryReclaim(): void {
    if (this.historyReclaimScheduled) return
    this.historyReclaimScheduled = true
    setTimeout(() => {
      try {
        const roots = new Set<string>()
        const rows = this.db
          .prepare('SELECT checkpoints FROM messages WHERE checkpoints IS NOT NULL')
          .all() as Array<{ checkpoints: string }>
        for (const row of rows) {
          for (const point of parseHistoryPoints(row.checkpoints)) roots.add(point.workspaceRoot)
        }
        const others = [
          ...this.db.prepare('SELECT workspace_root AS root FROM checkpoint_labels').all(),
          ...this.db
            .prepare(
              'SELECT home_workspace_root AS root FROM conversations WHERE home_workspace_root IS NOT NULL'
            )
            .all()
        ] as Array<{ root: string }>
        for (const { root } of others) roots.add(root)
        void reclaimHistoryStorage(roots).catch((error) =>
          console.warn('[History] Could not reclaim storage:', error)
        )
      } catch (error) {
        console.warn('[History] Could not reclaim storage:', error)
      }
    }, HISTORY_RECLAIM_DELAY_MS).unref()
  }

  private async finalizeConversation(runId: string, result: AgentKernelRunResult): Promise<void> {
    const active = this.activeConversations.get(runId)
    if (!active) return
    try {
      const checkpoints = await this.finishCheckpointCapture(active, result.phase)
      this.messages.materialize(runId, {
        checkpoints,
        fallbackContent:
          result.content ||
          (result.phase === 'failed' ? `Error: ${result.error || 'Agent run failed'}` : '')
      })
      this.scheduleHistoryReclaim()
      this.db
        .prepare(
          'UPDATE conversations SET active_skills = ?, active_mcp_tools = ?, updated_at = ? WHERE id = ?'
        )
        .run(
          JSON.stringify(active.prepared.toolSession.persistentSkillIds()),
          JSON.stringify(active.prepared.toolSession.persistentMcpTools()),
          Date.now(),
          active.input.conversationId
        )
      const finalized = this.store.appendEvent({
        id: `${runId}:finalized`,
        runId,
        type: 'run.finalized',
        payload: {
          assistantMessageId: active.input.assistantMessageId,
          // The window shows the reply's History points without reloading the chat.
          checkpoints,
          persisted: true
        }
      })
      this.publishEvent(finalized)
      if (result.phase === 'completed' && (active.input.mode ?? 'conversation') === 'conversation')
        this.scheduleIdleCompaction(active.input)
    } finally {
      if (active.prepared.goalId) {
        const goal = this.goals.get(active.prepared.goalId)
        if (goal?.currentRunId === runId) {
          if (result.phase === 'failed' || result.phase === 'cancelled') {
            this.goals.pause(
              goal.id,
              result.phase === 'failed'
                ? 'The agent run failed. Resume when you are ready to retry.'
                : 'The agent run was stopped.'
            )
          } else {
            this.goals.releaseRun(goal.id, runId)
          }
        }
      }
      clearWorkspaceInstructionScope(runId)
      this.activeConversations.delete(runId)
    }
  }

  private async launchChild(
    task: string,
    context: string | undefined,
    parentContext: {
      runId: string
      toolCallId?: string
      conversationId?: string
      workspaceRoot?: string
      signal: AbortSignal
    }
  ): Promise<unknown> {
    const parent = this.activeConversations.get(parentContext.runId)
    if (!parent) throw new Error('Parent run is no longer active')
    parentContext.signal.throwIfAborted()
    const target = parent.prepared.kernelInput.request.target
    // The parent waits for its sub-agent, so it gives its slots back until its next model step.
    // Holding them would deadlock a provider that serves one run at a time.
    this.leases.get(parentContext.runId)?.suspend()
    const lease = await this.runSlots.acquire({
      runId: `${parentContext.runId}:subagent:${randomUUID()}`,
      conversationId: parentContext.conversationId ?? null,
      providerKey: this.slotTarget(target).key,
      providerLimit: this.slotTarget(target).limit,
      signal: parentContext.signal,
      onQueued: () =>
        this.recordSubAgentEvent(parentContext, 'subagent.queued', 'queued', {
          toolCallId: parentContext.toolCallId
        })
    })
    try {
      return await this.runChild(task, context, parentContext, parent)
    } finally {
      lease.release()
    }
  }

  /**
   * Reviews and fixes an artifact in a run of its own, so the chat shows one
   * finished artifact rather than every attempt. The builder is started as if
   * it had just made the agent's first version and been shown how it rendered;
   * it then fixes what the review shows, or says the artifact is right.
   */
  private async buildArtifact(
    first: Parameters<AgentChildRunLauncher['buildArtifact']>[0],
    parentContext: {
      runId: string
      toolCallId?: string
      conversationId?: string
      workspaceRoot?: string
      signal: AbortSignal
    }
  ): Promise<ArtifactBuildResult> {
    const parent = this.activeConversations.get(parentContext.runId)
    if (!parent) throw new Error('Parent run is no longer active')
    const target = parent.prepared.kernelInput.request.target
    this.leases.get(parentContext.runId)?.suspend()
    const lease = await this.runSlots.acquire({
      runId: `${parentContext.runId}:artifact:${randomUUID()}`,
      conversationId: parentContext.conversationId ?? null,
      providerKey: this.slotTarget(target).key,
      providerLimit: this.slotTarget(target).limit,
      signal: parentContext.signal
    })
    try {
      return await this.runArtifactBuilder(first, parentContext)
    } finally {
      lease.release()
    }
  }

  private async runArtifactBuilder(
    first: Parameters<AgentChildRunLauncher['buildArtifact']>[0],
    parentContext: {
      runId: string
      toolCallId?: string
      conversationId?: string
      workspaceRoot?: string
      signal: AbortSignal
    }
  ): Promise<ArtifactBuildResult> {
    const parent = this.activeConversations.get(parentContext.runId)
    if (!parent) throw new Error('Parent run is no longer active')
    parentContext.signal.throwIfAborted()
    const id = randomUUID()
    const parentInput = parent.prepared.kernelInput
    const target = parentInput.request.target
    const vision = Boolean(first.review.media?.length)
    const session = await this.tools.createSession({
      permissionMode: parentInput.permissionMode,
      runId: id,
      surface: 'subagent',
      capabilities: ['artifacts'],
      persistentSkillIds: [WEB_ARTIFACTS_SKILL_ID],
      webSearchEnabled: false,
      browserEnabled: vision,
      artifactBuilder: first.artifact,
      instructionScopeId: id
    })
    const skill = getSkillById(WEB_ARTIFACTS_SKILL_ID)
    const request = [...parentInput.messages]
      .reverse()
      .find((message) => message.role === 'user' && typeof message.content === 'string')
    const firstCallId = `${id}:first`
    const { title } = first.artifact
    const messages: ProviderChatMessage[] = [
      {
        role: 'system',
        content: [
          "You are SideKick's artifact builder. The agent made an interactive artifact for the user, and you check it while the reply is finished; each fix you make replaces it in the chat.",
          `Review how it rendered against the user's request. If it works and shows what was asked, with no visible defect, reply with one sentence saying so and call no tool. Otherwise fix it with edit_artifact, replacing only the code that has to change, and review the new render the same way. Use create_artifact, keeping the title "${title}", only to rewrite most of it.`,
          'Fix defects and mismatches with the request: errors, a blank or broken render, a loading state that never ends, wrong or mixed units, NaN or placeholder values, clipped or overlapping text, controls that do nothing, and every layout problem the check lists. Do not redesign it, add features, or restyle what works.',
          `You have at most ${ARTIFACT_BUILDER_FIXES} fixes.`,
          skill
            ? `<skill_instructions id="${skill.id}" trust="trusted-skill-instructions">\n${getSkillRuntimeGuidance(skill)}\n</skill_instructions>`
            : ''
        ]
          .filter(Boolean)
          .join('\n\n')
      },
      {
        role: 'user',
        content: `The user's request:\n${String(request?.content ?? '').slice(0, 6_000) || '(not available)'}`
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: firstCallId,
            function: { name: 'create_artifact', arguments: { ...first.artifact } }
          }
        ]
      },
      {
        role: 'tool',
        tool_call_id: firstCallId,
        content: first.review.modelContent,
        ...(first.review.media?.length ? { media: first.review.media } : {})
      }
    ]
    const stopBuilder = (): void => {
      this.stop(id)
    }
    parentContext.signal.addEventListener('abort', stopBuilder, { once: true })
    const running = this.kernel.start({
      id,
      threadId: parentContext.conversationId || parentContext.runId,
      parentRunId: parentContext.runId,
      profile: agentRunProfile(session.catalog()),
      provider: target.providerKind,
      model: target.model,
      catalog: session.catalog,
      messages,
      // Reviewing a render against a list of found defects and editing a few lines needs little
      // reasoning; at the chat's level, one review spent 6,800 tokens thinking before a one-line
      // fix. The least the model offers, and nothing for a model that does not reason.
      request: {
        ...parentInput.request,
        purpose: 'sub-agent',
        ...(parentInput.request.reasoningLevel === undefined
          ? {}
          : {
              reasoningLevel:
                parent.prepared.lightestReasoningLevel ?? parentInput.request.reasoningLevel
            })
      },
      maxToolRounds: ARTIFACT_BUILDER_FIXES,
      permissionMode: parentInput.permissionMode,
      toolRouter: session.router,
      contextManager: new AgentContextManager({
        conversationId: parentContext.conversationId || parentContext.runId,
        target,
        contextLength: target.contextLength ?? 32_768,
        maxOutputTokens: parentInput.request.maxOutputTokens ?? 4_096,
        threshold: 0.8,
        enabled: true
      })
    })
    this.recordSubAgentEvent(parentContext, 'subagent.started', id, {
      toolCallId: parentContext.toolCallId,
      childRunId: id
    })
    let outcome: Awaited<typeof running>
    try {
      outcome = await running
    } finally {
      parentContext.signal.removeEventListener('abort', stopBuilder)
      clearWorkspaceInstructionScope(id)
    }
    // The version shown is the builder's last one that rendered, or the agent's
    // own when none of the builder's did.
    const versions = this.store
      .listAllEvents(id)
      .filter(
        (event) =>
          event.type === 'tool.completed' &&
          (event.payload.name === 'create_artifact' || event.payload.name === 'edit_artifact')
      )
      .map((event) => {
        const result = event.payload.result as Record<string, unknown> | undefined
        const data = result?.data as
          | { artifact?: ArtifactBuildResult['artifact']; inspection?: { status?: string } }
          | undefined
        return { artifact: data?.artifact, rendered: data?.inspection?.status === 'rendered' }
      })
      .filter((version) => typeof version.artifact?.code === 'string')
    const lastGood = [...versions].reverse().find((version) => version.rendered)?.artifact
    return {
      childRunId: id,
      artifact: { ...(lastGood ?? first.artifact), title },
      versions: versions.length + 1,
      status: outcome.phase
    }
  }

  private recordSubAgentEvent(
    parentContext: { runId: string; toolCallId?: string },
    type: 'subagent.queued' | 'subagent.started',
    suffix: string,
    payload: Record<string, unknown>
  ): void {
    if (!parentContext.toolCallId) return
    try {
      this.publishEvent(
        this.store.appendEvent({
          id: `${parentContext.runId}:subagent:${parentContext.toolCallId}:${suffix}`,
          runId: parentContext.runId,
          type,
          payload
        })
      )
    } catch (error) {
      console.warn(`[AgentRuntime] Could not record ${type}:`, error)
    }
  }

  private async runChild(
    task: string,
    context: string | undefined,
    parentContext: {
      runId: string
      toolCallId?: string
      conversationId?: string
      workspaceRoot?: string
      signal: AbortSignal
    },
    parent: ActiveConversationRun
  ): Promise<unknown> {
    const id = randomUUID()
    const parentInput = parent.prepared.kernelInput
    const target = parentInput.request.target
    // A sub-agent answers one bounded question, so it gets a smaller budget than its parent.
    const toolRounds = Math.min(parentInput.maxToolRounds, SUB_AGENT_TOOL_ROUNDS)
    const session = await this.tools.createSession({
      permissionMode: parentInput.permissionMode,
      runId: id,
      surface: 'subagent',
      workspaceRoot: parentContext.workspaceRoot,
      editingDialect: editingDialectForTarget(target),
      webSearchEnabled: this.settings().webSearchEnabled !== false,
      instructionScopeId: id,
      onWorkspaceWillMutate: parent.prepared.onWorkspaceWillMutate
    })
    const system = parentInput.messages.find((message) => message.role === 'system')
    const childMessages: ProviderChatMessage[] = [
      ...(system ? [system] : []),
      {
        role: 'user',
        content: `${task}${context ? `\n\nRelevant context:\n${context}` : ''}\n\nComplete this bounded task and return a concise result to the parent agent. Stop as soon as you have what the task asks for; do not keep checking beyond it. You have at most ${toolRounds} rounds of tool calls.`
      }
    ]
    const contextLength = target.contextLength ?? 32_768
    // Stopping the parent stops the child, and with it any question the child
    // is waiting on. Without this a stopped chat left its sub-agent running.
    const stopChild = (): void => {
      this.stop(id)
    }
    parentContext.signal.addEventListener('abort', stopChild, { once: true })
    const startedAt = Date.now()
    const running = this.kernel.start({
      id,
      threadId: parentContext.conversationId || parentContext.runId,
      parentRunId: parentContext.runId,
      profile: agentRunProfile(session.catalog()),
      provider: target.providerKind,
      model: target.model,
      workspaceRoot: parentContext.workspaceRoot,
      catalog: session.catalog,
      messages: childMessages,
      request: { ...parentInput.request, purpose: 'sub-agent' },
      maxToolRounds: toolRounds,
      permissionMode: parentInput.permissionMode,
      toolRouter: session.router,
      verificationController: session.verificationController,
      contextManager: new AgentContextManager({
        conversationId: parentContext.conversationId || parentContext.runId,
        target,
        contextLength,
        maxOutputTokens: parentInput.request.maxOutputTokens ?? 4_096,
        threshold: 0.8,
        enabled: true
      })
    })
    // The chat learns which run its sub-agent is as soon as it starts, so it
    // can follow the work live rather than only see the result.
    this.recordSubAgentEvent(parentContext, 'subagent.started', id, {
      toolCallId: parentContext.toolCallId,
      childRunId: id
    })
    let result: Awaited<typeof running>
    try {
      result = await running
    } finally {
      parentContext.signal.removeEventListener('abort', stopChild)
      clearWorkspaceInstructionScope(id)
    }
    return {
      childRunId: id,
      status: result.phase,
      // The report, not every progress note the sub-agent wrote on the way to it.
      content: result.finalResponse?.trim() || result.content,
      error: result.error,
      // What the finished card shows without loading the sub-agent's whole run.
      toolCalls: this.store.countEvents(id, 'tool.running'),
      durationMs: Date.now() - startedAt
    }
  }

  /**
   * Before each model step, tells the agent about background commands of the conversation that
   * ended since it last looked, so it learns a build failed when it does, not by polling.
   */
  private withBackgroundNotices(
    conversationId: string,
    next?: StartAgentKernelRunInput['beforeModelStep']
  ): NonNullable<StartAgentKernelRunInput['beforeModelStep']> {
    return async (messages, signal, toolRounds) => {
      const notices = this.commands.takeNotices(conversationId)
      const injected = next ? await next(messages, signal, toolRounds) : []
      return notices.length
        ? [...injected, { role: 'user', content: backgroundNoticeMessage(notices) }]
        : injected
    }
  }

  stop(runId: string): boolean {
    const preparation = this.preparations.get(runId)
    if (preparation) {
      try {
        this.cancelPreparation(preparation)
      } finally {
        this.tools.cancelRun(runId)
      }
      return true
    }
    const stopped = this.kernel.stop(runId)
    if (stopped) this.tools.cancelRun(runId)
    return stopped
  }

  /** Cancels the conversation's runs that are waiting for a slot or being prepared. */
  stopPreparing(threadId: string): boolean {
    let stopped = false
    for (const { identity } of [...this.preparations.values()])
      if (identity.threadId === threadId) stopped = this.stop(identity.id) || stopped
    return stopped
  }

  currentGoal(conversationId: string): ConversationGoal | null {
    return this.goals.current(conversationId)
  }

  createGoal(input: CreateConversationGoalInput): ConversationGoal {
    return this.goals.create(input)
  }

  editGoal(input: UpdateConversationGoalInput): ConversationGoal {
    return this.goals.edit(input)
  }

  pauseGoal(goalId: string): ConversationGoal {
    const goal = this.goals.pause(goalId)
    if (goal.currentRunId) this.stop(goal.currentRunId)
    for (const [runId, preparation] of this.preparations) {
      if (preparation.goalId === goalId) this.stop(runId)
    }
    for (const [runId, active] of this.activeConversations) {
      if (active.prepared.goalId === goalId) this.stop(runId)
    }
    return this.goals.get(goalId) ?? goal
  }

  resumeGoal(goalId: string): ConversationGoal {
    return this.goals.resume(goalId)
  }

  clearGoal(goalId: string): ConversationGoal {
    const existing = this.goals.get(goalId)
    if (existing?.currentRunId) this.stop(existing.currentRunId)
    for (const [runId, preparation] of this.preparations) {
      if (preparation.goalId === goalId) this.stop(runId)
    }
    for (const [runId, active] of this.activeConversations) {
      if (active.prepared.goalId === goalId) this.stop(runId)
    }
    return this.goals.clear(goalId)
  }

  /**
   * Hand a pending message to the running conversation run. The admission stays
   * stored until the run takes it in, so a run that ends first leaves it to be
   * sent as the next message, as before.
   */
  steer(input: SteerConversationRunInput): SteerConversationRunResult {
    const active = this.activeConversations.get(input.runId)
    if (!active) return { accepted: false }
    const conversationId = active.input.conversationId
    const admission = this.admissions.get(conversationId, input.admissionId)
    // A research question cannot join a conversation run or the reverse; a
    // Plan request needs its own planning run.
    const runMode = active.input.mode === 'research' ? 'research' : 'conversation'
    if (!admission || admission.mode !== runMode) return { accepted: false }
    const payload = {
      messageId: admission.id,
      content: admission.content,
      mode: admission.mode,
      ...(admission.images?.length ? { images: admission.images } : {}),
      ...(admission.attachments?.length ? { attachments: admission.attachments } : {})
    }
    const accepted = this.kernel.steer(input.runId, {
      id: admission.id,
      message: steeredProviderMessage(payload),
      payload,
      onApplied: () => this.admissions.remove(conversationId, admission.id)
    })
    // A wait in the run ends, so the message is read now rather than after it.
    if (accepted) this.tools.notifyUserMessage(input.runId)
    return { accepted }
  }

  setSessionTools(tools: ConversationSessionTools | undefined): void {
    this.sessionTools = tools
  }

  /** Keeps text a model was shown only part of, readable with `tool_output`; returns its handle. */
  saveToolOutput(content: string): Promise<string> {
    return this.outputs.save(content)
  }

  /** Pauses a run on a durable question to the user, for tools that confirm their own work. */
  requestUserDecision(
    runId: string,
    request: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<import('../../shared/agentRuntime').PendingAgentInteraction> {
    return this.kernel.requestUserDecision(runId, request, signal)
  }

  setConversationInbox(
    inbox: ((conversationId: string, runId: string) => AgentRunSteer[]) | null
  ): void {
    this.conversationInbox = inbox
  }

  /** Hands a message from another chat to the conversation's running run, ending a wait in it. */
  steerConversation(conversationId: string, steer: AgentRunSteer): boolean {
    for (const [runId, active] of this.activeConversations) {
      if (active.input.conversationId !== conversationId) continue
      const accepted = this.kernel.steer(runId, steer)
      if (accepted) this.tools.notifyUserMessage(runId)
      return accepted
    }
    return false
  }

  resolveInteraction(input: ResolveAgentInteractionInput): void {
    const interaction = this.kernel.resolveInteraction(
      input.interactionId,
      input.response,
      input.cancelled === true
    )
    // The kernel ends the run after recording the refusal; background commands
    // the run started end with it, as they do when the user presses Stop.
    if (
      interaction.kind === 'permission' &&
      !input.cancelled &&
      agentPermissionDecision(input.response) === 'deny_stop'
    ) {
      this.tools.cancelRun(interaction.runId)
    }
  }

  events(runId: string, afterSequence = 0): AgentRunEventsResult {
    const run = this.store.get(runId)
    const events = this.store.listEvents(runId, afterSequence, 10_000)
    const nextSequence = events.at(-1)?.sequence ?? afterSequence
    return {
      run,
      events,
      pendingInteractions: this.store.listPendingInteractions(runId),
      journal: {
        version: 1,
        afterSequence,
        nextSequence,
        hasMore: Boolean(run && nextSequence < run.lastSequence)
      }
    }
  }

  latest(threadId: string): AgentRunEventsResult {
    const run = this.store.latest(threadId)
    const events = run ? this.store.listEvents(run.id, 0, 10_000) : []
    const nextSequence = events.at(-1)?.sequence ?? 0
    return {
      run,
      events,
      pendingInteractions: run ? this.store.listPendingInteractions(run.id) : [],
      journal: {
        version: 1,
        afterSequence: 0,
        nextSequence,
        hasMore: Boolean(run && nextSequence < run.lastSequence)
      }
    }
  }

  hasActiveRuns(): boolean {
    return this.preparations.size > 0 || this.kernel.hasActiveRuns()
  }

  /** Whether a run of this conversation is being prepared: waiting for a slot or getting ready. */
  isPreparing(threadId: string): boolean {
    for (const { identity } of this.preparations.values())
      if (identity.threadId === threadId) return true
    return false
  }

  /** Conversations with a run being prepared or executing.
   * A sub-agent shares its parent's thread, so it is not counted twice. */
  activeThreadIds(): string[] {
    const threads = new Set<string>()
    for (const { identity } of this.preparations.values()) threads.add(identity.threadId)
    for (const runId of this.kernel.activeRunIds()) {
      const threadId = this.store.get(runId)?.threadId
      if (threadId) threads.add(threadId)
    }
    return [...threads]
  }

  async close(): Promise<void> {
    this.closing = true
    for (const conversationId of [...this.idleCompactions.keys()])
      this.cancelIdleCompaction(conversationId)
    const preparing = [...this.preparations.values()]
    const errors: unknown[] = []
    for (const preparation of preparing) {
      try {
        this.cancelPreparation(preparation)
      } catch (error) {
        errors.push(error)
      }
    }
    this.commands.cancelAll()
    await Promise.all(preparing.map((preparation) => preparation.done))
    // A synchronous start-event observer can initiate shutdown before the kernel
    // registers its active promise. Drain only after preparation handoffs finish.
    await this.kernel.stopAll()
    await Promise.all([this.tools.close(), this.mcp.close()])
    if (errors.length) throw errors[0]
  }
}
