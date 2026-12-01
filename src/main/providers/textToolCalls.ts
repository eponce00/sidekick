// Local models sometimes write a tool call into their reply instead of making it, when the server
// in front of them leaves it unparsed: a Hermes-style `<tool_call>{"name": …, "arguments": …}`, or
// Qwen3-Coder's `<tool_call><function=name><parameter=key>value</parameter></function>`. Either
// becomes a real call here, so the run goes on and the reply doesn't show the markup.

const OPEN = '<tool_call>'
const CLOSE = '</tool_call>'

export interface TextToolCall {
  name: string
  arguments: Record<string, unknown>
  /** The text the model wrote, kept so a reply that is not turned into a call can show it. */
  source?: string
}

function parameterTypes(tools: unknown, name: string): Record<string, unknown> {
  if (!Array.isArray(tools)) return {}
  for (const tool of tools as Array<{ function?: { name?: unknown; parameters?: unknown } }>) {
    if (tool?.function?.name !== name) continue
    const properties = (tool.function.parameters as { properties?: unknown } | undefined)
      ?.properties
    return properties && typeof properties === 'object'
      ? (properties as Record<string, unknown>)
      : {}
  }
  return {}
}

function isOfferedTool(tools: unknown, name: string): boolean {
  return (
    Array.isArray(tools) &&
    (tools as Array<{ function?: { name?: unknown } }>).some(
      (tool) => tool?.function?.name === name
    )
  )
}

function xmlArgumentValue(raw: string, schema: unknown): unknown {
  // The value sits on its own lines between the tags.
  const value = raw.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
  if ((schema as { type?: unknown } | undefined)?.type === 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/** The call a `<tool_call>` body describes, or null when it is not one. */
export function parseTextToolCall(body: string, tools: unknown): TextToolCall | null {
  const text = body.trim()
  const xml = /^<function=([^>\s]+)>([\s\S]*?)(?:<\/function>)?$/.exec(text)
  if (xml) {
    const types = parameterTypes(tools, xml[1])
    const args: Record<string, unknown> = {}
    for (const parameter of xml[2].matchAll(/<parameter=([^>\s]+)>([\s\S]*?)<\/parameter>/g)) {
      args[parameter[1]] = xmlArgumentValue(parameter[2], types[parameter[1]])
    }
    return { name: xml[1], arguments: args }
  }
  try {
    const parsed = JSON.parse(text) as { name?: unknown; arguments?: unknown; parameters?: unknown }
    if (typeof parsed?.name !== 'string' || !parsed.name) return null
    let args = parsed.arguments ?? parsed.parameters ?? {}
    if (typeof args === 'string') args = JSON.parse(args)
    if (!args || typeof args !== 'object' || Array.isArray(args)) return null
    return { name: parsed.name, arguments: args as Record<string, unknown> }
  } catch {
    return null
  }
}

/** Finds the calls written into a whole reply and returns the reply without them. */
export function extractTextToolCalls(
  content: string,
  tools: unknown
): { content: string; calls: TextToolCall[] } {
  const calls: TextToolCall[] = []
  let kept = ''
  const router = createTextToolCallRouter(tools, (text) => (kept += text), calls)
  router.push(content)
  router.finish()
  return { content: kept.trim(), calls }
}

/** How much of the end of `value` could be the start of `marker`. */
export function suffixPrefixLength(value: string, marker: string): number {
  for (let length = Math.min(value.length, marker.length - 1); length > 0; length--) {
    if (marker.startsWith(value.slice(-length))) return length
  }
  return 0
}

/**
 * Passes streamed reply text through to `emit`, holding back each `<tool_call>` block until it
 * closes. A block that parses and names an offered tool goes into `calls`; any other is emitted as
 * the text it was, so a reply that quotes the format keeps its example. Once a call has been taken,
 * the rest of the reply waits for `finish`, which knows whether the written calls stay as text
 * (`keepWrittenCalls`, when the stream also made native calls) and so keeps the reply in order.
 */
export function createTextToolCallRouter(
  tools: unknown,
  emit: (content: string) => void,
  calls: TextToolCall[]
): { push: (content: string) => void; finish: (keepWrittenCalls?: boolean) => void } {
  let buffer = ''
  let inCall = false
  const deferred: Array<{ text: string; call: boolean }> = []
  const out = (text: string): void => {
    if (calls.length) deferred.push({ text, call: false })
    else emit(text)
  }
  const settle = (body: string, closed: boolean): void => {
    const source = `${OPEN}${body}${closed ? CLOSE : ''}`
    const call = parseTextToolCall(body, tools)
    if (call && isOfferedTool(tools, call.name)) {
      calls.push({ ...call, source })
      deferred.push({ text: source, call: true })
    } else out(source)
  }
  const route = (final: boolean): void => {
    while (buffer) {
      if (inCall) {
        const index = buffer.indexOf(CLOSE)
        if (index >= 0) {
          settle(buffer.slice(0, index), true)
          buffer = buffer.slice(index + CLOSE.length)
          inCall = false
          continue
        }
        // A model may end its turn without the closing tag.
        if (final) {
          settle(buffer, false)
          buffer = ''
        }
        return
      }
      const index = buffer.indexOf(OPEN)
      if (index >= 0) {
        if (index) out(buffer.slice(0, index))
        buffer = buffer.slice(index + OPEN.length)
        inCall = true
        continue
      }
      const retained = final ? 0 : suffixPrefixLength(buffer, OPEN)
      const content = retained ? buffer.slice(0, -retained) : buffer
      if (content) out(content)
      buffer = retained ? buffer.slice(-retained) : ''
      return
    }
    if (final && inCall) settle('', false)
  }
  return {
    push(content) {
      buffer += content
      route(false)
    },
    finish(keepWrittenCalls = false) {
      route(true)
      for (const piece of deferred) if (keepWrittenCalls || !piece.call) emit(piece.text)
      deferred.length = 0
    }
  }
}
