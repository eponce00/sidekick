export interface ConversationExportResult {
  success: boolean
  canceled?: boolean
  error?: string
}

/** A stored message, with its JSON columns already parsed. Anything unexpected is skipped. */
export interface ConversationExportMessage {
  role: string
  content: string
  segments?: unknown
  images?: unknown
  attachments?: unknown
}

const MAX_TOOL_LINE_CHARACTERS = 200

// SideKick's own instructions to the model sit inside user messages; they are not the user's words.
const APP_POLICY_BLOCK = /<([a-z][\w-]*)\b[^>]*\btrust="app-policy"[^>]*>[\s\S]*?<\/\1>/g
const APP_POLICY_OPEN = /<[a-z][\w-]*\b[^>]*\btrust="app-policy"[^>]*>[\s\S]*$/
const HISTORICAL_CONTEXT_BLOCK = /<historical_context\b[^>]*>[\s\S]*?<\/historical_context>/g

function visibleText(text: string): string {
  return text
    .replace(APP_POLICY_BLOCK, '')
    .replace(APP_POLICY_OPEN, '')
    .replace(HISTORICAL_CONTEXT_BLOCK, '')
    .trim()
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function oneLine(text: string): string {
  const line = text
    .replace(/\s+/g, ' ')
    // A link's query string is where a token would be.
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1')
    .trim()
  return line.length > MAX_TOOL_LINE_CHARACTERS
    ? `${line.slice(0, MAX_TOOL_LINE_CHARACTERS - 1)}…`
    : line
}

/** One line for a tool call: what it did, never its input or output. */
function toolLine(tool: Record<string, unknown>): string | null {
  const presentation = record(tool.presentation)
  const title = [presentation?.title, tool.title, tool.name].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  )
  if (!title) return null
  const status = tool.status
  const outcome = status === 'error' ? ' (failed)' : status === 'denied' ? ' (denied)' : ''
  return `- ${oneLine(title)}${outcome}`
}

function attachmentNames(message: ConversationExportMessage): string[] {
  const names: string[] = []
  if (Array.isArray(message.attachments)) {
    for (const entry of message.attachments) {
      const name = record(entry)?.name
      if (typeof name === 'string' && name.trim()) names.push(oneLine(name))
    }
  }
  const images = Array.isArray(message.images) ? message.images.length : 0
  if (images) names.push(images === 1 ? '1 image' : `${images} images`)
  return names
}

function userSection(message: ConversationExportMessage): string | null {
  const parts: string[] = []
  const text = visibleText(message.content)
  if (text) parts.push(text)
  const names = attachmentNames(message)
  if (names.length) parts.push(`_Attached: ${names.join(', ')}_`)
  return parts.length ? `## You\n\n${parts.join('\n\n')}` : null
}

function assistantSection(message: ConversationExportMessage): string | null {
  const blocks: string[] = []
  let tools: string[] = []
  const flushTools = (): void => {
    if (tools.length) blocks.push(tools.join('\n'))
    tools = []
  }
  const segments = Array.isArray(message.segments) ? message.segments : []
  let sawText = false
  for (const entry of segments) {
    const segment = record(entry)
    if (!segment) continue
    if (segment.type === 'tool') {
      const tool = record(segment.tool)
      const line = tool ? toolLine(tool) : null
      if (line) tools.push(line)
    } else if (segment.type === 'text' && typeof segment.content === 'string') {
      const text = visibleText(segment.content)
      if (!text) continue
      flushTools()
      blocks.push(text)
      sawText = true
    } else if (segment.type === 'steer') {
      const steer = record(segment.steer)
      const text = typeof steer?.content === 'string' ? visibleText(steer.content) : ''
      if (!text) continue
      flushTools()
      blocks.push(`> **You added:** ${text.replace(/\n/g, '\n> ')}`)
    }
  }
  flushTools()
  if (!sawText) {
    const text = visibleText(message.content)
    if (text) blocks.push(text)
  }
  return blocks.length ? `## SideKick\n\n${blocks.join('\n\n')}` : null
}

/**
 * A chat as readable Markdown: what the user and SideKick said, in order, with each tool call as
 * one line. Reasoning, tool input and output, and SideKick's own instruction blocks stay out.
 */
export function conversationToMarkdown(
  title: string,
  messages: readonly ConversationExportMessage[],
  exportedAt: Date
): string {
  const sections: string[] = [
    `# ${oneLine(title) || 'Chat'}`,
    `_Exported from SideKick on ${exportedAt.toISOString().slice(0, 10)}._`
  ]
  for (const message of messages) {
    const section =
      message.role === 'user'
        ? userSection(message)
        : message.role === 'agent'
          ? assistantSection(message)
          : null
    if (section) sections.push(section)
  }
  return `${sections.join('\n\n')}\n`
}
