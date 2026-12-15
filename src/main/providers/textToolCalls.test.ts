import { describe, expect, it } from 'vitest'
import { createTextToolCallRouter, extractTextToolCalls, type TextToolCall } from './textToolCalls'

const tools = [{ function: { name: 'search_tools' } }]
const search = '<tool>{"name":"search_tools","arguments":{"query":"find_note"}}</tool>'

describe('standalone tool replies', () => {
  it.each([
    'For example, ' + search,
    search + ' is the syntax.',
    '`' + search + '`',
    '```xml\n' + search + '\n```',
    search.slice(0, -1),
    search + search,
    '<tool>{"name":"search_tools","arguments":null}</tool>',
    '<tool>{"name":"search_tools","arguments":[]}</tool>',
    '<tool>{"name":"search_tools","arguments":{},"input":{}}</tool>',
    '<tool><function=search_tools><parameter=query>bad</function></tool>',
    '<tool name="search_tools">bad JSON</tool>',
    '<tool>{"name":"find_note","arguments":{}}</tool>',
    '<tool>{"name":"mcp__paper__find_note","arguments":{}}</tool>'
  ])('leaves ambiguous, incomplete or unoffered markup as text: %s', (content) => {
    expect(extractTextToolCalls(content, tools)).toEqual({ content, calls: [] })
  })

  it('waits for the complete reply and defers to native calls', () => {
    const calls: TextToolCall[] = []
    let text = ''
    const router = createTextToolCallRouter(tools, (piece) => (text += piece), calls)
    router.push(search)
    expect(calls).toHaveLength(0)
    expect(text).toBe('')
    router.finish(true)
    expect(text).toBe(search)
    expect(calls).toHaveLength(0)
  })

  it.each(['`CALL`', 'Example: CALL', '> CALL', '```xml\nCALL\n```', '<think>maybe CALL</think>'])(
    'keeps a quoted or internal tool_call intact across chunks: %s',
    (sample) => {
      const content = sample.replace('CALL', search.replaceAll('tool>', 'tool_call>'))
      const calls: TextToolCall[] = []
      let text = ''
      const router = createTextToolCallRouter(tools, (piece) => (text += piece), calls)
      for (const character of content) router.push(character)
      router.finish()
      expect(text).toBe(content)
      expect(calls).toEqual([])
    }
  )

  it('preserves multiple Hermes calls after ordinary prose', () => {
    const call = search.replaceAll('tool>', 'tool_call>')
    const reply = extractTextToolCalls('Checking.' + call + call, tools)
    expect(reply.content).toBe('Checking.')
    expect(reply.calls).toHaveLength(2)
  })

  it('requires each MCP name to be offered on the current turn', () => {
    const name = 'mcp__paper_382635c9__find_note_3dce243c'
    const lookup = '<tool name="' + name + '">{"id":"42"}</tool>'
    expect(extractTextToolCalls(search, []).calls).toEqual([])
    expect(extractTextToolCalls(search, tools).calls).toEqual([
      { name: 'search_tools', arguments: { query: 'find_note' } }
    ])
    expect(extractTextToolCalls(lookup, tools).calls).toEqual([])
    expect(extractTextToolCalls(lookup, [...tools, { function: { name } }])).toEqual({
      content: '',
      calls: [{ name, arguments: { id: '42' } }]
    })
  })
})
