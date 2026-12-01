import { sandboxFolderMounts } from './dockerShellIsolation'
import {
  reasoningOptions,
  resolveReasoningLevel,
  type ReasoningLevel
} from '../../shared/reasoning'
import type Database from 'better-sqlite3'
import { agentRunProfile, getAgentToolDefinitions } from '../../shared/agentToolCatalog'
import { normalizeToolCallLimit } from '../../shared/agentLimits'
import { imageContentType } from '../../shared/imageContent'
import type { StartConversationAgentRunInput } from '../../shared/agentRunApi'
import { effectivePermissionMode } from '../../shared/permissions'
import { estimateProviderRequestTokens, resolveMaxOutputTokens } from '../../shared/contextBudget'
import {
  capabilitiesFromTools,
  createPromptModelProfile,
  createResearchProfilePrompt,
  PromptComposer,
  RESEARCH_PROFILE_PROMPT_VERSION,
  type PromptLocation
} from '../../shared/prompts'
import { providerKindForTransport } from '../../shared/providerRegistry'
import type {
  ProviderChatMessage,
  ProviderTarget,
  ProviderThinkingBlock,
  ProviderToolCall
} from '../../shared/providerRuntime'
import { formatCompactionContext } from '../../shared/compactionPrompt'
import type { PinnedModel } from '../../shared/models'
import type { ProviderSettings } from '../../shared/settings'
import { refreshProviderTargetMetadata } from '../../shared/providerInstances'
import { resolveProviderContext } from '../providers/providerRuntime'
import { editingDialectForTarget, isWorkspaceMutationTool } from '../../shared/workspaceMutations'
import { beginWorkspaceInstructionScope, clearWorkspaceInstructionScope } from './workspaceRules'
import { ProjectStore } from './projectStore'
import { SkillLibrary } from './skillLibrary'
import { workspaceFolderRoots } from '../utils/workspacePaths'
import { ConversationCompactionStore } from './conversationCompactionStore'
import { AgentContextManager, type AgentCompactionRecord } from './agentContextManager'
import type {
  AgentSessionToolHandler,
  AgentToolRuntime,
  AgentToolRuntimeSession
} from './agentToolRuntime'
import type { StartAgentKernelRunInput } from './agentRunKernel'
import {
  ConversationGoalStore,
  GOAL_IDLE_REPLY_PAUSE_REASON,
  createIdleReplyGuard,
  executeGoalUpdate
} from './conversationGoalStore'
import type { ConversationGoal } from '../../shared/conversationGoals'
import { loadContextUsageByOutputMessage } from './agentRunContextUsage'
import { AgentPlanService } from './agentPlanService'
import { ensureChatFolder } from './chatFolders'
import type { AgentKernelRuntimeTransition } from './agentRunKernel'
import { parseMessageImages } from '../../shared/messageImages'
import { providerImageProfile } from '../../shared/imagePreparation'
import {
  formatMessageContextAttachments,
  formatPastedTextAttachments,
  formatReviewCommentAttachments,
  formatBrowserAnnotationAttachments,
  browserAnnotationImages,
  isProjectContextAttachment,
  parseMessageContextAttachments
} from '../../shared/messageContextAttachments'
import {
  normalizeToolResultMedia,
  type AgentCapability,
  type ToolResultMediaAttachment
} from '../../shared/agentRuntime'

export interface MessageRow {
  id: string
  role: 'user' | 'agent' | 'system'
  content: string
  thinking: string | null
  segments: string | null
  images: string | null
  attachments?: string | null
  token_usage: string | null
  timestamp: number
}

export interface PreparedConversationAgentRun {
  kernelInput: StartAgentKernelRunInput
  toolSession: AgentToolRuntimeSession
  workspaceRoot: string | null
  latestUserMessage: MessageRow | null
  onWorkspaceWillMutate: (folderRoots?: readonly string[]) => Promise<void>
  goalId?: string
  /** The least reasoning the run's model offers, for work that needs little, such as an artifact's review. */
  lightestReasoningLevel?: ReasoningLevel
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function providerMessage(row: MessageRow): ProviderChatMessage {
  const attached = parseMessageImages(row.images).map((image) => image.dataUrl)
  const attachments = parseMessageContextAttachments(row.attachments)
  // Pictures of marked browser areas follow the user's own images, numbered in that order.
  const images = [...attached, ...browserAnnotationImages(attachments)]
  const content = [
    formatPastedTextAttachments(attachments),
    row.content.trim(),
    formatReviewCommentAttachments(attachments),
    formatBrowserAnnotationAttachments(attachments, attached.length + 1),
    formatMessageContextAttachments(attachments)
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    role: row.role === 'agent' ? 'assistant' : row.role,
    // Renderer segments are a projection for people, never provider input. Re-serializing
    // them caused user-visible strings such as "Recorded activity" to become model speech.
    content,
    ...(images.length ? { images } : {})
  }
}

/**
 * History for a model that cannot see images, such as a chat switched to a text-only model after a
 * screenshot was sent. Providers answer an image they cannot take with an error on every turn, or
 * ignore it without saying so, so each picture becomes a note.
 */
export function withoutHistoryImages(messages: ProviderChatMessage[]): ProviderChatMessage[] {
  return messages.map((message) => {
    const count = (message.images?.length ?? 0) + (message.media?.length ?? 0)
    if (!count) return message
    const { images: _images, media: _media, ...rest } = message
    const note = `[${count === 1 ? 'image' : `${count} images`} omitted: this model cannot see images]`
    return { ...rest, content: `${message.content || ''}${message.content ? '\n' : ''}${note}` }
  })
}

/**
 * The model-facing form of a message the user steered into a running run, rebuilt
 * from its `run.steered` payload so later runs see it where it was sent.
 */
export function steeredProviderMessage(payload: Record<string, unknown>): ProviderChatMessage {
  return providerMessage({
    id: String(payload.messageId || ''),
    role: 'user',
    content: typeof payload.content === 'string' ? payload.content : '',
    thinking: null,
    segments: null,
    images: Array.isArray(payload.images) ? JSON.stringify(payload.images) : null,
    attachments: Array.isArray(payload.attachments) ? JSON.stringify(payload.attachments) : null,
    token_usage: null,
    timestamp: 0
  })
}

/**
 * Opens a run that continues an interrupted one. Recorded in the new run's
 * journal like a steered message, so later runs replay it in the same place.
 */
export const RUN_CONTINUATION_PROMPT = `<sidekick_run_continuation trust="app-policy">
Your previous reply stopped before it finished (SideKick closed, or the connection to the model failed), and the user asked you to continue it. Pick up the interrupted work from where the transcript above ends. A tool result marked as interrupted or OUTCOME UNKNOWN may or may not have taken effect: inspect the actual files, processes, browser or service first, and repeat that operation only if it did not happen. Never repeat a side effect blindly, and do not redo work whose result is recorded. Finish the original request, then reply as you would have.
</sidekick_run_continuation>`

interface ProviderHistoryEventRow {
  run_id: string
  provider: string
  model: string
  type: string
  payload_json: string
}

/**
 * An image saved before view_image checked its bytes may not decode. Sent again, it fails every
 * later request in the conversation, so the replay leaves it out and keeps the tool's text.
 */
function decodableMedia(attachment: ToolResultMediaAttachment): boolean {
  if (attachment.type !== 'image' || attachment.source.type !== 'data_url') return true
  const base64 = attachment.source.dataUrl.slice(attachment.source.dataUrl.indexOf(',') + 1)
  return imageContentType(Buffer.from(base64, 'base64')) !== undefined
}

function durableToolMedia(value: unknown): ToolResultMediaAttachment[] {
  if (!Array.isArray(value)) return []
  try {
    return (normalizeToolResultMedia(value as ToolResultMediaAttachment[]) || []).filter(
      decodableMedia
    )
  } catch {
    // A malformed historic attachment must not poison the entire conversation transcript.
    return []
  }
}

function sanitizeHistoricalToolModelContent(content: string): string {
  if (!content.includes('"imageBase64"')) return content
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return content
  }

  let removedImages = 0
  const stripInlineImages = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stripInlineImages)
    if (!value || typeof value !== 'object') return value
    const sanitized: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'imageBase64') {
        removedImages += 1
        continue
      }
      sanitized[key] = stripInlineImages(entry)
    }
    return sanitized
  }

  const sanitized = stripInlineImages(parsed)
  if (!removedImages) return content
  if (sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
    ;(sanitized as Record<string, unknown>).historicalVisualPayloadsOmitted = removedImages
  }
  return JSON.stringify(sanitized)
}

const LEGACY_VERBOSE_BROWSER_ACTIONS = new Set([
  'browser_click',
  'browser_fill_form',
  'browser_hover',
  'browser_navigate',
  'browser_press',
  'browser_resize',
  'browser_scroll',
  'browser_select',
  'browser_tabs',
  'browser_type',
  'browser_wait'
])
const LEGACY_BROWSER_RECEIPT_THRESHOLD = 4_000

function compactLegacyBrowserReceipt(
  name: string,
  content: string
): { content: string; compacted: boolean } {
  if (
    !LEGACY_VERBOSE_BROWSER_ACTIONS.has(name) ||
    content.length <= LEGACY_BROWSER_RECEIPT_THRESHOLD
  ) {
    return { content, compacted: false }
  }
  try {
    const value = JSON.parse(content) as Record<string, unknown>
    const observation =
      value.observation && typeof value.observation === 'object'
        ? (value.observation as Record<string, unknown>)
        : undefined
    const tab =
      observation?.tab && typeof observation.tab === 'object'
        ? (observation.tab as Record<string, unknown>)
        : undefined
    const screenshot =
      observation?.screenshot && typeof observation.screenshot === 'object'
        ? (observation.screenshot as Record<string, unknown>)
        : undefined
    return {
      compacted: true,
      content: JSON.stringify({
        historicalBrowserReceipt: true,
        action: typeof value.action === 'string' ? value.action : name,
        ...(typeof value.targetMode === 'string' ? { targetMode: value.targetMode } : {}),
        ...(typeof value.durationMs === 'number' ? { durationMs: value.durationMs } : {}),
        page: {
          ...(typeof tab?.title === 'string' ? { title: tab.title } : {}),
          ...(typeof tab?.url === 'string' ? { url: tab.url } : {}),
          ...(observation?.viewport && typeof observation.viewport === 'object'
            ? { viewport: observation.viewport }
            : {})
        },
        visual: {
          ...(typeof observation?.screenshotChanged === 'boolean'
            ? { changed: observation.screenshotChanged }
            : {}),
          ...(typeof screenshot?.sha256 === 'string' ? { sha256: screenshot.sha256 } : {})
        },
        ...(value.quiescence && typeof value.quiescence === 'object'
          ? { quiescence: value.quiescence }
          : {}),
        note: 'SideKick compacted this legacy full-page action receipt. Inspect the current page only if it is still relevant.'
      })
    }
  } catch {
    return { content, compacted: false }
  }
}

/**
 * Rebuild provider history from the append-only run ledger. UI segments are intentionally
 * excluded: they are a human projection and are neither protocol messages nor model input.
 */
export function durableProviderHistory(
  db: Database.Database,
  conversationId: string,
  rows: readonly MessageRow[],
  currentTarget: Pick<ProviderTarget, 'providerKind' | 'model'>
): ProviderChatMessage[] {
  return durableProviderHistoryByRow(db, conversationId, rows, currentTarget).flatMap(
    (entry) => entry.messages
  )
}

export interface ProviderHistoryRow {
  row: MessageRow
  messages: ProviderChatMessage[]
}

/** The provider history each message row contributes, in order. */
export function durableProviderHistoryByRow(
  db: Database.Database,
  conversationId: string,
  rows: readonly MessageRow[],
  currentTarget: Pick<ProviderTarget, 'providerKind' | 'model'>
): ProviderHistoryRow[] {
  const replies = ledgerReplies(
    db,
    conversationId,
    new Set(rows.filter((row) => row.role === 'agent').map((row) => row.id)),
    currentTarget
  )
  return rows.map((row) => {
    if (row.role !== 'agent') return { row, messages: [providerMessage(row)] }
    const durable = replies.get(row.id)
    return { row, messages: durable?.length ? durable : [providerMessage(row)] }
  })
}

/** What one reply has given the model so far, as the ledger records it. */
export function durableReplyHistory(
  db: Database.Database,
  conversationId: string,
  replyId: string,
  currentTarget: Pick<ProviderTarget, 'providerKind' | 'model'>
): ProviderChatMessage[] {
  return ledgerReplies(db, conversationId, new Set([replyId]), currentTarget).get(replyId) ?? []
}

/** Each run's provider messages, by the reply it writes, for the replies in `kept`. */
function ledgerReplies(
  db: Database.Database,
  conversationId: string,
  kept: ReadonlySet<string>,
  currentTarget: Pick<ProviderTarget, 'providerKind' | 'model'>
): Map<string, ProviderChatMessage[]> {
  // Only the events read below. A long conversation's ledger is mostly streamed deltas and
  // per-run context snapshots; reading and parsing them all blocked the main process, and with
  // it the whole window, for most of a second each time a message was sent.
  const eventRows = db
    .prepare(
      `SELECT e.run_id, r.provider, r.model, e.type, e.payload_json
       FROM agent_runs r
       JOIN agent_run_events e ON e.run_id = r.id
       WHERE r.thread_id = ?
         AND e.type IN ('run.started', 'run.steered', 'assistant.completed', 'tool.completed')
       ORDER BY r.started_at ASC, e.sequence ASC`
    )
    .all(conversationId) as ProviderHistoryEventRow[]
  const outputByRun = new Map<string, string>()
  const messagesByOutput = new Map<string, ProviderChatMessage[]>()
  const artifactCalls: Array<{ call: ProviderToolCall; outputMessageId: string }> = []
  const artifactResults = new Map<string, { title: string; code: string }>()
  const artifactResultMessages = new Map<string, ProviderChatMessage>()

  for (const event of eventRows) {
    const payload = parseJson<Record<string, unknown>>(event.payload_json, {})
    if (event.type === 'run.started') {
      const outputMessageId = String(payload.outputMessageId || '')
      if (outputMessageId) {
        outputByRun.set(event.run_id, outputMessageId)
        messagesByOutput.set(outputMessageId, [])
      }
      continue
    }
    const outputMessageId = outputByRun.get(event.run_id)
    if (!outputMessageId) continue
    const history = messagesByOutput.get(outputMessageId)!
    if (event.type === 'run.steered') {
      history.push(steeredProviderMessage(payload))
      continue
    }
    if (event.type === 'assistant.completed') {
      const calls = Array.isArray(payload.toolCalls)
        ? (payload.toolCalls as Array<Record<string, unknown>>).map(
            (call): ProviderToolCall => ({
              id: String(call.id || ''),
              function: {
                name: String(call.name || ''),
                arguments:
                  call.arguments && typeof call.arguments === 'object'
                    ? (call.arguments as Record<string, unknown>)
                    : {}
              }
            })
          )
        : []
      for (const call of calls) {
        if (ARTIFACT_TOOLS.has(call.function.name)) artifactCalls.push({ call, outputMessageId })
        if (isWorkspaceMutationTool(call.function.name)) {
          call.function.arguments = historicalEditArguments(
            call.function.arguments as Record<string, unknown>
          )
        }
      }
      const sameProviderGeneration =
        event.provider === currentTarget.providerKind && event.model === currentTarget.model
      const thinkingBlocks =
        sameProviderGeneration && Array.isArray(payload.thinkingBlocks)
          ? (payload.thinkingBlocks as ProviderThinkingBlock[])
          : []
      history.push({
        role: 'assistant',
        content: typeof payload.content === 'string' && payload.content ? payload.content : null,
        ...(calls.length ? { tool_calls: calls } : {}),
        ...(thinkingBlocks.length ? { thinking_blocks: thinkingBlocks } : {})
      })
      continue
    }
    if (event.type === 'tool.completed') {
      const result =
        payload.result && typeof payload.result === 'object'
          ? (payload.result as Record<string, unknown>)
          : {}
      const name = String(payload.name || '')
      // A project hook or an attached file's read: no model turn announced the call.
      if (payload.calledBySideKick === true) {
        history.push({
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: String(payload.toolCallId || ''),
              function: {
                name,
                arguments:
                  payload.arguments && typeof payload.arguments === 'object'
                    ? (payload.arguments as Record<string, unknown>)
                    : {}
              }
            }
          ]
        })
      }
      const artifact = (
        result.data as { artifact?: { title?: unknown; code?: unknown } } | undefined
      )?.artifact
      if (ARTIFACT_TOOLS.has(name) && typeof artifact?.code === 'string') {
        artifactResults.set(String(payload.toolCallId || ''), {
          title: typeof artifact.title === 'string' ? artifact.title : '',
          code: artifact.code
        })
      }
      const rawContent =
        typeof result.modelContent === 'string'
          ? sanitizeHistoricalToolModelContent(result.modelContent)
          : ''
      const receipt = compactLegacyBrowserReceipt(name, rawContent)
      const media = receipt.compacted ? [] : durableToolMedia(result.media)
      const toolMessage: ProviderChatMessage = {
        role: 'tool',
        tool_call_id: String(payload.toolCallId || ''),
        content:
          name === 'create_artifact' ? withoutEchoedArtifact(receipt.content) : receipt.content,
        ...(media.length ? { media } : {})
      }
      history.push(toolMessage)
      if (ARTIFACT_TOOLS.has(name)) {
        artifactResultMessages.set(String(payload.toolCallId || ''), toolMessage)
      }
    }
  }

  restoreArtifactCode(
    artifactCalls
      .filter(({ outputMessageId }) => kept.has(outputMessageId))
      .map(({ call }) => call),
    artifactResults,
    artifactResultMessages
  )
  return messagesByOutput
}

/** A message as transcript validation copies it: role, text, and which call it answers or makes. */
function historyMessageKey(message: ProviderChatMessage): string {
  return JSON.stringify([
    message.role,
    message.content ?? '',
    message.tool_call_id ?? '',
    (message.tool_calls ?? []).map((call) => call.function.name)
  ])
}

/**
 * Which history rows a compaction summarized. The summary replaces the messages before its split,
 * and keeps the rest word for word; a row counts as summarized only when every message it gave
 * the model is among the replaced ones, so a row the split falls inside stays whole in the next
 * run. Anchoring every summary at the run's own request instead dropped the verbatim tail from the
 * next run, and the request with it. `alreadyCovered` rows were summarized earlier in the run.
 */
export function historyCoveredByCompaction(
  history: readonly ProviderHistoryRow[],
  compacted: readonly ProviderChatMessage[],
  alreadyCovered = 0
): { rows: number; beyondHistory: boolean; afterHistory: number } {
  const expected = history.slice(alreadyCovered).flatMap((entry) => entry.messages)
  let matched = 0
  let lastMatch = -1
  compacted.forEach((message, index) => {
    if (
      matched < expected.length &&
      historyMessageKey(message) === historyMessageKey(expected[matched])
    ) {
      matched++
      lastMatch = index
    }
  })
  let rows = alreadyCovered
  let counted = 0
  for (const entry of history.slice(alreadyCovered)) {
    counted += entry.messages.length
    if (counted > matched) break
    rows++
  }
  // Every history message summarized, and more after it: the summary covers this run's own work.
  return {
    rows,
    beyondHistory: matched === expected.length && lastMatch < compacted.length - 1,
    afterHistory: lastMatch + 1
  }
}

/**
 * How many leading messages of the run's own reply a compaction replaced: the reply as the ledger
 * records it, found in order among the summarized messages that followed the history. The count
 * stops at the first message it cannot find, so an uncertain end leaves more of the reply to the
 * next run rather than less, and never between a tool call and its results. Without it, the next
 * run was sent the whole reply again, every turn the summary had replaced, and compacted at once.
 */
export function replyCoveredByCompaction(
  reply: readonly ProviderChatMessage[],
  compactedAfterHistory: readonly ProviderChatMessage[],
  alreadyCovered = 0
): number {
  const keys = compactedAfterHistory.map(historyMessageKey)
  let covered = alreadyCovered
  let position = 0
  for (const message of reply.slice(alreadyCovered)) {
    const found = keys.indexOf(historyMessageKey(message), position)
    if (found < 0) break
    covered++
    position = found + 1
  }
  while (covered > alreadyCovered && reply[covered]?.role === 'tool') covered--
  return covered
}

/** The tools whose results hold a version of an artifact. */
const ARTIFACT_TOOLS = new Set(['create_artifact', 'edit_artifact'])

/** The current version of each artifact this conversation's replies made, by title, oldest first. */
export function conversationArtifacts(
  db: Database.Database,
  conversationId: string
): Map<string, { type: 'react' | 'html' | 'svg'; title: string; code: string }> {
  const rows = db
    .prepare(
      `SELECT json_extract(e.payload_json, '$.result.data.artifact') AS artifact
       FROM messages m
       JOIN agent_run_events e ON e.run_id = m.run_id
       WHERE m.conversation_id = ? AND m.role = 'agent'
         AND e.type = 'tool.completed'
         AND json_extract(e.payload_json, '$.name') IN ('create_artifact', 'edit_artifact')
       ORDER BY m.timestamp ASC, e.sequence ASC`
    )
    .all(conversationId) as Array<{ artifact: string | null }>
  const versions = new Map<
    string,
    { type: 'react' | 'html' | 'svg'; title: string; code: string }
  >()
  for (const row of rows) {
    const artifact = parseJson<Record<string, unknown>>(row.artifact ?? '', {})
    if (typeof artifact.title !== 'string' || typeof artifact.code !== 'string') continue
    const type = artifact.type === 'html' || artifact.type === 'svg' ? artifact.type : 'react'
    versions.delete(artifact.title)
    versions.set(artifact.title, { type, title: artifact.title, code: artifact.code })
  }
  return versions
}

/** Whether the conversation's latest reply made or changed an artifact the next turn may be asked to change. */
export function previousReplyMadeArtifact(db: Database.Database, conversationId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM agent_run_events
       WHERE run_id = (
         SELECT run_id FROM messages
         WHERE conversation_id = ? AND role = 'agent' AND run_id IS NOT NULL
         ORDER BY timestamp DESC LIMIT 1
       )
       AND type = 'tool.completed'
       AND json_extract(payload_json, '$.name') IN ('create_artifact', 'edit_artifact')
       LIMIT 1`
    )
    .get(conversationId)
  return Boolean(row)
}

const EDIT_TEXT_KEYS = ['old_string', 'new_string', 'patch', 'content'] as const

/**
 * Edit calls recorded before their text was kept carry only byte counts (patch_bytes and so
 * on). Replaying those names taught models to call apply_patch with patch_bytes and no patch,
 * so older calls are shown with the real argument names and a plain note instead.
 */
function historicalEditArguments(args: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (key === 'accessLevel' || key.endsWith('_bytes')) continue
    result[key] = value
  }
  for (const key of EDIT_TEXT_KEYS) {
    const bytes = args[`${key}_bytes`]
    if (typeof bytes === 'number' && typeof result[key] !== 'string') {
      result[key] =
        `[This earlier ${bytes.toLocaleString('en-US')}-byte ${key} was not kept; the call's result shows what changed.]`
    }
  }
  return result
}

/**
 * The ledger keeps tool arguments as a bounded preview, so an artifact's code
 * came back to the model cut at 2,000 characters. Asked to change the artifact
 * in a later turn, the model copied that cut code, preview marker included,
 * and the render failed on it.
 *
 * The current version of each artifact is the document being edited, so it is
 * restored whole and its result says so: in the arguments of the create_artifact
 * call that made it, or in the result of the edit_artifact call that made it,
 * whose arguments hold only the edits. Versions it replaced point to it instead
 * of repeating their code; a note that merely called them omitted led a model to
 * conclude the artifact's code had been removed. A call that never ran has no
 * code worth showing.
 */
function restoreArtifactCode(
  calls: readonly ProviderToolCall[],
  results: ReadonlyMap<string, { title: string; code: string }>,
  resultMessages: ReadonlyMap<string, ProviderChatMessage>
): void {
  const latestByTitle = new Map<string, string>()
  for (const call of calls) {
    const result = call.id ? results.get(call.id) : undefined
    if (result && call.id) latestByTitle.set(result.title, call.id)
  }
  for (const call of calls) {
    const result = call.id ? results.get(call.id) : undefined
    const args = call.function.arguments as Record<string, unknown>
    const created = call.function.name === 'create_artifact'
    if (!result) {
      if (created) {
        call.function.arguments = {
          ...args,
          code: '[This call did not run, so its code was not kept.]'
        }
      }
      continue
    }
    const current = latestByTitle.get(result.title) === call.id
    if (created) {
      call.function.arguments = {
        ...args,
        code: current
          ? result.code
          : `[Superseded version of "${result.title}", not repeated here. The complete current code of "${result.title}" is with its latest version below.]`
      }
    }
    const message = call.id ? resultMessages.get(call.id) : undefined
    if (current && message && typeof message.content === 'string') {
      message.content = created
        ? `${message.content}\nThis is the current version of "${result.title}". The create_artifact call above holds its complete code; change it with edit_artifact.`
        : `${message.content}\nThis is the current version of "${result.title}"; change it with edit_artifact. Its complete code:\n\`\`\`\n${result.code}\n\`\`\``
    }
  }
}

/** Earlier failed results repeated the artifact's code; keep only the failure. */
function withoutEchoedArtifact(content: string): string {
  if (!content.startsWith('{')) return content
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || !('artifact' in parsed)) return content
    const { artifact: _artifact, ...rest } = parsed
    return JSON.stringify(rest)
  } catch {
    return content
  }
}

/**
 * The calibration a run starts with, from the latest request an earlier run on this model recorded
 * both the provider's count and SideKick's estimate for. A run stopped before any request finished
 * recorded none, and is passed over. The next request usually holds that one and what was added
 * since, so it counts as the provider's count plus the estimate of the rest, as within a run. A
 * request smaller than that one, part of it summarized since, takes the same share of its estimate
 * instead. Before, the provider's count for a run's last request was compared with an estimate
 * that left that run's own work out, and only a positive difference was kept.
 */
export function initialEstimationBias(
  rows: readonly MessageRow[],
  runUsage: ReturnType<typeof loadContextUsageByOutputMessage>,
  model: string,
  estimatedTokens: number
): number {
  for (let index = rows.length - 1; index >= 0; index--) {
    const usage = rows[index].role === 'agent' ? runUsage.get(rows[index].id) : undefined
    const pair = usage?.calibration
    if (!pair || (usage.model && usage.model !== model)) continue
    return estimatedTokens >= pair.estimatedPromptTokens
      ? pair.promptTokens - pair.estimatedPromptTokens
      : Math.round(estimatedTokens * (pair.promptTokens / pair.estimatedPromptTokens - 1))
  }
  return 0
}

function afterCompaction(
  rows: MessageRow[],
  compaction: ReturnType<ConversationCompactionStore['latest']>
): MessageRow[] {
  if (!compaction) return rows
  if (compaction.compactedThroughMessageId) {
    const index = rows.findIndex((row) => row.id === compaction.compactedThroughMessageId)
    if (index >= 0) return rows.slice(index + 1)
  }
  if (compaction.compactedThroughTimestamp != null) {
    return rows.filter((row) => row.timestamp > compaction.compactedThroughTimestamp!)
  }
  return rows
}

function compactionContext(summary: string): ProviderChatMessage {
  return {
    role: 'user',
    content: formatCompactionContext(summary)
  }
}

function goalContract(goal: ConversationGoal): ProviderChatMessage {
  const plan = goal.plan.length
    ? `\nCurrent durable plan:\n${goal.plan.map((item) => `- [${item.status}] ${item.title}`).join('\n')}`
    : ''
  return {
    role: 'system',
    content: `<sidekick_goal_contract trust="app-policy" goal_id="${goal.id}" revision="${goal.revision}">
The user has attached a persistent goal to this conversation. The objective is both the current request and the completion criterion:

${goal.objective}${plan}

Keep making concrete progress until the whole objective is genuinely achieved. For substantive work, maintain the durable plan with manage_todo_list. Do not stop because one model response ended, because the task is difficult, or because the context was compacted. Use update_goal(status="complete") only after all required work is done and include concrete verification evidence. Verification must describe only what you observed in this run, such as a tool result or command output; if something could not be checked, for example how an artifact looks once rendered, say that plainly instead of asserting it. After update_goal succeeds, the goal is closed: reply with one brief closing message and call no more tools. Use update_goal(status="blocked") only for a real impasse that prevents meaningful progress; SideKick requires the same blocker on three consecutive goal turns before it becomes terminal. Use ask_user when a specific user decision is required. The goal does not expand filesystem, shell, network, MCP, or permission access.
</sidekick_goal_contract>`
  }
}

function goalContinuation(goal: ConversationGoal): string {
  const remaining = goal.plan.filter((item) => item.status !== 'completed')
  return `<sidekick_goal_continuation trust="app-policy" goal_id="${goal.id}" revision="${goal.revision}">
The previous response ended without completing or pausing the persistent goal. Continue now with the next concrete action toward:

${goal.objective}

${remaining.length ? `Remaining plan items:\n${remaining.map((item) => `- ${item.title}`).join('\n')}\n` : ''}Do not merely restate progress. Work, verify, and call update_goal only when its strict complete or blocked contract is satisfied.
</sidekick_goal_continuation>`
}

function modelTarget(model: PinnedModel): ProviderTarget {
  return {
    providerInstanceId: model.providerInstanceId,
    providerKind: model.providerKind ?? providerKindForTransport(model.provider),
    model: model.providerModelId || model.name,
    contextLength: model.contextLength,
    maxOutputTokens: model.maxOutputTokens,
    editingDialect: model.editingDialect,
    upstreamModel: model.upstreamModel,
    editingCalibration: model.editingCalibration
  }
}

/** A conversation run's place among chats that start other chats. */
export interface ConversationSessionBinding {
  /** The ordinary capabilities, capped for a worker; see `sessionRunCapabilities`. */
  capabilities: AgentCapability[]
  handler: AgentSessionToolHandler
}

export type ConversationSessionTools = (
  conversationId: string,
  runId: string
) => ConversationSessionBinding | null

export class ConversationRunPreparer {
  constructor(
    private readonly db: Database.Database,
    private readonly tools: AgentToolRuntime,
    private readonly goals: ConversationGoalStore,
    private readonly settings: () => ProviderSettings,
    private readonly skillAssetsPath: () => string,
    private readonly sessionTools?: ConversationSessionTools
  ) {}

  /**
   * Summarizes an idle chat the way its next run would, saving the summary that run starts from,
   * when the chat is already within `pressure` of the point where that run would compact. Returns
   * whether a summary was saved.
   */
  async compactAhead(
    input: StartConversationAgentRunInput,
    pressure: number,
    signal: AbortSignal
  ): Promise<boolean> {
    try {
      const prepared = await this.prepare(input, async () => undefined, signal)
      const { contextManager, messages } = prepared.kernelInput
      const tools =
        input.model.supportsTools === false
          ? []
          : getAgentToolDefinitions(prepared.toolSession.catalog())
      if (
        !(contextManager instanceof AgentContextManager) ||
        contextManager.compactionPressure(messages, tools) < pressure
      )
        return false
      const result = await contextManager.compact(messages, tools, signal)
      return result.compacted && typeof result.details?.summary === 'string'
    } finally {
      clearWorkspaceInstructionScope(input.id)
    }
  }

  async prepare(
    input: StartConversationAgentRunInput,
    onWorkspaceWillMutate: (folderRoots?: readonly string[]) => Promise<void>,
    signal?: AbortSignal
  ): Promise<PreparedConversationAgentRun> {
    signal?.throwIfAborted()
    const surface = input.mode === 'research' ? 'research' : 'conversation'
    const initialPlanStage = input.mode === 'plan' ? 'planning' : 'inactive'
    const requestedPlanningModel = input.plannerModel ?? input.model
    const planningModel =
      input.mode !== 'plan' && requestedPlanningModel.supportsTools === false
        ? input.model
        : requestedPlanningModel
    const goal =
      surface === 'conversation' && input.mode !== 'plan'
        ? this.goals.runnable(input.conversationId)
        : null
    const goalRepliedIdle = createIdleReplyGuard()
    if (goal && input.model.supportsTools === false) {
      throw new Error('Persistent goals require a tool-capable model so completion can be verified')
    }
    if (input.mode === 'plan' && planningModel.supportsTools === false) {
      throw new Error('Plan mode requires a tool-capable planning model')
    }
    const currentSettings = this.settings()
    const project = new ProjectStore(this.db).getConversationContext(input.conversationId)
    const workspaceRoot = project.workspaceRoot
    if (project.chatFolder && workspaceRoot) ensureChatFolder(workspaceRoot)
    const rules = workspaceRoot
      ? await beginWorkspaceInstructionScope(input.id, workspaceRoot)
      : { content: '', sources: [], truncated: false }
    signal?.throwIfAborted()
    const memory = workspaceRoot
      ? ((
          this.db
            .prepare('SELECT content FROM workspace_memory WHERE workspace_path = ?')
            .get(workspaceRoot) as { content: string } | undefined
        )?.content ?? '')
      : ''
    const conversation = this.db
      .prepare(
        `SELECT c.active_skills, c.active_mcp_tools, c.permission_ceiling,
                c.schedule_id IS NOT NULL OR c.started_by_kind = 'schedule'
                  OR s.schedule_id IS NOT NULL OR s.started_by_kind = 'schedule' AS scheduled
         FROM conversations c
         LEFT JOIN conversations s ON s.id = c.started_by_conversation_id
         WHERE c.id = ?`
      )
      .get(input.conversationId) as
      | {
          active_skills: string | null
          active_mcp_tools: string | null
          permission_ceiling: string | null
          scheduled: number
        }
      | undefined
    if (!conversation) throw new Error('Conversation not found')
    // A scheduled chat, and every chat it starts, may do no more than its stored ceiling.
    const permissionMode = effectivePermissionMode(
      currentSettings.commandPermissionMode,
      conversation.permission_ceiling
    )
    const activeSkillIds = parseJson<string[]>(conversation.active_skills, [])
    // A chat in a project is offered that project's skills too; one outside has no project files.
    const skillLibrary = new SkillLibrary(() => currentSettings.disabledSkills ?? [])
    const addedSkills =
      input.model.supportsTools === false
        ? []
        : await skillLibrary.available(
            project.projectId && workspaceRoot ? workspaceFolderRoots(workspaceRoot) : []
          )
    const executionTarget = refreshProviderTargetMetadata(
      modelTarget(input.model),
      currentSettings.providerInstances || []
    )
    const planningTarget = refreshProviderTargetMetadata(
      modelTarget(planningModel),
      currentSettings.providerInstances || []
    )
    const planService =
      surface === 'conversation' && input.model.supportsTools !== false
        ? new AgentPlanService(
            this.db,
            input.id,
            planningTarget.model,
            executionTarget.model,
            initialPlanStage
          )
        : null
    const sessions =
      surface === 'conversation' && input.model.supportsTools !== false
        ? (this.sessionTools?.(input.conversationId, input.id) ?? null)
        : null
    // Never in a scheduled chat: nobody may be there to approve an app or press Esc.
    const computerUse =
      process.platform === 'win32' &&
      surface === 'conversation' &&
      currentSettings.computerUseEnabled === true &&
      !conversation.scheduled
        ? (await import('./computerUseHost')).computerUseService()
        : null
    // Never in a scheduled chat, for the same reason.
    const chromeUse =
      process.platform === 'win32' &&
      surface === 'conversation' &&
      currentSettings.chromeUseEnabled === true &&
      !conversation.scheduled
        ? (await import('./chromeUseHost')).chromeBrowser()
        : null
    const toolSession = await this.tools.createSession({
      permissionMode,
      runId: input.id,
      conversationId: input.conversationId,
      surface,
      // The model that executes the work edits files with the contract it was trained on.
      editingDialect: editingDialectForTarget(executionTarget),
      workspaceRoot: workspaceRoot ?? undefined,
      webSearchEnabled: currentSettings.webSearchEnabled !== false,
      browserEnabled: input.model.supportsVision !== false,
      ...(computerUse
        ? { computer: { service: computerUse, vision: input.model.supportsVision !== false } }
        : {}),
      ...(chromeUse ? { chrome: chromeUse } : {}),
      pageImages:
        input.model.supportsVision !== false
          ? providerImageProfile(executionTarget.providerKind).maxImages
          : 0,
      // "Add a chart to it" right after an artifact is the same work: the
      // web-artifacts guidance is already in history and need not be reloaded.
      artifactContinuation: previousReplyMadeArtifact(this.db, input.conversationId),
      conversationArtifacts: () => conversationArtifacts(this.db, input.conversationId),
      capabilities: input.model.supportsTools === false ? [] : sessions?.capabilities,
      sessions: sessions?.handler,
      persistentSkillIds: activeSkillIds,
      addedSkills: {
        skills: addedSkills,
        instructions: (skill) => skillLibrary.instructions(skill)
      },
      persistentMcpTools: parseJson<string[]>(conversation.active_mcp_tools, []),
      mcpConfigs: currentSettings.mcpServers,
      instructionScopeId: input.id,
      onWorkspaceWillMutate,
      plan: planService
        ? {
            stage: () => planService.stage(),
            complete: (completion) => planService.complete(completion)
          }
        : undefined,
      goal: goal
        ? {
            execute: async (args) =>
              executeGoalUpdate(this.goals, goal.id, args, () =>
                toolSession.verificationController?.beforeGoalCompletion?.()
              ),
            onTodosUpdated: (todos) => {
              this.goals.updatePlan(goal.id, todos)
            }
          }
        : undefined
    })
    signal?.throwIfAborted()
    const composeRuntimePrompt = (
      model: PinnedModel,
      planStage: 'inactive' | 'planning' | 'executing'
    ) => {
      const runtimeCatalog = { ...toolSession.catalog(), planStage }
      const toolDefinitions =
        model.supportsTools === false ? [] : getAgentToolDefinitions(runtimeCatalog)
      const composed = new PromptComposer().compose({
        platform:
          process.platform === 'win32'
            ? 'windows'
            : process.platform === 'darwin'
              ? 'macos'
              : 'linux',
        capabilities: capabilitiesFromTools(toolDefinitions),
        permissionMode,
        model: createPromptModelProfile(model),
        project: {
          workspaceRoot,
          folders: project.folders,
          instructions: rules.content,
          instructionSources: rules.sources,
          memory,
          latestTransition: project.latestTransition,
          homeWorkspaceRoot: project.homeWorkspaceRoot,
          homeProjectName: project.homeProjectName,
          isDetached: project.isDetached,
          chatFolder: project.chatFolder,
          worktree: project.worktree
        },
        currentDate: new Intl.DateTimeFormat('en-US', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        }).format(new Date()),
        location: input.userLocation as PromptLocation | undefined,
        toolRoundLimit: normalizeToolCallLimit(currentSettings.toolCallLimit),
        activeSkillIds: runtimeCatalog.activeSkillIds ?? activeSkillIds,
        addedSkills,
        skillAssetsPath: this.skillAssetsPath()
      })
      const mounts =
        workspaceRoot && project.folders.length
          ? sandboxFolderMounts(workspaceRoot, project.folders)
          : []
      const mounted = mounts.length
        ? `project folders mounted at ${mounts.map(({ target }) => target).join(', ')} (commands start in ${mounts[0].target}, the workspace root)`
        : 'project mounted at /workspace'
      return currentSettings.shellIsolation === 'docker'
        ? {
            ...composed,
            content: `${composed.content}\nShell isolation is enabled. Shell commands run in Linux /bin/sh with Node.js, ${mounted}, no network, read-only container root, and writable /tmp. Use POSIX syntax and project-relative paths, not host Windows paths. Background commands are unavailable. If required host tools or network are missing, explain the limitation; do not attempt to escape the sandbox. File/browser tools retain their own policies.`
          }
        : composed
    }
    const initialActPrompt = composeRuntimePrompt(input.model, 'inactive')
    const planningPrompt = composeRuntimePrompt(planningModel, 'planning')
    const prompt = input.mode === 'plan' ? planningPrompt : initialActPrompt
    const catalog = toolSession.catalog()
    const toolDefinitions =
      input.model.supportsTools === false ? [] : getAgentToolDefinitions(catalog)
    const rows = this.db
      .prepare(
        `SELECT id, role, content, thinking, segments, images, attachments, token_usage, timestamp
         FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC, rowid ASC`
      )
      .all(input.conversationId) as MessageRow[]
    const compactionStore = new ConversationCompactionStore(this.db)
    const priorCompaction = compactionStore.latest(input.conversationId)
    const projected = afterCompaction(rows, priorCompaction)
    const runUsage = loadContextUsageByOutputMessage(this.db, input.conversationId)
    const promptPrefix: ProviderChatMessage[] = [
      { role: 'system', content: prompt.content },
      ...(surface === 'research'
        ? [
            {
              role: 'system' as const,
              content: createResearchProfilePrompt()
            }
          ]
        : []),
      ...(goal ? [goalContract(goal)] : []),
      ...(prompt.projectInstructionsMessage
        ? [{ role: 'user', content: prompt.projectInstructionsMessage }]
        : []),
      ...(priorCompaction ? [compactionContext(priorCompaction.summary)] : [])
    ]
    // The part of a reply the latest summary already replaced is not sent again.
    // Only the model that takes the first request decides: a text-only planner set as the default
    // must not strip the pictures a vision chat model is about to be sent.
    const blind = (input.mode === 'plan' ? planningModel : input.model).supportsVision === false
    const historyRows = durableProviderHistoryByRow(
      this.db,
      input.conversationId,
      projected.filter((row) => row.role !== 'system'),
      executionTarget
    )
      .map((entry) =>
        entry.row.id === priorCompaction?.replyMessageId
          ? { ...entry, messages: entry.messages.slice(priorCompaction.replyMessagesCovered) }
          : entry
      )
      // In the rows themselves, so the compaction check still matches what the model was sent.
      .map((entry) =>
        blind ? { ...entry, messages: withoutHistoryImages(entry.messages) } : entry
      )
    // The request this run answers marks where its own work begins, so a summary brings back only
    // this run's todo list: never one an earlier run wrote, even a run stopped or failed partway.
    // A message steered in while the run works, or a note SideKick adds, is not marked.
    const latestUserMessage = [...rows].reverse().find((row) => row.role === 'user') ?? null
    const messages: ProviderChatMessage[] = [
      ...promptPrefix,
      ...historyRows.flatMap((entry) =>
        entry.row.id === latestUserMessage?.id
          ? entry.messages.map((message) => ({ ...message, startsRun: true }))
          : entry.messages
      )
    ]
    if (goal && projected.at(-1)?.role === 'agent') {
      messages.push({ role: 'user', content: goalContinuation(goal) })
    }
    const [resolvedExecutionContext, resolvedPlanningContext] = await Promise.all([
      resolveProviderContext(executionTarget, signal),
      resolveProviderContext(planningTarget, signal)
    ])
    signal?.throwIfAborted()
    const initialEstimationBiasTokens = initialEstimationBias(
      rows,
      runUsage,
      executionTarget.model,
      estimateProviderRequestTokens(messages, toolDefinitions)
    )
    // A finished compaction is saved as soon as it completes, so a run stopped or failed after it,
    // or retried, keeps it instead of summarizing the same history again.
    let coveredRows = 0
    let coveredReply = 0
    let savedCompaction = priorCompaction
      ? {
          id: priorCompaction.id,
          throughMessageId: priorCompaction.compactedThroughMessageId,
          throughTimestamp: priorCompaction.compactedThroughTimestamp
        }
      : null
    const saveCompaction = (record: AgentCompactionRecord): void => {
      const covered = historyCoveredByCompaction(historyRows, record.compactedMessages, coveredRows)
      const anchor = covered.rows > 0 ? historyRows[covered.rows - 1].row : null
      const throughMessageId = anchor?.id ?? savedCompaction?.throughMessageId ?? null
      if (!throughMessageId) return
      // A summary of this run's own work goes with the reply: retrying or rewinding the reply
      // discards it, as the anchor's own time alone would not.
      const throughTimestamp = anchor
        ? covered.beyondHistory
          ? Math.max(anchor.timestamp, Date.now())
          : anchor.timestamp
        : (savedCompaction?.throughTimestamp ?? null)
      const replyId = covered.beyondHistory ? input.assistantMessageId : undefined
      try {
        const replyMessagesCovered = replyId
          ? replyCoveredByCompaction(
              durableReplyHistory(this.db, input.conversationId, replyId, executionTarget),
              record.compactedMessages.slice(covered.afterHistory),
              coveredReply
            )
          : 0
        const saved = compactionStore.save({
          conversationId: input.conversationId,
          summary: record.summary,
          compactedThroughMessageId: throughMessageId,
          compactedThroughTimestamp: throughTimestamp,
          previousCompactionId: savedCompaction?.id ?? null,
          originalTokens: record.originalTokens,
          summaryTokens: record.summaryTokens,
          messagesCompacted: record.messagesCompacted,
          strategy: record.strategy,
          promptVersion: record.promptVersion,
          provider: record.provider,
          model: record.model,
          replyMessageId: replyId ?? null,
          replyMessagesCovered
        })
        coveredRows = covered.rows
        coveredReply = replyMessagesCovered
        savedCompaction = { id: saved.id, throughMessageId, throughTimestamp }
      } catch (error) {
        // The run goes on with the summary; only a later run has to summarize again.
        console.warn('[Compaction] Could not save the summary:', error)
      }
    }
    const reasoningModel = (target: ProviderTarget, model: PinnedModel) => ({
      id: model.id,
      providerKind: target.providerKind,
      model: target.model,
      supportsReasoning: model.supportsReasoning,
      reasoningLevels: model.reasoningLevels,
      reasoningDefault: model.reasoningDefault
    })
    // The level chosen for this model, or its starting level.
    const reasoningLevel = (
      target: ProviderTarget,
      model: PinnedModel
    ): ReasoningLevel | undefined =>
      resolveReasoningLevel(reasoningModel(target, model), currentSettings)
    const createRuntime = (
      target: ProviderTarget,
      model: PinnedModel,
      resolved: Awaited<ReturnType<typeof resolveProviderContext>>
    ): Pick<AgentKernelRuntimeTransition, 'provider' | 'model' | 'request' | 'contextManager'> & {
      contextLength: number
      contextReliable: boolean
    } => {
      const contextLength = Math.max(1_024, resolved.contextLength ?? 32_768)
      const maxOutputTokens = resolveMaxOutputTokens(
        contextLength,
        model.maxOutputTokens,
        model.outputTokenLimit
      )
      return {
        provider: target.providerKind,
        model: target.model,
        contextLength,
        contextReliable: resolved.reliable,
        request: {
          target: { ...target, contextLength },
          maxOutputTokens,
          purpose: surface === 'research' ? 'research' : 'conversation',
          reasoningLevel: reasoningLevel(target, model)
        },
        contextManager: new AgentContextManager({
          conversationId: input.conversationId,
          target: { ...target, contextLength },
          contextLength,
          maxOutputTokens,
          threshold: Math.max(0.5, Math.min(0.95, currentSettings.autoCompactThreshold ?? 0.8)),
          enabled: currentSettings.autoCompactEnabled !== false,
          focusChainEnabled: currentSettings.focusChainEnabled,
          previousSummary: priorCompaction?.summary,
          initialEstimationBiasTokens:
            model.id === input.model.id ? initialEstimationBiasTokens : 0,
          onCompacted: saveCompaction
        })
      }
    }
    const executionRuntime = createRuntime(executionTarget, input.model, resolvedExecutionContext)
    const planningRuntime = createRuntime(planningTarget, planningModel, resolvedPlanningContext)
    const initialRuntime = input.mode === 'plan' ? planningRuntime : executionRuntime
    const transitionFor = (
      runtime: typeof initialRuntime,
      systemPrompt: string,
      revision?: string
    ): AgentKernelRuntimeTransition => ({
      profile: agentRunProfile(toolSession.catalog()),
      provider: runtime.provider,
      model: runtime.model,
      request: runtime.request,
      contextManager: runtime.contextManager,
      systemPrompt,
      ...(revision ? { revision } : {})
    })
    return {
      workspaceRoot,
      latestUserMessage,
      onWorkspaceWillMutate,
      ...(goal ? { goalId: goal.id } : {}),
      // Levels run from the least reasoning to the most.
      lightestReasoningLevel: reasoningOptions(reasoningModel(executionTarget, input.model))
        ?.levels[0],
      toolSession,
      kernelInput: {
        preloadReads: parseMessageContextAttachments(latestUserMessage?.attachments)
          .filter(isProjectContextAttachment)
          .filter((attachment) => attachment.kind === 'file')
          .map((attachment) => attachment.relativePath),
        id: input.id,
        threadId: input.conversationId,
        outputMessageId: input.assistantMessageId,
        profile: agentRunProfile(catalog),
        provider: initialRuntime.provider,
        model: initialRuntime.model,
        workspaceRoot: workspaceRoot ?? undefined,
        promptContext: {
          version: prompt.version,
          sectionIds: [...prompt.sectionIds],
          modelFamily: prompt.modelFamily,
          contextLength: initialRuntime.contextLength,
          contextReliable: initialRuntime.contextReliable,
          plannerModel: planningRuntime.model,
          executorModel: executionRuntime.model,
          projectId: project.projectId,
          projectContextVersion: project.contextVersion,
          researchProfileVersion:
            surface === 'research' ? RESEARCH_PROFILE_PROMPT_VERSION : undefined,
          ...(input.continuesRunId ? { continuesRunId: input.continuesRunId } : {})
        },
        catalog: toolSession.catalog,
        messages,
        request: initialRuntime.request,
        maxToolRounds: normalizeToolCallLimit(currentSettings.toolCallLimit),
        permissionMode,
        ...(input.continuesRunId
          ? {
              initialSteers: [
                {
                  id: `${input.id}:continuation`,
                  message: { role: 'user', content: RUN_CONTINUATION_PROMPT },
                  payload: {
                    kind: 'continuation',
                    continuesRunId: input.continuesRunId,
                    content: RUN_CONTINUATION_PROMPT
                  }
                }
              ]
            }
          : {}),
        toolRouter: toolSession.router,
        verificationController: toolSession.verificationController,
        contextManager: initialRuntime.contextManager,
        planController: planService
          ? {
              stage: () => planService.stage(),
              enter: async () => {
                planService.enter()
                return transitionFor(
                  planningRuntime,
                  composeRuntimePrompt(planningModel, 'planning').content
                )
              },
              prepareReview: async (plan) => planService.prepareReview(plan),
              approve: async (revision) => {
                const approved = planService.approve(revision)
                const executionPrompt = composeRuntimePrompt(input.model, 'executing')
                const approvedExecutionPrompt = `${executionPrompt.content}

<approved_plan_contract trust="user-approved" revision="${approved.revision}">
${JSON.stringify(approved.contract)}
</approved_plan_contract>`
                return transitionFor(executionRuntime, approvedExecutionPrompt, revision)
              },
              revise: async (revision) => planService.revise(revision),
              keep: async (revision) => planService.keep(revision),
              afterTerminalTurn: async () => planService.afterTerminalTurn()
            }
          : undefined,
        goalController: goal
          ? {
              onUsage: (usage) => {
                this.goals.addUsage(goal.id, usage.promptTokens, usage.completionTokens)
              },
              isComplete: () => this.goals.get(goal.id)?.status === 'completed',
              onProgress: () => this.goals.noteProgress(goal.id),
              onUserInput: () => goalRepliedIdle.reset(),
              afterTerminalTurn: async ({ toolRounds }) => {
                const latest = this.goals.get(goal.id)
                if (!latest || latest.status !== 'active') return { continue: false }
                if (goalRepliedIdle(toolRounds)) {
                  this.goals.pause(goal.id, GOAL_IDLE_REPLY_PAUSE_REASON)
                  return { continue: false }
                }
                const continued = this.goals.continue(goal.id)
                return { continue: true, prompt: goalContinuation(continued) }
              }
            }
          : undefined
      }
    }
  }
}
