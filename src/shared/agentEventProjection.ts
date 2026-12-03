import type {
  AgentRunEvent,
  AgentRunPhase,
  ToolExecutionResult,
  ToolPresentationIntent
} from './agentRuntime'
import { formatCompactionContext } from './compactionPrompt'
import type { MessageImageAttachment } from './messageImages'
import type { MessageContextAttachment } from './messageContextAttachments'
import { agentPermissionDecision } from './permissions'
import type { WorkspaceVerificationSummary } from './verification'

export interface ProjectedToolExecution {
  id: string
  callId: string
  title: string
  command: string
  name: string
  input?: Record<string, unknown>
  status: 'pending' | 'running' | 'success' | 'partial' | 'error' | 'denied'
  accessLevel?: 'auto' | 'confirm'
  approvalStatus?: 'pending' | 'approved' | 'denied' | 'auto'
  presentation?: ToolPresentationIntent
  output?: string
  error?: string
  data?: unknown
  outputReference?: import('./agentRuntime').ToolOutputReference
  diagnostics?: import('./agentRuntime').ToolDiagnostic[]
  changes?: import('./agentRuntime').ToolWorkspaceChange[]
  startedAt?: number
  completedAt?: number
}

export type ProjectedContentSegment =
  | { type: 'text'; content: string }
  | { type: 'thinking'; content: string }
  | { type: 'tool'; tool: ProjectedToolExecution }
  | {
      type: 'artifact'
      artifact: {
        type: 'react' | 'html' | 'svg'
        title: string
        code: string
        /** The call is still being written or reviewed; the code is its first version, or empty. */
        isStreaming: boolean
        toolCallId: string
        /** The builder reviewing it, while it does. */
        childRunId?: string
        /** An edit_artifact call that has not finished: the chat keeps the version it changes. */
        editing?: boolean
      }
    }
  | {
      type: 'summary'
      summary: {
        originalTokens: number
        newTokens: number
        messagesCompacted: number
        /** Tool results shortened instead of summarizing history; set only for that strategy. */
        resultsCut?: number
        /** Window the budget used; absent on older events. */
        contextLength?: number
        /** False when the provider never reported a limit and a default was assumed. */
        contextReliable?: boolean
      }
    }
  | {
      type: 'decision'
      decision: {
        id: string
        prompt: string
        status: 'pending' | 'approved' | 'denied'
        currentLimit: number
        roundsUsed: number
        requestedAdditionalRounds: number
      }
    }
  | {
      type: 'interaction'
      interaction: {
        id: string
        kind: 'permission' | 'question' | 'plan_approval'
        status: 'pending' | 'resolved' | 'cancelled'
        request: Record<string, unknown>
        response?: Record<string, unknown>
      }
    }
  | {
      type: 'run_status'
      status: {
        kind: 'retrying'
        reason: string
        detail?: string
        timestamp: number
      }
    }
  | {
      type: 'run_error'
      runError: {
        code?: string
        message: string
        retryable: boolean
        recoveryAction?: string
      }
    }
  | {
      /** A message the user sent while the run worked, at the point the run took it in. */
      type: 'steer'
      steer: {
        id: string
        content: string
        images?: MessageImageAttachment[]
        attachments?: MessageContextAttachment[]
        timestamp: number
      }
    }
  | {
      type: 'verification'
      verification: WorkspaceVerificationSummary
      /** Work of a verification pass that ran after the answer and changed nothing. */
      steps?: ProjectedContentSegment[]
      /** The model's closing reply to that pass, shown as a note on the result. */
      content?: string
      /** The pass is still running. */
      pending?: boolean
    }

const VERIFICATION_PASS_REASON = 'workspace_verification_required'

export interface ProjectedAgentRunMessage {
  content: string
  thinking: string
  segments: ProjectedContentSegment[]
  /** Latest provider context sample plus generation speed blended across this run. */
  tokenUsage: {
    promptTokens: number
    cachedPromptTokens?: number
    completionTokens: number
    tokensPerSecond?: number
    timeToFirstTokenMs?: number
    providerTimings?: import('./providerRuntime').ProviderRequestTiming[]
    runStartedAt?: number
    runCompletedAt?: number
    /** Every completion token the run's model turns produced, summed across turns. */
    generatedTokens?: number
    /** The model turn being streamed now, before the server reports its usage. */
    streaming?: { startedAt: number; updatedAt: number; characters: number }
    /** A compaction is summarizing earlier messages; nothing streams until it ends. */
    compacting?: { startedAt: number }
    /** The window the provider said it has this run, when that's less than configured. */
    contextLength?: number
  }
  phase: AgentRunPhase | null
}

function toolCallId(event: AgentRunEvent): string {
  return String(event.payload.toolCallId || event.id)
}

function resultFrom(event: AgentRunEvent): ToolExecutionResult | undefined {
  const value = event.payload.result
  return value && typeof value === 'object' ? (value as ToolExecutionResult) : undefined
}

const HIDDEN_CONTROL_TOOLS = new Set(['enter_plan_mode', 'present_plan', 'complete_plan'])

/**
 * An artifact whose call is still streaming or being reviewed holds its place in the reply from
 * the start, so it takes shape there and the finished one replaces it in place.
 */
function liveArtifact(tool: ProjectedToolExecution): ProjectedContentSegment | null {
  if (tool.status !== 'pending' && tool.status !== 'running') return null
  if (tool.name === 'edit_artifact') {
    const title = typeof tool.input?.title === 'string' ? tool.input.title : ''
    return {
      type: 'artifact',
      artifact: {
        type: 'react',
        title,
        code: '',
        isStreaming: true,
        toolCallId: tool.id,
        editing: true
      }
    }
  }
  if (tool.name !== 'create_artifact') return null
  const input = tool.input ?? {}
  const data =
    tool.data && typeof tool.data === 'object' ? (tool.data as Record<string, unknown>) : {}
  return {
    type: 'artifact',
    artifact: {
      type: input.type === 'html' || input.type === 'svg' ? input.type : 'react',
      title: typeof input.title === 'string' ? input.title : '',
      code: tool.status === 'running' && typeof input.code === 'string' ? input.code : '',
      isStreaming: true,
      toolCallId: tool.id,
      ...(typeof data.childRunId === 'string' ? { childRunId: data.childRunId } : {})
    }
  }
}

const LIVE_OUTPUT_CHARS = 16_000

export function projectAgentRunEvents(events: readonly AgentRunEvent[]): ProjectedAgentRunMessage {
  // The durable run sequence is the chronology authority. Most callers already
  // provide ordered pages, but projection is also used by live repair paths that
  // can merge delayed IPC events. Never let arrival order move a marker or tool.
  const orderedEvents = [...events].sort(
    (left, right) =>
      left.sequence - right.sequence ||
      left.timestamp - right.timestamp ||
      left.id.localeCompare(right.id)
  )
  const tools = new Map<string, ProjectedToolExecution>()
  const outputTails = new Map<string, { chunks: string[]; length: number }>()
  const artifacts = new Map<string, ProjectedContentSegment>()
  const decisions = new Map<string, Extract<ProjectedContentSegment, { type: 'decision' }>>()
  const interactions = new Map<string, Extract<ProjectedContentSegment, { type: 'interaction' }>>()
  let promptTokens = 0
  let cachedPromptTokens: number | undefined
  let completionTokens = 0
  let measuredCompletionTokens = 0
  let measuredGenerationSeconds = 0
  let generatedTokens = 0
  let streaming: { startedAt: number; updatedAt: number; characters: number } | undefined
  let compactingSince: number | undefined
  let timeToFirstTokenMs: number | undefined
  const providerTimings: import('./providerRuntime').ProviderRequestTiming[] = []
  let phase: AgentRunPhase | null = null
  let committedContent = ''
  let committedThinking = ''
  let pendingContent = ''
  let pendingThinking = ''
  let latestVerification: WorkspaceVerificationSummary | null = null
  // A verification request holds back the answer it followed. A pass that ends
  // in a note restores that answer as the response.
  let lastProvisionalContent = ''
  let deferredAnswer: { contentBefore: string; content: string } | null = null
  let runStartedAt: number | undefined
  let runCompletedAt: number | undefined
  // Calls the turn being streamed announced; a turn that is asked again drops them.
  let streamedTurnTools: string[] = []
  let contextLength: number | undefined

  for (const event of orderedEvents) {
    if (event.type === 'run.started') runStartedAt ??= event.timestamp
    if (
      event.type === 'assistant.completed' ||
      event.type === 'compaction.completed' ||
      event.type === 'run.steered'
    ) {
      streamedTurnTools = []
    }
    if (event.type === 'run.retrying' && event.payload.discardsPartialTurn === true) {
      pendingContent = ''
      pendingThinking = ''
      streaming = undefined
      for (const id of streamedTurnTools) {
        if (tools.get(id)?.status === 'pending') tools.delete(id)
      }
      streamedTurnTools = []
    }
    // A compaction asks the model for a summary of the whole conversation, which on a local
    // model takes a minute or more with nothing streaming; the live line has to say so.
    if (event.type === 'compaction.started') compactingSince = event.timestamp
    if (event.type === 'compaction.completed' || event.type === 'run.completed') {
      compactingSince = undefined
    }
    if (event.type === 'run.phase' || event.type === 'run.completed') {
      if (typeof event.payload.phase === 'string') phase = event.payload.phase as AgentRunPhase
      if (event.type === 'run.completed') runCompletedAt = event.timestamp
    }
    if (event.type === 'assistant.delta') {
      const content = typeof event.payload.content === 'string' ? event.payload.content : ''
      const thinking = typeof event.payload.thinking === 'string' ? event.payload.thinking : ''
      pendingContent += content
      pendingThinking += thinking
      streaming ??= { startedAt: event.timestamp, updatedAt: event.timestamp, characters: 0 }
      streaming.updatedAt = event.timestamp
      streaming.characters += content.length + thinking.length
    }
    if (event.type === 'assistant.completed') {
      const content =
        typeof event.payload.content === 'string' ? event.payload.content : pendingContent
      if (event.payload.provisional === true) {
        lastProvisionalContent = content
      } else {
        committedContent =
          event.payload.verificationNote === true && deferredAnswer?.content.trim()
            ? deferredAnswer.contentBefore + deferredAnswer.content
            : committedContent + content
        committedThinking +=
          typeof event.payload.thinking === 'string' ? event.payload.thinking : pendingThinking
        if (!Array.isArray(event.payload.toolCalls) || !event.payload.toolCalls.length) {
          deferredAnswer = null
        }
      }
      pendingContent = ''
      pendingThinking = ''
    }
    if (event.type === 'run.retrying' && event.payload.reason === VERIFICATION_PASS_REASON) {
      deferredAnswer = { contentBefore: committedContent, content: lastProvisionalContent }
    }
    if (event.type === 'run.retrying' && event.payload.reason === 'context_length_corrected') {
      const corrected = Number(event.payload.contextLength)
      if (corrected > 0) contextLength = corrected
    }
    if (event.type === 'context.estimated') {
      // The prompt about to be sent already holds the previous turn's reply.
      promptTokens = Number(event.payload.promptTokens || 0)
      completionTokens = 0
    }
    if (event.type === 'usage.updated') {
      const turnCompletionTokens = Number(event.payload.completionTokens || 0)
      const turnTokensPerSecond = Number(event.payload.tokensPerSecond || 0)
      // Prompt sizes from sequential tool-loop turns overlap almost entirely.
      // Only the latest sample represents the live context window.
      promptTokens = Number(event.payload.promptTokens || 0)
      cachedPromptTokens = undefined
      if (typeof event.payload.cachedPromptTokens === 'number') {
        cachedPromptTokens = Math.max(0, event.payload.cachedPromptTokens)
      }
      if (
        timeToFirstTokenMs === undefined &&
        typeof event.payload.timeToFirstTokenMs === 'number'
      ) {
        timeToFirstTokenMs = Math.max(0, event.payload.timeToFirstTokenMs)
      }
      completionTokens = turnCompletionTokens
      generatedTokens += turnCompletionTokens
      streaming = undefined
      if (
        typeof event.payload.providerDurationMs === 'number' &&
        Number.isFinite(event.payload.providerDurationMs)
      ) {
        providerTimings.push({
          durationMs: Math.max(0, event.payload.providerDurationMs),
          promptTokens,
          ...(cachedPromptTokens === undefined ? {} : { cachedPromptTokens }),
          ...(typeof event.payload.timeToFirstTokenMs === 'number' &&
          Number.isFinite(event.payload.timeToFirstTokenMs)
            ? { timeToFirstTokenMs: Math.max(0, event.payload.timeToFirstTokenMs) }
            : {})
        })
      }
      if (turnCompletionTokens > 0 && turnTokensPerSecond > 0) {
        measuredCompletionTokens += turnCompletionTokens
        measuredGenerationSeconds += turnCompletionTokens / turnTokensPerSecond
      }
    }
    if (event.type === 'verification.updated') {
      const summary = event.payload.summary
      if (summary && typeof summary === 'object') {
        latestVerification = summary as unknown as WorkspaceVerificationSummary
      }
    }
    if (event.type === 'tool.pending') {
      const id = toolCallId(event)
      if (!streamedTurnTools.includes(id)) streamedTurnTools.push(id)
      const known = tools.get(id)
      // A streamed call is announced before its arguments are complete and again once they
      // name their target; the later announcement is the one to show.
      if (known?.status === 'pending') {
        known.input =
          (event.payload.arguments as Record<string, unknown> | undefined) ?? known.input
        known.presentation =
          (event.payload.presentation as ToolPresentationIntent | undefined) ?? known.presentation
      }
      if (!known) {
        tools.set(id, {
          id,
          callId: id,
          title: String(event.payload.name || 'Tool'),
          command: String(event.payload.name || ''),
          name: String(event.payload.name || ''),
          input: event.payload.arguments as Record<string, unknown> | undefined,
          presentation: event.payload.presentation as ToolPresentationIntent | undefined,
          status: 'pending',
          approvalStatus: 'auto'
        })
      }
    }
    if (event.type === 'tool.running') {
      const tool = tools.get(toolCallId(event))
      if (tool) {
        tool.status = 'running'
        tool.title = String(event.payload.title || tool.title)
        tool.input = (event.payload.arguments as Record<string, unknown> | undefined) ?? tool.input
        tool.presentation =
          (event.payload.presentation as ToolPresentationIntent | undefined) ?? tool.presentation
        tool.startedAt ??= event.timestamp
      }
    }
    // A sub-agent waiting for a free slot shows as queued until it starts.
    if (event.type === 'subagent.queued') {
      const tool = tools.get(String(event.payload.toolCallId || ''))
      if (tool) {
        const data = tool.data && typeof tool.data === 'object' ? tool.data : {}
        tool.data = { ...data, queued: true }
      }
    }
    // A running sub-agent is followed live by its run id; the result carries it again.
    if (event.type === 'subagent.started') {
      const tool = tools.get(String(event.payload.toolCallId || ''))
      const childRunId = event.payload.childRunId
      if (tool && typeof childRunId === 'string') {
        const data = tool.data && typeof tool.data === 'object' ? { ...tool.data } : {}
        delete (data as Record<string, unknown>).queued
        tool.data = { ...data, childRunId }
      }
    }
    if (event.type === 'tool.output.delta') {
      const id = toolCallId(event)
      const tool = tools.get(id)
      if (tool) {
        const chunk = typeof event.payload.chunk === 'string' ? event.payload.chunk : ''
        // Keep the live renderer bounded; complete output remains available by handle. The tail
        // keeps whole chunks and is joined once: a command that redraws a progress bar sends
        // thousands of chunks, and copying the tail for each one froze the window.
        let tail = outputTails.get(id)
        if (!tail) {
          tail = { chunks: tool.output ? [tool.output] : [], length: tool.output?.length ?? 0 }
          outputTails.set(id, tail)
        }
        tail.chunks.push(chunk)
        tail.length += chunk.length
        while (tail.chunks.length > 1 && tail.length - tail.chunks[0].length >= LIVE_OUTPUT_CHARS) {
          tail.length -= tail.chunks.shift()!.length
        }
      }
    }
    if (event.type === 'permission.requested') {
      const request = event.payload.request as Record<string, unknown> | undefined
      const tool = tools.get(String(request?.toolCallId || ''))
      if (tool) {
        tool.accessLevel = 'confirm'
        tool.approvalStatus = 'pending'
      }
      const interactionId = String(event.payload.interactionId || '')
      if (interactionId) {
        interactions.set(interactionId, {
          type: 'interaction',
          interaction: {
            id: interactionId,
            kind: 'permission',
            status: 'pending',
            request: request ?? {}
          }
        })
      }
    }
    if (event.type === 'permission.resolved') {
      const response = event.payload.response as Record<string, unknown> | undefined
      const interaction = interactions.get(String(event.payload.interactionId || ''))
      // A policy decision names its call; a user's answer names only the card that asked.
      const tool = tools.get(
        String(event.payload.toolCallId || interaction?.interaction.request.toolCallId || '')
      )
      if (tool) {
        // Judged as the kernel judges it: a cancelled card or any answer but allow is a denial.
        const approved = response
          ? event.payload.status === 'resolved' &&
            ['allow_once', 'allow_chat'].includes(agentPermissionDecision(response))
          : event.payload.approved !== false
        tool.approvalStatus = approved ? 'approved' : 'denied'
      }
      if (interaction) {
        interaction.interaction.status =
          event.payload.status === 'cancelled' ? 'cancelled' : 'resolved'
        interaction.interaction.response = response
      }
    }
    if (event.type === 'tool.completed') {
      const id = toolCallId(event)
      const tool = tools.get(id)
      const result = resultFrom(event)
      if (tool && result) {
        const data = result.data as Record<string, unknown> | undefined
        tool.status =
          result.status === 'success'
            ? 'success'
            : result.status === 'denied'
              ? 'denied'
              : data?.outcome === 'partial'
                ? 'partial'
                : 'error'
        tool.title = result.title || tool.title
        outputTails.delete(id)
        tool.output = result.modelContent
        tool.error = result.error?.message
        tool.data = result.data
        tool.outputReference = result.output
        tool.diagnostics = result.diagnostics
        tool.changes = result.changes
        tool.startedAt = result.timing.startedAt
        tool.completedAt = result.timing.completedAt
        tool.presentation =
          (event.payload.presentation as ToolPresentationIntent | undefined) ?? tool.presentation
        const artifact = data?.artifact as Record<string, unknown> | undefined
        if (
          artifact &&
          (artifact.type === 'react' || artifact.type === 'html' || artifact.type === 'svg') &&
          typeof artifact.title === 'string' &&
          typeof artifact.code === 'string'
        ) {
          artifacts.set(id, {
            type: 'artifact',
            artifact: {
              type: artifact.type,
              title: artifact.title,
              code: artifact.code,
              isStreaming: false,
              toolCallId: id
            }
          })
        }
      }
    }
    if (event.type === 'question.requested' && event.payload.kind === 'tool_limit') {
      const request = event.payload.request as Record<string, unknown>
      const interactionId = String(event.payload.interactionId)
      decisions.set(interactionId, {
        type: 'decision',
        decision: {
          id: interactionId,
          prompt: 'The agent reached the configured tool-round limit. Continue this run?',
          status: 'pending',
          currentLimit: Number(request.roundsUsed || 0),
          roundsUsed: Number(request.roundsUsed || 0),
          requestedAdditionalRounds: Number(request.requestedAdditionalRounds || 25)
        }
      })
    }
    if (event.type === 'question.requested' && event.payload.kind !== 'tool_limit') {
      const interactionId = String(event.payload.interactionId || '')
      if (interactionId) {
        interactions.set(interactionId, {
          type: 'interaction',
          interaction: {
            id: interactionId,
            kind: event.payload.kind === 'plan_approval' ? 'plan_approval' : 'question',
            status: 'pending',
            request: (event.payload.request as Record<string, unknown>) ?? {}
          }
        })
      }
    }
    if (event.type === 'question.resolved' && event.payload.kind === 'tool_limit') {
      const decision = decisions.get(String(event.payload.interactionId))
      const response = event.payload.response as Record<string, unknown> | undefined
      if (decision) decision.decision.status = response?.approved === true ? 'approved' : 'denied'
    }
    if (event.type === 'question.resolved' && event.payload.kind !== 'tool_limit') {
      const interaction = interactions.get(String(event.payload.interactionId || ''))
      if (interaction) {
        interaction.interaction.status =
          event.payload.status === 'cancelled' ? 'cancelled' : 'resolved'
        interaction.interaction.response = event.payload.response as Record<string, unknown>
      }
    }
  }
  for (const [id, tail] of outputTails) {
    const tool = tools.get(id)
    if (tool) tool.output = tail.chunks.join('').slice(-LIVE_OUTPUT_CHARS)
  }

  if (phase && ['failed', 'cancelled', 'interrupted'].includes(phase)) {
    for (const tool of tools.values()) {
      if (tool.status === 'pending' || tool.status === 'running') {
        tool.status = 'error'
        tool.error = phase === 'interrupted' ? 'Run interrupted' : `Run ${phase}`
      }
    }
  }

  const fullContent = committedContent + pendingContent
  const fullThinking = committedThinking + pendingThinking
  const mainSegments: ProjectedContentSegment[] = []
  // While a verification pass that followed the answer runs, its work collects
  // apart from the message. If it ends in a note, having changed nothing, it
  // folds into the verification result below the answer, which stays the last
  // thing to read. Otherwise it returns to the timeline where it happened.
  let segments = mainSegments
  let verificationPass: {
    marker: ProjectedContentSegment
    steps: ProjectedContentSegment[]
    followsAnswer: boolean
    /** Where the reply the pass followed sits in the timeline, and how many segments it is. */
    draft: { start: number; count: number }
  } | null = null
  let foldedVerification: { steps: ProjectedContentSegment[]; note: string } | null = null
  // Where the verification result goes: before the answer its pass ended with, so that answer is
  // what the reply ends on. Unset, the result goes last.
  let verificationAt: number | null = null
  let streamedTurnContent = ''
  let streamedTurnThinking = ''
  let turnSegmentStart = 0
  let lastProvisional: { content: string; streamed: boolean } | null = null
  const closeVerificationPass = (
    fold?: { note: string } | { answer: ProjectedContentSegment[] }
  ): void => {
    if (!verificationPass) return
    if (fold && 'answer' in fold) {
      // The draft stays in sight while the pass works; once the answer is in, it folds into the
      // pass's result above that answer.
      const { start, count } = verificationPass.draft
      const draft = mainSegments.splice(start, count)
      foldedVerification = { steps: [...draft, ...verificationPass.steps], note: '' }
      verificationAt = mainSegments.length
      mainSegments.push(...fold.answer)
    } else if (fold) foldedVerification = { steps: verificationPass.steps, note: fold.note }
    else mainSegments.push(verificationPass.marker, ...verificationPass.steps)
    verificationPass = null
    segments = mainSegments
    turnSegmentStart = segments.length
  }
  // A pending question must stay in sight, not inside a collapsed result.
  const pushInteraction = (segment: ProjectedContentSegment, pending: boolean): void => {
    ;(pending ? mainSegments : segments).push(segment)
  }
  const emittedTools = new Set<string>()
  const pendingTurnTools: string[] = []
  const appendTextualSegment = (type: 'text' | 'thinking', content: string): void => {
    if (!content) return
    const previous = segments.at(-1)
    if (previous?.type === type) previous.content += content
    else segments.push({ type, content })
  }
  const emitTool = (id: string): void => {
    const tool = tools.get(id)
    if (!tool || emittedTools.has(id)) return
    emittedTools.add(id)
    if (HIDDEN_CONTROL_TOOLS.has(tool.name)) return
    segments.push({ type: 'tool', tool })
    const artifact = artifacts.get(id) ?? liveArtifact(tool)
    if (artifact) segments.push(artifact)
  }
  for (const event of orderedEvents) {
    if (event.type === 'assistant.delta') {
      const thinking = typeof event.payload.thinking === 'string' ? event.payload.thinking : ''
      const content = typeof event.payload.content === 'string' ? event.payload.content : ''
      streamedTurnThinking += thinking
      streamedTurnContent += content
      appendTextualSegment('thinking', thinking)
      appendTextualSegment('text', content)
    }
    if (event.type === 'tool.pending') {
      const id = toolCallId(event)
      if (!pendingTurnTools.includes(id)) pendingTurnTools.push(id)
    }
    if (event.type === 'tool.completed' && event.payload.calledBySideKick === true) {
      // An attached file SideKick read before the model's turn comes ahead of what the model
      // writes. Left for the turn's end, it would follow the answer, which then reads as work.
      emitTool(toolCallId(event))
    }
    if (event.type === 'assistant.completed') {
      const content = typeof event.payload.content === 'string' ? event.payload.content : ''
      if (event.payload.provisional === true) {
        lastProvisional = { content, streamed: Boolean(streamedTurnContent) }
        continue
      }
      const thinking = typeof event.payload.thinking === 'string' ? event.payload.thinking : ''
      const turnStart = turnSegmentStart
      // Some providers only reveal final thinking at turn completion. Its semantic
      // position is the start of that turn, before streamed answer text and tools.
      if (thinking && !streamedTurnThinking) {
        segments.splice(turnSegmentStart, 0, { type: 'thinking', content: thinking })
      }
      if (content && !streamedTurnContent) appendTextualSegment('text', content)
      // A provider can begin streaming a tool call before its last prose token.
      // Keep the entire assistant turn together, then show the tools it requested.
      for (const id of pendingTurnTools) emitTool(id)
      pendingTurnTools.length = 0
      const calls = Array.isArray(event.payload.toolCalls)
        ? (event.payload.toolCalls as Array<Record<string, unknown>>)
        : []
      for (const call of calls) emitTool(String(call.id || ''))
      streamedTurnContent = ''
      streamedTurnThinking = ''
      turnSegmentStart = segments.length
      if (verificationPass && !calls.length) {
        // Runs recorded before the kernel checked for an empty answer mark the real answer a note.
        if (event.payload.verificationNote === true && verificationPass.followsAnswer) {
          const steps = verificationPass.steps
          let streamedNote = ''
          for (let index = steps.length - 1; index >= turnStart; index--) {
            const step = steps[index]
            if (step?.type !== 'text') continue
            streamedNote = step.content + streamedNote
            steps.splice(index, 1)
          }
          closeVerificationPass({ note: (content || streamedNote).trim() })
        } else {
          // The pass ends with the whole answer; the draft it followed and its checks fold above.
          const steps = verificationPass.steps
          const answer: ProjectedContentSegment[] = []
          for (let index = steps.length - 1; index >= turnStart; index--) {
            if (steps[index]?.type !== 'text') continue
            answer.unshift(...steps.splice(index, 1))
          }
          closeVerificationPass({ answer })
        }
      }
    }
    if (event.type === 'compaction.completed') {
      // Compaction is a hard turn boundary. Flush calls announced before it even
      // when a provider omitted assistant.completed, otherwise the final fallback
      // emission would incorrectly place those historical tools after the marker.
      for (const id of pendingTurnTools) emitTool(id)
      pendingTurnTools.length = 0
      streamedTurnContent = ''
      streamedTurnThinking = ''
      turnSegmentStart = segments.length
      const summary = typeof event.payload.summary === 'string' ? event.payload.summary.trim() : ''
      segments.push({
        type: 'summary',
        ...(summary ? { content: formatCompactionContext(summary) } : {}),
        summary: {
          originalTokens: Number(event.payload.originalTokens || 0),
          newTokens: Number(event.payload.summaryTokens || 0),
          messagesCompacted: Number(event.payload.messagesCompacted || 0),
          ...(event.payload.strategy === 'cut_tool_results'
            ? { resultsCut: Number(event.payload.resultsCut || 0) }
            : {}),
          ...(Number(event.payload.contextLength) > 0
            ? { contextLength: Number(event.payload.contextLength) }
            : {}),
          ...(typeof event.payload.contextReliable === 'boolean'
            ? { contextReliable: event.payload.contextReliable }
            : {})
        }
      })
      turnSegmentStart = segments.length
    }
    if (event.type === 'run.steered' && event.payload.kind === 'continuation') {
      // The app's instruction to continue is for the model; people see a marker.
      segments.push({
        type: 'run_status',
        status: { kind: 'retrying', reason: 'run_continued', timestamp: event.timestamp }
      })
    } else if (event.type === 'run.steered' && event.payload.kind === 'session_message') {
      // A message from another chat is a turn boundary for the model, but the chat shows it from
      // the session messages (as received rows), not as something the user typed.
      for (const id of pendingTurnTools) emitTool(id)
      pendingTurnTools.length = 0
      closeVerificationPass()
      streamedTurnContent = ''
      streamedTurnThinking = ''
      turnSegmentStart = segments.length
    } else if (event.type === 'run.steered') {
      // Like compaction, the user's message is a hard turn boundary. It belongs
      // to the conversation, so it never folds into a verification pass.
      for (const id of pendingTurnTools) emitTool(id)
      pendingTurnTools.length = 0
      closeVerificationPass()
      streamedTurnContent = ''
      streamedTurnThinking = ''
      const images = event.payload.images
      const attachments = event.payload.attachments
      segments.push({
        type: 'steer',
        steer: {
          id: String(event.payload.messageId || event.id),
          content: typeof event.payload.content === 'string' ? event.payload.content : '',
          ...(Array.isArray(images) && images.length
            ? { images: images as MessageImageAttachment[] }
            : {}),
          ...(Array.isArray(attachments) && attachments.length
            ? { attachments: attachments as MessageContextAttachment[] }
            : {}),
          timestamp: event.timestamp
        }
      })
      turnSegmentStart = segments.length
    }
    if (event.type === 'run.retrying' && event.payload.discardsPartialTurn === true) {
      // The turn whose stream broke off is asked again from its start; what it streamed is not
      // part of the reply.
      for (let index = segments.length - 1; index >= turnSegmentStart; index--) {
        const type = segments[index]?.type
        if (type === 'text' || type === 'thinking') segments.splice(index, 1)
      }
      pendingTurnTools.length = 0
      streamedTurnContent = ''
      streamedTurnThinking = ''
    }
    if (event.type === 'run.retrying') {
      const reason = String(event.payload.reason || 'provider_retry')
      const detail =
        typeof event.payload.error === 'string'
          ? event.payload.error
          : typeof event.payload.message === 'string'
            ? event.payload.message
            : undefined
      const marker: ProjectedContentSegment = {
        type: 'run_status',
        status: { kind: 'retrying', reason, detail, timestamp: event.timestamp }
      }
      if (reason === VERIFICATION_PASS_REASON && !verificationPass) {
        // The reply the pass followed is a draft of the answer, shown while the pass works. A
        // provider that did not stream it has not shown it yet.
        if (lastProvisional?.content && !lastProvisional.streamed) {
          appendTextualSegment('text', lastProvisional.content)
        }
        verificationPass = {
          marker,
          steps: [],
          followsAnswer: Boolean(lastProvisional?.content.trim()),
          draft: { start: turnSegmentStart, count: segments.length - turnSegmentStart }
        }
        segments = verificationPass.steps
        streamedTurnContent = ''
        streamedTurnThinking = ''
        turnSegmentStart = 0
      } else if (!reason.startsWith('tool_guard_') && reason !== 'announced_next_step') {
        // Tool-guard hints and telling the model to take a step it announced are model-facing
        // recovery policy, not useful user-facing timeline events. Keep durable events for
        // diagnosis while avoiding noisy banners in both live and historical message projections.
        segments.push(marker)
        if (event.payload.discardsPartialTurn === true) turnSegmentStart = segments.length
      }
    }
    // A run that ends inside the pass never reached a note; show its work as it happened.
    if (event.type === 'run.completed') closeVerificationPass()
    if (event.type === 'run.completed' && event.payload.phase === 'interrupted') {
      segments.push({
        type: 'run_error',
        runError: {
          code: 'interrupted',
          message: 'SideKick closed before this reply finished.',
          retryable: true,
          recoveryAction: 'refresh_state'
        }
      })
    }
    // A stopped reply says so: its tools end as errors and its last text may sit among them.
    if (event.type === 'run.completed' && event.payload.phase === 'cancelled') {
      segments.push({
        type: 'run_error',
        runError: { code: 'cancelled', message: 'Stopped.', retryable: false }
      })
    }
    if (event.type === 'run.completed' && event.payload.phase === 'failed') {
      const rawError = event.payload.error
      const error =
        rawError && typeof rawError === 'object' ? (rawError as Record<string, unknown>) : null
      segments.push({
        type: 'run_error',
        runError: {
          ...(typeof error?.code === 'string' ? { code: error.code } : {}),
          message:
            typeof error?.message === 'string'
              ? error.message
              : typeof rawError === 'string'
                ? rawError
                : 'The agent run failed.',
          retryable: error?.retryable !== false,
          ...(typeof error?.recoveryAction === 'string'
            ? { recoveryAction: error.recoveryAction }
            : {})
        }
      })
    }
    if (event.type === 'question.requested' && event.payload.kind === 'tool_limit') {
      const decision = decisions.get(String(event.payload.interactionId))
      if (decision) pushInteraction(decision, decision.decision.status === 'pending')
    }
    if (
      event.type === 'permission.requested' ||
      (event.type === 'question.requested' && event.payload.kind !== 'tool_limit')
    ) {
      const interaction = interactions.get(String(event.payload.interactionId || ''))
      if (interaction) pushInteraction(interaction, interaction.interaction.status === 'pending')
    }
  }
  for (const id of pendingTurnTools) emitTool(id)
  for (const id of tools.keys()) emitTool(id)
  // Both are set inside closures, which control-flow narrowing does not follow.
  const openPass = verificationPass as { steps: ProjectedContentSegment[] } | null
  const folded = foldedVerification as { steps: ProjectedContentSegment[]; note: string } | null
  const passSteps = openPass?.steps ?? folded?.steps ?? []
  const note = folded?.note ?? ''
  const result: ProjectedContentSegment[] =
    latestVerification && latestVerification.status !== 'not_applicable'
      ? [
          {
            type: 'verification',
            verification: latestVerification,
            ...(passSteps.length ? { steps: passSteps } : {}),
            ...(note ? { content: note } : {}),
            ...(openPass ? { pending: true } : {})
          }
        ]
      : [...passSteps, ...(note ? [{ type: 'text' as const, content: note }] : [])]
  const resultAt = (verificationAt as number | null) ?? mainSegments.length
  mainSegments.splice(resultAt, 0, ...result)

  return {
    content: fullContent,
    thinking: fullThinking,
    segments: mainSegments,
    tokenUsage: {
      promptTokens,
      ...(cachedPromptTokens === undefined ? {} : { cachedPromptTokens }),
      completionTokens,
      ...(measuredGenerationSeconds > 0
        ? { tokensPerSecond: measuredCompletionTokens / measuredGenerationSeconds }
        : {}),
      ...(timeToFirstTokenMs === undefined ? {} : { timeToFirstTokenMs }),
      ...(runStartedAt === undefined ? {} : { runStartedAt }),
      ...(runCompletedAt === undefined ? {} : { runCompletedAt }),
      ...(providerTimings.length ? { providerTimings } : {}),
      ...(generatedTokens > 0 ? { generatedTokens } : {}),
      ...(streaming && runCompletedAt === undefined ? { streaming: { ...streaming } } : {}),
      ...(contextLength === undefined ? {} : { contextLength }),
      ...(compactingSince === undefined ? {} : { compacting: { startedAt: compactingSince } })
    },
    phase
  }
}
