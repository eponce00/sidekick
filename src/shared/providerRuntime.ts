import type { ReasoningLevel } from './reasoning'
import type { ProviderKind } from './providerRegistry'
import type { ProviderInstance, ProviderInstanceHealth, ProviderInstanceModel } from './settings'
import type { ToolResultMediaAttachment } from './agentRuntime'
import type {
  EditingContractCalibration,
  EditingDialectCalibrationResult,
  EditingDialectPreference
} from './workspaceMutations'

export interface ProviderToolCall {
  id?: string
  index?: number
  type?: string
  function: {
    name: string
    arguments?: Record<string, unknown> | string
  }
}

export type ProviderThinkingBlock =
  | {
      type: 'thinking'
      thinking: string
      signature: string
    }
  | {
      type: 'redacted_thinking'
      data: string
    }

export interface ProviderChatMessage {
  role: string
  content: string | null
  /** Legacy user-composer image data URLs. */
  images?: string[]
  /** Typed tool/provider media, including durable file-backed artifacts. */
  media?: ToolResultMediaAttachment[]
  tool_calls?: ProviderToolCall[]
  tool_call_id?: string
  thinking_blocks?: ProviderThinkingBlock[]
  /** The request that started the current run, where its own work begins. Never sent to a model. */
  startsRun?: boolean
}

export interface ProviderTarget {
  providerInstanceId?: string
  providerKind: ProviderKind
  model: string
  contextLength?: number
  maxOutputTokens?: number
  editingDialect?: EditingDialectPreference
  upstreamModel?: string
  editingCalibration?: EditingContractCalibration
}

export type ProviderRequestPurpose =
  | 'conversation'
  | 'continuation'
  | 'title'
  | 'compaction'
  | 'web-extraction'
  | 'research'
  | 'sub-agent'
  | 'prompt-refinement'
  | 'editing-calibration'
  | 'other'

export interface ProviderChatRequest {
  /** Stable chat identity for providers that route and cache by conversation. */
  conversationId?: string
  target: ProviderTarget
  messages: ProviderChatMessage[]
  tools?: unknown[]
  maxOutputTokens?: number
  temperature?: number
  reasoningTokens?: number
  /** The older on/off switch; `reasoningLevel` takes precedence when both are set. */
  thinkingEnabled?: boolean
  /** How much to reason, sent in the form this request's protocol expects. */
  reasoningLevel?: ReasoningLevel
  purpose: ProviderRequestPurpose
}

export interface ProviderHealthChangedEvent {
  providerInstanceId: string
  health: ProviderInstanceHealth
  purpose: ProviderRequestPurpose
}

export interface ProviderStreamChunk {
  reported_model?: string
  message?: {
    content?: string
    thinking?: string
    tool_calls?: ProviderToolCall[]
    /**
     * Calls the model has finished writing, with their whole arguments, sent once each while the
     * reply streams on. `tool_calls` carries only a preview of a call until the reply ends.
     */
    closed_tool_calls?: ProviderToolCall[]
    thinking_blocks?: ProviderThinkingBlock[]
  }
  done?: boolean
  prompt_eval_count?: number
  /** Prompt tokens reused by an upstream provider or inference-engine prefix cache. */
  cached_prompt_tokens?: number
  eval_count?: number
  eval_duration?: number
  predicted_per_second?: number
  done_reason?: string
  error?: string
}

export interface ProviderStreamResult {
  ok: boolean
  error?: string
  generationId?: string
  status?: number
  /** The provider's own name for the error, such as `insufficient_quota`. */
  code?: string
  /** Seconds the provider asked to wait before the next request. */
  retryAfter?: number
}

export interface ProviderCompletionData {
  message: {
    role: string
    content: string
    thinking?: string
    thinking_blocks?: ProviderThinkingBlock[]
    tool_calls?: ProviderToolCall[] | null
  }
  promptTokens: number
  cachedPromptTokens?: number
  completionTokens: number
  reasoningTokens: number
  finishReason: string
}

export interface ProviderCompletionResult {
  ok: boolean
  data?: ProviderCompletionData
  error?: string
  status?: number
  retryAfter?: number
}

export interface ProviderDiscoveryRequest {
  /** Existing persisted instance id, when editing a saved provider. */
  providerInstanceId?: string
  /** Draft settings are accepted only for provider setup/testing. */
  draft?: ProviderInstance
}

export interface ProviderDiscoveryResult {
  ok: boolean
  models?: ProviderInstanceModel[]
  error?: string
  status?: number
}

export interface ProviderProbeResult {
  model: string
  reportedModels?: string[]
  checks: Array<{
    capability: 'streaming' | 'tools' | 'reasoning' | 'vision'
    status: 'observed' | 'not-observed' | 'failed'
    durationMs: number
    firstTokenMs?: number
    promptTokens?: number
    cachedTokens?: number
  }>
}

export interface ProviderRequestTiming {
  durationMs: number
  timeToFirstTokenMs?: number
  promptTokens: number
  cachedPromptTokens?: number
}

export interface ProviderEditingCalibrationRequest {
  providerInstanceId: string
  model: string
}

export interface ProviderEditingCalibrationResult {
  ok: boolean
  calibration?: EditingContractCalibration
  results?: EditingDialectCalibrationResult[]
  error?: string
}

export interface ProviderContextResult {
  ok: boolean
  contextLength?: number
  reliable: boolean
  source: 'configured' | 'provider' | 'fallback'
  error?: string
}

export interface ProviderGenerationStatsResult {
  ok: boolean
  data?: {
    id: string
    total_cost: number
    tokens_prompt: number
    tokens_completion: number
    native_tokens_reasoning?: number
    cache_discount?: number
    generation_time?: number
    model: string
  }
  error?: string
}
