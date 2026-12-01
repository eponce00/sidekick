import type {
  ProviderChatMessage,
  ProviderChatRequest,
  ProviderCompletionResult,
  ProviderStreamChunk,
  ProviderStreamResult,
  ProviderThinkingBlock
} from '../../shared/providerRuntime'
import type { ProviderInstance, ProviderInstanceModel } from '../../shared/settings'
import { previewToolCallArguments, ToolCallPreviews } from './toolCallPreview'
import { cancelProviderStreamReader, releaseProviderStreamReader } from './providerStreamReader'
import { normalizeCompletedToolInput } from '../../shared/toolCalls'
import { nearestEffort, requestReasoningLevel, type ReasoningLevel } from '../../shared/reasoning'
import { anthropicReasoning } from './reasoningCapabilities'
import { providerConnectionFailureMessage } from '../../shared/providerErrors'
import { applyProviderModelOverrides, boolean, positiveInteger } from './modelCatalog'

type FetchImplementation = typeof fetch
type Emit = (chunk: ProviderStreamChunk) => void

interface AnthropicBlock {
  type: string
  text?: string
  thinking?: string
  signature?: string
  data?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
}

interface AnthropicStreamEvent {
  type?: string
  index: number
  message?: { id?: string; usage?: { input_tokens?: number; output_tokens?: number } }
  content_block?: AnthropicBlock
  delta?: {
    type?: string
    text?: string
    thinking?: string
    signature?: string
    partial_json?: string
    stop_reason?: string
  }
  usage?: { output_tokens?: number }
  error?: { message?: string; type?: string }
}

function headers(
  instance: ProviderInstance,
  request?: ProviderChatRequest
): Record<string, string> {
  const beta = [
    ...(request && thinkingConfig(request) && request.tools?.length
      ? ['interleaved-thinking-2025-05-14']
      : []),
    ...(request && effortConfig(request) ? ['effort-2025-11-24'] : [])
  ]
  return {
    'Content-Type': 'application/json',
    'x-api-key': instance.apiKey || '',
    'anthropic-version': '2023-06-01',
    ...(beta.length ? { 'anthropic-beta': beta.join(',') } : {})
  }
}

function imageBlock(image: string): Record<string, unknown> {
  const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s)
  return {
    type: 'image',
    source: {
      type: 'base64',
      media_type: match?.[1] || 'image/png',
      data: match?.[2] || image
    }
  }
}

function messageImages(message: ProviderChatMessage): Array<{
  dataUrl: string
  name?: string
  description?: string
}> {
  const images: Array<{ dataUrl: string; name?: string; description?: string }> = (
    message.images || []
  ).map((dataUrl) => ({ dataUrl }))
  for (const attachment of message.media || []) {
    if (attachment.source.type !== 'data_url') {
      throw new Error('Provider media must be materialized before Anthropic serialization')
    }
    images.push({
      dataUrl: attachment.source.dataUrl,
      ...(attachment.name ? { name: attachment.name } : {}),
      ...(attachment.description ? { description: attachment.description } : {})
    })
  }
  return images
}

function messageContent(message: ProviderChatMessage): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = []
  for (const thinking of message.thinking_blocks || []) blocks.push({ ...thinking })
  if (message.content) blocks.push({ type: 'text', text: message.content })
  for (const image of messageImages(message)) {
    if (image.description || image.name) {
      blocks.push({ type: 'text', text: image.description || image.name || 'Tool image' })
    }
    blocks.push(imageBlock(image.dataUrl))
  }
  for (const call of message.tool_calls || []) {
    let input = call.function.arguments || {}
    if (typeof input === 'string') {
      try {
        input = JSON.parse(input) as Record<string, unknown>
      } catch {
        input = { raw: input }
      }
    }
    blocks.push({
      type: 'tool_use',
      id: call.id || `tool_${crypto.randomUUID()}`,
      name: call.function.name,
      input
    })
  }
  return blocks.length ? blocks : [{ type: 'text', text: '' }]
}

export function toAnthropicMessages(messages: ProviderChatMessage[]): {
  system?: string
  messages: Array<{ role: 'user' | 'assistant'; content: Array<Record<string, unknown>> }>
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content || '')
    .filter(Boolean)
    .join('\n\n')
  const converted: Array<{
    role: 'user' | 'assistant'
    content: Array<Record<string, unknown>>
  }> = []
  for (const message of messages) {
    if (message.role === 'system') continue
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const toolImages = message.role === 'tool' ? messageImages(message) : []
    const toolContent: Array<Record<string, unknown>> = [
      ...(message.content ? [{ type: 'text', text: message.content }] : []),
      ...toolImages.flatMap((image) => [
        ...(image.description || image.name
          ? [{ type: 'text', text: image.description || image.name || 'Tool image' }]
          : []),
        imageBlock(image.dataUrl)
      ])
    ]
    const content =
      message.role === 'tool'
        ? [
            {
              type: 'tool_result',
              tool_use_id: message.tool_call_id || '',
              content: toolImages.length ? toolContent : message.content || ''
            }
          ]
        : messageContent(message)
    const previous = converted.at(-1)
    if (previous?.role === role) previous.content.push(...content)
    else converted.push({ role, content })
  }
  return { ...(system ? { system } : {}), messages: converted }
}

function anthropicTools(tools: unknown[] | undefined): Array<Record<string, unknown>> | undefined {
  if (!tools?.length) return undefined
  return tools.map((raw) => {
    const tool = raw as Record<string, unknown>
    const fn =
      tool.function && typeof tool.function === 'object'
        ? (tool.function as Record<string, unknown>)
        : tool
    return {
      name: fn.name,
      description: fn.description,
      input_schema: fn.parameters || fn.input_schema || { type: 'object', properties: {} }
    }
  })
}

// Claude models that think adaptively, with an effort level instead of a token budget.
const ADAPTIVE_THINKING = /(?:opus-4-[5-9]|sonnet-4-[6-9]|sonnet-5|haiku-5|mythos|fable)/
// Older models think within a budget; each level gets one.
const THINKING_BUDGETS: Partial<Record<ReasoningLevel, number>> = {
  minimal: 1_024,
  low: 2_048,
  medium: 8_192,
  high: 16_384,
  xhigh: 24_576,
  max: 32_000
}

function thinkingLevel(request: ProviderChatRequest): ReasoningLevel | undefined {
  const level = requestReasoningLevel(request)
  return level && level !== 'off' ? level : undefined
}

function effortConfig(request: ProviderChatRequest): { effort: string } | undefined {
  const level = thinkingLevel(request)
  if (!level || level === 'on' || !ADAPTIVE_THINKING.test(request.target.model.toLowerCase()))
    return undefined
  return { effort: nearestEffort(level, ['low', 'medium', 'high', 'xhigh', 'max'] as const) }
}

function thinkingConfig(request: ProviderChatRequest): Record<string, unknown> | undefined {
  const level = thinkingLevel(request)
  if (!level) return undefined
  const model = request.target.model.toLowerCase()
  if (ADAPTIVE_THINKING.test(model)) {
    return { type: 'adaptive', display: 'summarized' }
  }
  const maxTokens = request.maxOutputTokens || 16_000
  const requestedBudget = THINKING_BUDGETS[level] ?? (request.reasoningTokens || 10_000)
  const budgetTokens = Math.min(requestedBudget, maxTokens - 1)
  if (budgetTokens < 1_024) return undefined
  return {
    type: 'enabled',
    budget_tokens: budgetTokens,
    display: 'summarized'
  }
}

function body(request: ProviderChatRequest, stream: boolean): Record<string, unknown> {
  const converted = toAnthropicMessages(request.messages)
  const thinking = thinkingConfig(request)
  const effort = effortConfig(request)
  return {
    model: request.target.model,
    max_tokens: request.maxOutputTokens || 8_192,
    messages: converted.messages,
    system: converted.system,
    tools: anthropicTools(request.tools),
    stream,
    ...(request.temperature !== undefined && !thinking ? { temperature: request.temperature } : {}),
    ...(thinking ? { thinking } : {}),
    ...(effort ? { output_config: effort } : {})
  }
}

async function responseError(response: Response): Promise<string> {
  const fallback = `HTTP ${response.status}`
  try {
    const data = (await response.json()) as { error?: { message?: string }; message?: string }
    return data.error?.message || data.message || fallback
  } catch {
    return fallback
  }
}

/**
 * The HTTP status Anthropic gives each error type, for an error that arrives inside a stream that
 * already answered 200; an overloaded server mid-reply is as busy as one that refused the request.
 */
const STREAM_ERROR_STATUS: Record<string, number> = {
  overloaded_error: 529,
  rate_limit_error: 429
}

function retryAfter(response: Response): number | undefined {
  const raw = response.headers.get('Retry-After')
  if (!raw) return undefined
  const seconds = Number.parseInt(raw, 10)
  if (Number.isFinite(seconds)) return seconds
  const timestamp = Date.parse(raw)
  return Number.isFinite(timestamp)
    ? Math.max(0, Math.ceil((timestamp - Date.now()) / 1_000))
    : undefined
}

export async function streamAnthropicChat(
  instance: ProviderInstance,
  request: ProviderChatRequest,
  emit: Emit,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal
): Promise<ProviderStreamResult> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const cancelReader = (): void => cancelProviderStreamReader(reader)
  try {
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    const response = await fetchImpl(`${instance.baseUrl}/messages`, {
      method: 'POST',
      headers: headers(instance, request),
      signal,
      body: JSON.stringify(body(request, true))
    })
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        retryAfter: retryAfter(response),
        error: await responseError(response)
      }
    }
    reader = response.body?.getReader()
    if (!reader) return { ok: false, error: 'Anthropic returned no response body' }
    signal?.addEventListener('abort', cancelReader, { once: true })
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    const decoder = new TextDecoder()
    const toolBlocks = new Map<number, { id: string; name: string; json: string }>()
    const toolPreviews = new ToolCallPreviews()
    const thinkingBlocks = new Map<number, ProviderThinkingBlock>()
    let buffer = ''
    let promptTokens: number | undefined
    let completionTokens: number | undefined
    let finishReason = 'end_turn'
    let generationId: string | undefined
    let streamError: string | undefined
    let streamErrorStatus: number | undefined
    let terminal = false

    const consume = (line: string): void => {
      if (signal?.aborted || terminal || streamError) return
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) return
      let event: AnthropicStreamEvent
      try {
        event = JSON.parse(trimmed.slice(5).trim()) as AnthropicStreamEvent
      } catch {
        // Ignore malformed events, not exceptions from the subscriber.
        return
      }
      if (!event || typeof event !== 'object') return
      switch (event.type) {
        case 'message_start':
          generationId = event.message?.id
          promptTokens = event.message?.usage?.input_tokens
          completionTokens = event.message?.usage?.output_tokens
          break
        case 'content_block_start':
          if (event.content_block?.type === 'tool_use') {
            const tool = {
              id: event.content_block.id || '',
              name: event.content_block.name || '',
              json: Object.keys(event.content_block.input || {}).length
                ? JSON.stringify(event.content_block.input)
                : ''
            }
            toolBlocks.set(event.index, tool)
            const previewArguments =
              toolPreviews.next(event.index, tool.name, tool.json) ??
              previewToolCallArguments(tool.json)
            emit({
              message: {
                tool_calls: [
                  {
                    id: tool.id,
                    index: event.index,
                    type: 'function',
                    function: { name: tool.name, arguments: previewArguments }
                  }
                ]
              },
              done: false
            })
          } else if (event.content_block?.type === 'thinking') {
            thinkingBlocks.set(event.index, {
              type: 'thinking',
              thinking: event.content_block.thinking || '',
              signature: event.content_block.signature || ''
            })
          } else if (event.content_block?.type === 'redacted_thinking') {
            thinkingBlocks.set(event.index, {
              type: 'redacted_thinking',
              data: event.content_block.data || ''
            })
          } else if (event.content_block?.type === 'text' && event.content_block.text) {
            emit({ message: { content: event.content_block.text }, done: false })
          }
          break
        case 'content_block_delta':
          if (event.delta?.type === 'text_delta' && event.delta.text) {
            emit({ message: { content: event.delta.text }, done: false })
          } else if (event.delta?.type === 'thinking_delta' && event.delta.thinking) {
            emit({ message: { thinking: event.delta.thinking }, done: false })
            const block = thinkingBlocks.get(event.index)
            if (block?.type === 'thinking') block.thinking += event.delta.thinking
          } else if (event.delta?.type === 'signature_delta' && event.delta.signature) {
            const block = thinkingBlocks.get(event.index)
            if (block?.type === 'thinking') block.signature += event.delta.signature
          } else if (event.delta?.type === 'input_json_delta') {
            const tool = toolBlocks.get(event.index)
            if (tool) {
              tool.json += event.delta.partial_json || ''
              const previewArguments = toolPreviews.next(event.index, tool.name, tool.json)
              if (previewArguments) {
                emit({
                  message: {
                    tool_calls: [
                      {
                        id: tool.id,
                        index: event.index,
                        type: 'function',
                        function: { name: tool.name, arguments: previewArguments }
                      }
                    ]
                  },
                  done: false
                })
              }
            }
          }
          break
        case 'content_block_stop': {
          const thinking = thinkingBlocks.get(event.index)
          if (thinking) {
            emit({ message: { thinking_blocks: [thinking] }, done: false })
            thinkingBlocks.delete(event.index)
          }
          const tool = toolBlocks.get(event.index)
          if (tool) {
            const normalized = normalizeCompletedToolInput(tool.json)
            const args =
              typeof normalized.arguments === 'string'
                ? (JSON.parse(normalized.arguments) as Record<string, unknown>)
                : normalized.arguments
            const call = {
              id: tool.id,
              index: event.index,
              type: 'function',
              function: { name: tool.name, arguments: args }
            }
            emit({ message: { tool_calls: [call], closed_tool_calls: [call] }, done: false })
            toolBlocks.delete(event.index)
            toolPreviews.forget(event.index)
          }
          break
        }
        case 'message_delta':
          finishReason = event.delta?.stop_reason || finishReason
          completionTokens = event.usage?.output_tokens ?? completionTokens
          break
        case 'message_stop':
          // A message terminator cannot finalize missing block-stop events.
          // Otherwise a preview or unfinished signature could be treated as final.
          if (toolBlocks.size || thinkingBlocks.size) {
            streamError = 'Anthropic stream ended with unfinished content blocks'
          }
          terminal = true
          break
        case 'error':
          streamError = event.error?.message || event.error?.type || 'Anthropic stream failed'
          streamErrorStatus = STREAM_ERROR_STATUS[event.error?.type ?? '']
          break
      }
    }
    while (!terminal && !streamError && !signal?.aborted) {
      const { done, value } = await reader.read()
      if (signal?.aborted) return { ok: false, error: 'aborted' }
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() || ''
      lines.forEach(consume)
    }
    buffer += decoder.decode()
    if (buffer) consume(buffer)
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    if (streamError) {
      emit({ done: true, done_reason: 'error', error: streamError })
      return {
        ok: false,
        error: streamError,
        ...(streamErrorStatus ? { status: streamErrorStatus } : {})
      }
    }
    if (!terminal) return { ok: false, error: 'Anthropic stream ended before its terminal event' }
    emit({
      done: true,
      done_reason: finishReason,
      prompt_eval_count: promptTokens,
      eval_count: completionTokens
    })
    if (signal?.aborted) return { ok: false, error: 'aborted' }
    return { ok: true, generationId }
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
      return { ok: false, error: 'aborted' }
    return {
      ok: false,
      error:
        providerConnectionFailureMessage(error, instance.baseUrl) ??
        (error instanceof Error ? error.message : 'Anthropic stream failed')
    }
  } finally {
    signal?.removeEventListener('abort', cancelReader)
    releaseProviderStreamReader(reader)
  }
}

function normalizeBlocks(blocks: AnthropicBlock[]): ProviderCompletionResult['data'] {
  const toolCalls = blocks
    .filter((block) => block.type === 'tool_use')
    .map((block) => ({
      id: block.id,
      type: 'function',
      function: { name: block.name || '', arguments: block.input || {} }
    }))
  const thinkingBlocks = blocks
    .filter((block) => block.type === 'thinking' || block.type === 'redacted_thinking')
    .map(
      (block): ProviderThinkingBlock =>
        block.type === 'redacted_thinking'
          ? { type: 'redacted_thinking', data: block.data || '' }
          : {
              type: 'thinking',
              thinking: block.thinking || '',
              signature: block.signature || ''
            }
    )
  return {
    message: {
      role: 'assistant',
      content: blocks
        .filter((block) => block.type === 'text')
        .map((block) => block.text || '')
        .join(''),
      thinking:
        blocks
          .filter((block) => block.type === 'thinking')
          .map((block) => block.thinking || '')
          .join('') || undefined,
      thinking_blocks: thinkingBlocks.length ? thinkingBlocks : undefined,
      tool_calls: toolCalls.length ? toolCalls : null
    },
    promptTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    finishReason: 'end_turn'
  }
}

export async function completeAnthropicChat(
  instance: ProviderInstance,
  request: ProviderChatRequest,
  fetchImpl: FetchImplementation = fetch,
  signal?: AbortSignal
): Promise<ProviderCompletionResult> {
  try {
    const response = await fetchImpl(`${instance.baseUrl}/messages`, {
      method: 'POST',
      headers: headers(instance, request),
      signal,
      body: JSON.stringify(body(request, false))
    })
    if (!response.ok) {
      return { ok: false, status: response.status, error: await responseError(response) }
    }
    const data = (await response.json()) as {
      content?: AnthropicBlock[]
      usage?: { input_tokens?: number; output_tokens?: number }
      stop_reason?: string
    }
    const normalized = normalizeBlocks(data.content || [])!
    normalized.promptTokens = data.usage?.input_tokens || 0
    normalized.completionTokens = data.usage?.output_tokens || 0
    normalized.finishReason = data.stop_reason || 'end_turn'
    return { ok: true, data: normalized }
  } catch (error) {
    return {
      ok: false,
      error:
        providerConnectionFailureMessage(error, instance.baseUrl) ??
        (error instanceof Error ? error.message : 'Anthropic completion failed')
    }
  }
}

interface AnthropicCatalogModel {
  id: string
  display_name?: string
  lifecycle?: 'active' | 'deprecated' | 'retired'
  max_input_tokens?: number | null
  max_tokens?: number | null
  capabilities?: {
    image_input?: { supported?: boolean }
    pdf_input?: { supported?: boolean }
    /** `types` says which of adaptive, budgeted and disabled thinking the model takes. */
    thinking?: { supported?: boolean; types?: Record<string, { supported?: boolean }> }
    /** One entry per effort level, each `{ supported }`. */
    effort?: Record<string, unknown>
  } | null
}

/** One Models API entry, with the limits and capabilities the API reports for it. */
export function normalizeAnthropicModel(model: AnthropicCatalogModel): ProviderInstanceModel {
  const capabilities = model.capabilities
  const reported = {
    contextLength: positiveInteger(model.max_input_tokens),
    outputTokenLimit: positiveInteger(model.max_tokens),
    supportsVision: boolean(capabilities?.image_input?.supported),
    supportsPdfInput: boolean(capabilities?.pdf_input?.supported),
    supportsReasoning: boolean(capabilities?.thinking?.supported)
  }
  const reasoning = anthropicReasoning(capabilities)
  const normalized: ProviderInstanceModel = {
    id: model.id,
    name: model.display_name || model.id,
    enabled: false,
    ...reported,
    reasoningLevels: reasoning.reasoningLevels,
    // Every model the Messages API serves takes tools.
    supportsTools: true
  }
  return {
    ...normalized,
    metadataSource: Object.values(reported).some((value) => value !== undefined)
      ? 'provider'
      : 'unknown'
  }
}

export async function discoverAnthropicModels(
  instance: ProviderInstance,
  fetchImpl: FetchImplementation = fetch
): Promise<{ ok: boolean; models?: ProviderInstanceModel[]; error?: string; status?: number }> {
  try {
    const listed: AnthropicCatalogModel[] = []
    let after: string | undefined
    // The list is paged; a bounded number of pages keeps a misbehaving server from looping.
    for (let page = 0; page < 10; page += 1) {
      const query = new URLSearchParams({ limit: '1000' })
      if (after) query.set('after_id', after)
      const response = await fetchImpl(`${instance.baseUrl}/models?${query}`, {
        headers: headers(instance)
      })
      if (!response.ok) {
        return { ok: false, status: response.status, error: await responseError(response) }
      }
      const data = (await response.json()) as {
        data?: AnthropicCatalogModel[]
        has_more?: boolean
        last_id?: string | null
      }
      listed.push(...(data.data || []))
      if (!data.has_more || !data.last_id) break
      after = data.last_id
    }
    const configured = new Map(instance.models.map((model) => [model.id, model]))
    const models = listed
      .filter((model) => typeof model.id === 'string' && model.lifecycle !== 'retired')
      .map((model) =>
        applyProviderModelOverrides(normalizeAnthropicModel(model), configured.get(model.id))
      )
      .sort((left, right) => left.id.localeCompare(right.id))
    return { ok: true, models }
  } catch (error) {
    return {
      ok: false,
      error:
        providerConnectionFailureMessage(error, instance.baseUrl) ??
        (error instanceof Error ? error.message : 'Anthropic discovery failed')
    }
  }
}
