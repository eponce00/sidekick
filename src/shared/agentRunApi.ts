import type { AgentRunEvent, AgentRunSnapshot, PendingAgentInteraction } from './agentRuntime'
import type { PinnedModel } from './models'
import type { MessageImageAttachment } from './messageImages'
import type { MessageContextAttachment } from './messageContextAttachments'

export type ConversationRunMode = 'conversation' | 'research' | 'plan'

export interface StartConversationAgentRunInput {
  id: string
  conversationId: string
  assistantMessageId: string
  model: PinnedModel
  /** Optional planner; execution always returns to model after plan approval. */
  plannerModel?: PinnedModel
  mode?: ConversationRunMode
  /**
   * An interrupted run this one picks up from its durable journal. Only the
   * latest run of the conversation can be continued, and only once.
   */
  continuesRunId?: string
  /**
   * Run even though another agent is writing in the same folder. Without it the runtime refuses,
   * so a caller has to choose sharing explicitly rather than overwrite another run's work.
   */
  workspaceSharing?: 'allow'
  userLocation?: {
    city?: string
    country?: string
    timezone?: string
  }
}

/** What `/compact` did: whether the chat now starts from a new summary, and a line saying so. */
export interface CompactConversationResult {
  compacted: boolean
  message: string
}

export interface StartConversationAgentRunResult {
  run: AgentRunSnapshot
}

export interface ResolveAgentInteractionInput {
  interactionId: string
  response: Record<string, unknown>
  cancelled?: boolean
}

/** Asks a running conversation run to take a pending message at its next model step. */
export interface SteerConversationRunInput {
  runId: string
  /** The pending message, already stored as a prompt admission. */
  admissionId: string
}

export interface SteerConversationRunResult {
  /** False when the run cannot take it; the message then waits for the run to end. */
  accepted: boolean
}

export interface AgentRunEventsResult {
  run: AgentRunSnapshot | null
  events: AgentRunEvent[]
  pendingInteractions: PendingAgentInteraction[]
  /** Versioned durable journal window used for reconnect and gap repair. */
  journal?: {
    version: 1
    afterSequence: number
    nextSequence: number
    hasMore: boolean
  }
}

export interface AgentRunChangedEvent {
  event: AgentRunEvent
}

/**
 * An artifact's code as far as the model has written it, sent while the call streams so the chat
 * can show the artifact taking shape. Live only: it is never stored, and the finished call's
 * arguments are the artifact.
 */
export interface AgentArtifactDraft {
  runId: string
  toolCallId: string
  type: 'react' | 'html' | 'svg'
  title: string
  code: string
}

export interface PromptAdmissionItem {
  id: string
  conversationId: string
  content: string
  images?: MessageImageAttachment[]
  attachments?: MessageContextAttachment[]
  mode: ConversationRunMode
  behavior: 'pivot' | 'queue'
  position: number
  createdAt: number
  updatedAt: number
}

export interface ReplacePromptAdmissionsInput {
  conversationId: string
  queued: Array<Pick<PromptAdmissionItem, 'id' | 'content' | 'images' | 'attachments' | 'mode'>>
  pivot: Pick<PromptAdmissionItem, 'id' | 'content' | 'images' | 'attachments' | 'mode'> | null
}

export interface PromptAdmissionsResult {
  queued: PromptAdmissionItem[]
  pivot: PromptAdmissionItem | null
}
