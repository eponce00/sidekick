// Some servers leave a model's Hermes or Qwen calls in the assistant text. Recover only
// calls for tools offered on this turn. The normal runtime still validates and authorizes them.

const OPEN = '<tool_call>'
const CLOSE = '</tool_call>'
const SHORT_OPEN = ['<tool>', '<tool name="', "<tool name='"]

export interface TextToolCall {
  name: string
  arguments: Record<string, unknown>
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

function jsonArguments(name: string, raw: unknown): TextToolCall | null {
  try {
    const args = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!args || typeof args !== 'object' || Array.isArray(args)) return null
    return { name, arguments: args as Record<string, unknown> }
  } catch {
    return null
  }
}

function parseTextToolCall(body: string, tools: unknown): TextToolCall | null {
  const text = body.trim()
  const xml = /^<function=([^>\s]+)>([\s\S]*)<\/function>$/.exec(text)
  if (xml) {
    const types = parameterTypes(tools, xml[1])
    const args: Record<string, unknown> = Object.create(null)
    let end = 0
    for (const parameter of xml[2].matchAll(/<parameter=([^>\s]+)>([\s\S]*?)<\/parameter>/g)) {
      if (xml[2].slice(end, parameter.index).trim() || Object.hasOwn(args, parameter[1]))
        return null
      args[parameter[1]] = xmlArgumentValue(parameter[2], types[parameter[1]])
      end = parameter.index + parameter[0].length
    }
    if (xml[2].slice(end).trim()) return null
    return { name: xml[1], arguments: args }
  }
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    if (typeof parsed?.name !== 'string' || !parsed.name) return null
    const fields = ['arguments', 'parameters', 'input'].filter((key) => Object.hasOwn(parsed, key))
    if (fields.length > 1 || (!fields.length && Object.keys(parsed).length !== 1)) return null
    return jsonArguments(parsed.name, fields.length ? parsed[fields[0]] : {})
  } catch {
    return null
  }
}

// A generic <tool> tag also occurs in documentation. Accept only a complete standalone
// request, never an example inside prose, a Markdown fence, or an unfinished stream.
function standaloneTool(text: string, tools: unknown): TextToolCall | null {
  const match = /^<tool(?: name=(["'])([\w.-]+)\1)?>([\s\S]*)<\/tool>$/.exec(text.trim())
  if (!match) return null
  const body = match[3].trim()
  const named = match[2]
    ? null
    : /^<name>([\w.-]+)<\/name>\s*<arguments>([\s\S]*)<\/arguments>$/.exec(body)
  const name = match[2] ?? named?.[1]
  if (!name) return parseTextToolCall(body, tools)
  return jsonArguments(name, named?.[2] ?? body)
}

/** For a corrective prompt only. A directory name is never authority to execute a call. */
export function writtenToolName(content: string): string | undefined {
  const text = content.trim()
  if (text.startsWith(OPEN) && text.endsWith(CLOSE)) {
    return parseTextToolCall(text.slice(OPEN.length, -CLOSE.length), [])?.name
  }
  return standaloneTool(text, [])?.name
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
 * Hold a generic `<tool>` until the end of the reply, or each `<tool_call>` until it closes.
 * After a call, the rest of the reply waits for `finish`, which knows whether the calls stay as text
 * (`keepWrittenCalls`, when the stream also made native calls) and so keeps the reply in order.
 */
export function createTextToolCallRouter(
  tools: unknown,
  emit: (content: string) => void,
  calls: TextToolCall[]
): { push: (content: string) => void; finish: (keepWrittenCalls?: boolean) => void } {
  let buffer = ''
  let mode: 'start' | 'standalone' | 'inline' = 'start'
  let inCall = false
  let prefix = ''
  const deferred: Array<{ text: string; call: boolean }> = []
  const out = (text: string): void => {
    prefix += text
    if (calls.length) deferred.push({ text, call: false })
    else emit(text)
  }
  const settle = (body: string, closed: boolean): void => {
    const source = `${OPEN}${body}${closed ? CLOSE : ''}`
    // The Markdown delimiters may arrive split across chunks. Never lift a call out
    // of a code sample, block quote or inline reasoning.
    const quoted =
      /["'“‘>`:]$/.test(prefix.trimEnd()) ||
      (prefix.match(/```|~~~/g)?.length ?? 0) % 2 !== 0 ||
      prefix.lastIndexOf('<think>') > prefix.lastIndexOf('</think>')
    const call = quoted ? null : parseTextToolCall(body, tools)
    if (call && isOfferedTool(tools, call.name)) {
      prefix = ''
      calls.push(call)
      deferred.push({ text: source, call: true })
    } else out(source)
  }
  const route = (final: boolean): void => {
    if (mode === 'start') {
      const start = buffer.trimStart()
      if (!final && SHORT_OPEN.some((tag) => tag.startsWith(start))) return
      mode = SHORT_OPEN.some((tag) => start.startsWith(tag)) ? 'standalone' : 'inline'
    }
    if (mode === 'standalone') {
      if (!final) return
      const call = standaloneTool(buffer, tools)
      if (call && isOfferedTool(tools, call.name)) {
        calls.push(call)
        deferred.push({ text: buffer, call: true })
      } else out(buffer)
      buffer = ''
      return
    }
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
      if (keepWrittenCalls) calls.length = 0
      for (const piece of deferred) if (keepWrittenCalls || !piece.call) emit(piece.text)
      deferred.length = 0
    }
  }
}
