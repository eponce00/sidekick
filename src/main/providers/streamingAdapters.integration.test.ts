import { describe, expect, it, vi } from 'vitest'
import type { ProviderChatRequest, ProviderStreamChunk } from '../../shared/providerRuntime'
import type { ProviderInstance } from '../../shared/settings'
import { streamOpenAICompatibleChat } from './openAIStreamingClient'
import { completeAnthropicChat, streamAnthropicChat, toAnthropicMessages } from './anthropicClient'
import { completeOllamaChat, streamOllamaChat, toOllamaMessages } from './ollamaClient'
import { completeOpenAICompatibleChat } from './openAICompatibleClient'
import { toOpenAICompatibleMessages } from './providerRuntime'
import { readIncompleteToolInputError } from '../../shared/toolCalls'

function streamingResponse(chunks: string[], init: ResponseInit = { status: 200 }): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      }
    }),
    init
  )
}

const request: ProviderChatRequest = {
  target: {
    providerInstanceId: 'fixture',
    providerKind: 'openai-compatible',
    model: 'fixture-model',
    contextLength: 32_768
  },
  messages: [{ role: 'user', content: 'Use the lookup tool.' }],
  tools: [
    {
      type: 'function',
      function: {
        name: 'lookup',
        description: 'Look up a value',
        parameters: { type: 'object', properties: { query: { type: 'string' } } }
      }
    }
  ],
  maxOutputTokens: 4_096,
  thinkingEnabled: true,
  purpose: 'conversation'
}

const anthropicInstance: ProviderInstance = {
  id: 'anthropic',
  name: 'Anthropic',
  type: 'anthropic',
  enabled: true,
  baseUrl: 'https://api.anthropic.test/v1',
  apiKey: 'hidden',
  modelSource: 'discover',
  models: []
}
const ollamaInstance: ProviderInstance = {
  id: 'ollama',
  name: 'Ollama',
  type: 'ollama',
  enabled: true,
  baseUrl: 'http://localhost:11434',
  modelSource: 'discover',
  models: []
}

function text(chunks: ProviderStreamChunk[], key: 'content' | 'thinking'): string {
  return chunks.map((chunk) => chunk.message?.[key] || '').join('')
}

describe('provider streaming adapters', () => {
  it('names the server and keeps the network cause when a stream cannot connect', async () => {
    const cause = Object.assign(new Error('connect timed out'), {
      code: 'UND_ERR_CONNECT_TIMEOUT'
    })
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed', { cause })
    }) as unknown as typeof fetch

    await expect(
      streamOpenAICompatibleChat('https://provider.test/v1', {}, {}, () => undefined, fetchImpl)
    ).resolves.toEqual({
      ok: false,
      error:
        'Could not reach the model server at provider.test. Check that it is running. (UND_ERR_CONNECT_TIMEOUT)'
    })
  })

  it.each([
    'data: {"choices":[{"delta":{"content":"complete"},"finish_reason":"stop"}]}\ndata: [DONE]\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"lookup","arguments":"{"}}]}}]}\ndata: {"error":{"message":"Unterminated string"}}\n'
  ])('preserves OpenAI cancellation from the terminal subscriber', async (data) => {
    const controller = new AbortController()
    const source = streamingResponse([data])
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      (chunk) => {
        if (chunk.done) controller.abort()
      },
      vi.fn(async () => source) as unknown as typeof fetch,
      controller.signal
    )
    expect(result).toEqual({ ok: false, error: 'aborted' })
  })
  it.each([
    {},
    { content: 'partial answer' },
    {
      tool_calls: [
        {
          index: 0,
          id: 'incomplete-turn',
          function: { name: 'lookup', arguments: '{"query":"complete-looking"}' }
        }
      ]
    }
  ])('fails closed on EOF without a protocol terminal: %j', async (delta) => {
    const response = streamingResponse([`data: ${JSON.stringify({ choices: [{ delta }] })}\n`])
    const chunks: ProviderStreamChunk[] = []
    const fetchImpl = vi.fn(async () => response) as unknown as typeof fetch
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      fetchImpl
    )
    expect(result).toEqual({ ok: false, error: 'Provider stream ended before completion' })
    expect(chunks.filter((chunk) => chunk.done)).toEqual([
      { done: true, done_reason: 'error', error: 'Provider stream ended before completion' }
    ])
    expect(
      chunks
        .flatMap((chunk) => chunk.message?.tool_calls ?? [])
        .some((call) => typeof call.function.arguments === 'string')
    ).toBe(false)
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('accepts explicit finish reason plus EOF and retains subsequent usage', async () => {
    const response = streamingResponse([
      'data: {"choices":[{"delta":{"reasoning_content":"retained reasoning","tool_calls":[{"index":0,"id":"exact-call","function":{"name":"lookup","arguments":"{\\"query\\":\\"exact\\"}"}}]},"finish_reason":"tool_calls"}]}\n',
      'data: {"choices":[],"usage":{"prompt_tokens":17,"completion_tokens":9,"prompt_tokens_details":{"cached_tokens":4}}}\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    )
    expect(result.ok).toBe(true)
    expect(chunks.at(-1)).toMatchObject({
      done: true,
      done_reason: 'tool_calls',
      prompt_eval_count: 17,
      eval_count: 9,
      cached_prompt_tokens: 4
    })
  })

  it.each([
    '<tool_call>\n{"name": "lookup", "arguments": {"query": "42"}}\n</tool_call>',
    '<tool_call>\n<function=lookup>\n<parameter=query>\n42\n</parameter>\n</function>\n</tool_call>'
  ])('makes a tool call a local model wrote into its reply: %j', async (written) => {
    // Split mid-tag, as a server streams it.
    const frames = ['Checking.', written.slice(0, 7), written.slice(7)].map(
      (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n`
    )
    const chunks: ProviderStreamChunk[] = []
    await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () =>
        streamingResponse([...frames, 'data: {"choices":[{"finish_reason":"stop"}]}\n'])
      ) as unknown as typeof fetch
    )
    expect(text(chunks, 'content')).toBe('Checking.')
    expect(chunks.flatMap((chunk) => chunk.message?.tool_calls ?? [])).toMatchObject([
      { function: { name: 'lookup', arguments: { query: '42' } } }
    ])
  })

  it.each([
    '<tool>{"name":"lookup","arguments":{"query":"42"}}</tool>',
    '<tool name="lookup">{"query":"42"}</tool>',
    '<tool><name>lookup</name><arguments>{"query":"42"}</arguments></tool>',
    '<tool><function=lookup><parameter=query>42</parameter></function></tool>'
  ])('recovers an offered standalone call split across tokens: %s', async (written) => {
    const content = ' \n' + written + '\n'
    const parts = [...content].map((content) => ({ content }))
    const openAI: ProviderStreamChunk[] = []
    const ollama: ProviderStreamChunk[] = []
    await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => openAI.push(chunk),
      async () =>
        streamingResponse([
          ...parts.map((delta) => 'data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n'),
          'data: [DONE]\n'
        ])
    )
    await streamOllamaChat(
      ollamaInstance,
      request,
      (chunk) => ollama.push(chunk),
      async () =>
        streamingResponse([
          ...parts.map((message) => JSON.stringify({ message }) + '\n'),
          '{"done":true}\n'
        ])
    )
    for (const chunks of [openAI, ollama]) {
      expect(text(chunks, 'content')).toBe('')
      expect(chunks.flatMap((chunk) => chunk.message?.tool_calls ?? [])).toMatchObject([
        { id: expect.any(String), function: { name: 'lookup', arguments: { query: '42' } } }
      ])
      expect(chunks.at(-1)?.done).toBe(true)
    }
  })

  it('uses the same fallback for non-streaming completions', async () => {
    const message = { content: '<tool>{"name":"lookup","input":{"query":"42"}}</tool>' }
    const openAI = await completeOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      async () => Response.json({ choices: [{ message }] })
    )
    const ollama = await completeOllamaChat(ollamaInstance, request, async () =>
      Response.json({ message })
    )
    expect(openAI.data?.message).toMatchObject({
      content: '',
      tool_calls: [{ function: { name: 'lookup', arguments: '{"query":"42"}' } }]
    })
    expect(ollama.data?.message).toMatchObject({
      content: '',
      tool_calls: [{ function: { name: 'lookup', arguments: { query: '42' } } }]
    })
  })

  it('runs a call once when the stream has native calls and the reply also wrote it out', async () => {
    const written = '<tool_call>{"name": "lookup", "arguments": {"query": "42"}}</tool_call>'
    const reply = `Looking it up. ${written} Then I will summarize.`
    const nativeArguments = JSON.stringify({ query: '42' })
    const chunks: ProviderStreamChunk[] = []
    await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () =>
        streamingResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'lookup', arguments: nativeArguments } }] } }] })}\n`,
          'data: {"choices":[{"finish_reason":"tool_calls"}]}\n'
        ])
      ) as unknown as typeof fetch
    )
    const ids = chunks.flatMap((chunk) => chunk.message?.tool_calls ?? []).map((call) => call.id)
    expect(new Set(ids)).toEqual(new Set(['c1']))
    expect(text(chunks, 'content')).toBe(reply)
  })

  it('leaves a quoted tool call in the reply when it names a tool the request did not offer', async () => {
    const quoted = '<tool_call>{"name": "shell", "arguments": {"command": "ls"}}</tool_call>'
    const chunks: ProviderStreamChunk[] = []
    await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () =>
        streamingResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: quoted } }] })}\n`,
          'data: {"choices":[{"finish_reason":"stop"}]}\n'
        ])
      ) as unknown as typeof fetch
    )
    expect(text(chunks, 'content')).toBe(quoted)
    expect(chunks.flatMap((chunk) => chunk.message?.tool_calls ?? [])).toEqual([])
  })

  it('keeps the HTTP status a gateway names for an error inside the stream', async () => {
    // LiteLLM reports an upstream failure after it has answered 200, with the status as its code.
    const stream = (frame: string) =>
      streamOpenAICompatibleChat(
        'https://provider.test/v1',
        {},
        {},
        () => undefined,
        vi.fn(async () =>
          streamingResponse([
            `data: ${frame}

`
          ])
        ) as unknown as typeof fetch
      )

    expect(
      await stream(
        '{"error":{"message":"litellm.InternalServerError: Connection error.","type":null,"param":null,"code":"500"}}'
      )
    ).toEqual({
      ok: false,
      error: 'litellm.InternalServerError: Connection error.',
      status: 500
    })
    // OpenAI names error kinds, not statuses, in the same field.
    expect(await stream('{"error":{"message":"Bad key","code":"invalid_api_key"}}')).toEqual({
      ok: false,
      error: 'Bad key',
      code: 'invalid_api_key'
    })
  })

  it('terminates on an error frame without waiting for EOF or starting fallback', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const cancel = vi.fn()
    const response = new Response(
      new ReadableStream({
        start(value) {
          controller = value
          value.enqueue(
            new TextEncoder().encode(
              'data: {"error":{"message":"provider capacity unavailable"}}\n\n'
            )
          )
        },
        cancel
      })
    )
    const chunks: ProviderStreamChunk[] = []
    const fetchImpl = vi.fn(async () => response) as unknown as typeof fetch
    let result: unknown
    const running = streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      fetchImpl
    ).then((value) => {
      result = value
    })
    try {
      await vi.waitFor(
        () => expect(result).toEqual({ ok: false, error: 'provider capacity unavailable' }),
        { timeout: 300 }
      )
      expect(chunks).toEqual([
        { done: true, done_reason: 'error', error: 'provider capacity unavailable' }
      ])
      expect(fetchImpl).toHaveBeenCalledOnce()
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      if (response.body?.locked) controller.close()
      await running
    }
  })

  it('returns a consumer failure rather than swallowing it as malformed SSE', async () => {
    const response = streamingResponse([
      'data: {"choices":[{"delta":{"content":"answer"}}]}\ndata: [DONE]\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    let rejected = false
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      (chunk) => {
        chunks.push(chunk)
        if (chunk.message?.content && !rejected) {
          rejected = true
          throw new Error('durable consumer failed')
        }
      },
      vi.fn(async () => response) as unknown as typeof fetch
    )
    expect(result).toEqual({ ok: false, error: 'durable consumer failed' })
    expect(chunks).toHaveLength(1)
    expect(chunks.some((chunk) => chunk.done)).toBe(false)
    expect(response.body?.locked).toBe(false)
  })

  it.each([false, true])(
    'keeps the original stream result when cleanup throws (read failure=%s)',
    async (readFailure) => {
      const reader = {
        read: vi.fn(async () => {
          if (readFailure) throw new Error('original read failure')
          return {
            done: false,
            value: new TextEncoder().encode(
              'data: {"choices":[{"delta":{"content":"answer"}}]}\ndata: [DONE]\n'
            )
          }
        }),
        cancel: vi.fn(() => {
          throw new Error('cleanup cancel failed')
        }),
        releaseLock: vi.fn(() => {
          throw new Error('cleanup release failed')
        })
      }
      const response = new Response()
      Object.defineProperty(response, 'body', { value: { getReader: () => reader } })
      const result = await streamOpenAICompatibleChat(
        'https://provider.test/v1',
        {},
        {},
        vi.fn(),
        vi.fn(async () => response) as unknown as typeof fetch
      )
      expect(result).toEqual(
        readFailure
          ? { ok: false, error: 'original read failure' }
          : { ok: true, generationId: undefined }
      )
      expect(reader.cancel).toHaveBeenCalledOnce()
      expect(reader.releaseLock).toHaveBeenCalledOnce()
    }
  )

  it('retains the malformed JSON line policy without suppressing later valid chunks', async () => {
    const response = streamingResponse([
      'data: {malformed}\ndata: {"choices":[{"delta":{"content":"answer"}}]}\ndata: [DONE]\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    )
    expect(result.ok).toBe(true)
    expect(text(chunks, 'content')).toBe('answer')
  })

  it('finishes at the OpenAI DONE marker even when the SSE connection stays open', async () => {
    const cancel = vi.fn()
    let streamController!: ReadableStreamDefaultController<Uint8Array>
    const response = new Response(
      new ReadableStream({
        start(controller) {
          streamController = controller
          controller.enqueue(
            new TextEncoder().encode(
              'data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\ndata: {"choices":[{"delta":{"content":"must-not-appear"}}]}\n\n'
            )
          )
        },
        cancel
      })
    )
    const chunks: ProviderStreamChunk[] = []
    let outcome: unknown
    const running = streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    ).then((result) => {
      outcome = result
    })
    try {
      await vi.waitFor(() => expect(outcome).toEqual({ ok: true, generationId: undefined }), {
        timeout: 300
      })
      await running
      expect(text(chunks, 'content')).toBe('Answer')
      expect(chunks.filter((chunk) => chunk.done)).toHaveLength(1)
      expect(cancel).toHaveBeenCalledOnce()
      expect(response.body?.locked).toBe(false)
    } finally {
      // Only the unfixed implementation remains locked; don't leave a test read pending.
      if (response.body?.locked) streamController.close()
      await running
    }
  })

  it('honors cancellation triggered by a content subscriber before processing buffered events', async () => {
    const controller = new AbortController()
    const chunks: ProviderStreamChunk[] = []
    const response = streamingResponse([
      'data: {"choices":[{"delta":{"content":"first"}}]}\n',
      'data: {"choices":[{"delta":{"content":"after-cancel"}}]}\ndata: [DONE]\n'
    ])
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      (chunk) => {
        chunks.push(chunk)
        if (chunk.message?.content) controller.abort()
      },
      vi.fn(async () => response) as unknown as typeof fetch,
      controller.signal
    )
    expect(result).toEqual({ ok: false, error: 'aborted' })
    expect(text(chunks, 'content')).toBe('first')
    expect(chunks.some((chunk) => chunk.done)).toBe(false)
    expect(response.body?.locked).toBe(false)
  })

  it('does not emit content or tools after cancellation within a combined reasoning delta', async () => {
    const controller = new AbortController()
    const chunks: ProviderStreamChunk[] = []
    const response = streamingResponse([
      'data: {"choices":[{"delta":{"reasoning_content":"reason","content":"after-cancel","tool_calls":[{"index":0,"id":"c1","function":{"name":"lookup","arguments":"{}"}}]}}]}\ndata: [DONE]\n'
    ])
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      (chunk) => {
        chunks.push(chunk)
        controller.abort()
      },
      vi.fn(async () => response) as unknown as typeof fetch,
      controller.signal
    )
    expect(result).toEqual({ ok: false, error: 'aborted' })
    expect(chunks).toEqual([{ message: { thinking: 'reason' }, done: false }])
  })

  it('cancels a pending SSE read without awaiting hung cleanup or starting an empty-stream fallback', async () => {
    const controller = new AbortController()
    let rejectCleanup!: (reason: Error) => void
    const cancel = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectCleanup = reject
        })
    )
    const response = new Response(new ReadableStream({ cancel }))
    const fetchImpl = vi.fn(async () => response) as unknown as typeof fetch
    const emit = vi.fn()
    const running = streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { tools: request.tools },
      {},
      emit,
      fetchImpl,
      controller.signal
    )
    await vi.waitFor(() => expect(response.body?.locked).toBe(true))
    controller.abort()
    expect(await running).toEqual({ ok: false, error: 'aborted' })
    expect(cancel).toHaveBeenCalledOnce()
    expect(response.body?.locked).toBe(false)
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(emit).not.toHaveBeenCalled()
    rejectCleanup(new Error('late cleanup failure'))
    await new Promise((resolve) => setImmediate(resolve))
  })

  it('does not dispatch an already cancelled request', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchImpl = vi.fn()
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      vi.fn(),
      fetchImpl as unknown as typeof fetch,
      controller.signal
    )
    expect(result).toEqual({ ok: false, error: 'aborted' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('normalizes fragmented OpenAI SSE reasoning, think tags, tools, usage, and ids', async () => {
    const response = streamingResponse([
      'data: {"id":"gen-1","model":"reported-model","choices":[{"delta":{"reasoning_content":"reason "}}]}\n',
      'data: {"choices":[{"delta":{"content":"<thi"}}]}\n',
      'data: {"choices":[{"delta":{"content":"nk>plan</th"}}]}\n',
      'data: {"choices":[{"delta":{"content":"ink>Answer"}}]}\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"lookup","arguments":"{\\"query\\":"}}]}}]}\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"cuba\\"}"}}]},"finish_reason":"tool_calls"}]}\n',
      'data: {"choices":[],"usage":{"prompt_tokens":21,"completion_tokens":8,"prompt_tokens_details":{"cached_tokens":13}}}\n',
      'data: [DONE]\n'
    ])
    const fetchImpl = vi.fn(async () => response) as unknown as typeof fetch
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { model: 'fixture-model', messages: request.messages },
      { Authorization: 'Bearer hidden' },
      (chunk) => chunks.push(chunk),
      fetchImpl
    )

    expect(result).toEqual({ ok: true, generationId: 'gen-1' })
    expect(text(chunks, 'thinking')).toBe('reason plan')
    expect(text(chunks, 'content')).toBe('Answer')
    const streamedCalls = chunks.flatMap((chunk) => chunk.message?.tool_calls || [])
    expect(streamedCalls[0]).toMatchObject({
      id: 'call-1',
      function: { name: 'lookup', arguments: {} }
    })
    expect(streamedCalls.at(-1)).toMatchObject({
      id: 'call-1',
      function: { name: 'lookup', arguments: '{"query":"cuba"}' }
    })
    expect(chunks.at(-1)).toMatchObject({
      done: true,
      done_reason: 'tool_calls',
      prompt_eval_count: 21,
      cached_prompt_tokens: 13,
      reported_model: 'reported-model',
      eval_count: 8
    })
  })

  it('returns retry metadata for an OpenAI-compatible HTTP failure', async () => {
    const fetchImpl = vi.fn(async () =>
      streamingResponse(['{"error":{"message":"slow down"}}'], {
        status: 429,
        headers: { 'Retry-After': '7', 'Content-Type': 'application/json' }
      })
    ) as unknown as typeof fetch
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      {},
      {},
      vi.fn(),
      fetchImpl
    )
    expect(result).toEqual({ ok: false, error: 'slow down', status: 429, retryAfter: 7 })
  })

  it('turns a truncated streamed tool payload into a safe recoverable tool result', async () => {
    const response = streamingResponse([
      'data: {"id":"gen-broken","choices":[{"delta":{"tool_calls":[{"index":0,"id":"write-1","type":"function","function":{"name":"write","arguments":"{\\"file_path\\":\\"src/app.ts\\",\\"content\\":\\"export"}}]}}]}\n',
      'data: {"error":{"message":"Unterminated string starting at: line 1 column 93"}}\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { model: 'fixture-model', messages: request.messages, tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    )

    expect(result).toEqual({ ok: true, generationId: 'gen-broken' })
    const recovered = chunks.flatMap((chunk) => chunk.message?.tool_calls || []).at(-1)
    expect(recovered).toMatchObject({
      id: 'write-1',
      function: { name: 'write' }
    })
    expect(readIncompleteToolInputError(recovered?.function.arguments)).toContain(
      'tool was not executed'
    )
    expect(chunks.at(-1)).toMatchObject({ done: true, done_reason: 'tool_calls' })
  })

  it('reports each streamed call once, whole, as soon as the model starts the next one', async () => {
    // The kernel compares whole calls while a reply streams, to stop one that writes the same
    // call over and over; the previews carry only a few fields.
    const call = (index: number, part: string): string =>
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index,
                  ...(part.startsWith('{') ? { id: `click-${index}`, type: 'function' } : {}),
                  function: {
                    ...(part.startsWith('{') ? { name: 'browser_click' } : {}),
                    arguments: part
                  }
                }
              ]
            }
          }
        ]
      })}\n`
    const response = streamingResponse([
      call(0, '{"ref":'),
      call(0, '"e12"}'),
      call(1, '{"ref":"e12"}'),
      call(2, '{"ref":"e1'),
      'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\ndata: [DONE]\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    await streamOpenAICompatibleChat(
      'https://provider.test/v1',
      { model: 'fixture-model', messages: request.messages, tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    )

    const closed = chunks.flatMap((chunk) => chunk.message?.closed_tool_calls ?? [])
    expect(closed).toEqual([
      expect.objectContaining({
        id: 'click-0',
        index: 0,
        function: { name: 'browser_click', arguments: '{"ref":"e12"}' }
      }),
      expect.objectContaining({
        id: 'click-1',
        index: 1,
        function: { name: 'browser_click', arguments: '{"ref":"e12"}' }
      })
    ])
    // The call the reply was still writing is not reported as finished.
    expect(closed.some((entry) => entry.id === 'click-2')).toBe(false)
  })

  it('closes a call only once its arguments are whole, and reads calls sent without an index', async () => {
    const delta = (call: Record<string, unknown>): string =>
      `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] })}\n`
    const read = async (calls: Record<string, unknown>[]): Promise<ProviderStreamChunk[]> => {
      const chunks: ProviderStreamChunk[] = []
      const response = streamingResponse([
        ...calls.map(delta),
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\ndata: [DONE]\n'
      ])
      await streamOpenAICompatibleChat(
        'https://provider.test/v1',
        { model: 'fixture-model', messages: request.messages, tools: request.tools },
        {},
        (chunk) => chunks.push(chunk),
        vi.fn(async () => response) as unknown as typeof fetch
      )
      return chunks
    }
    const named = (name: string, args: string) => ({ name, arguments: args })
    // Every call's header before any arguments, and the name repeated in every delta.
    const headersFirst = await read([
      { index: 0, id: 'a', function: named('read', '') },
      { index: 1, id: 'b', function: named('read', '') },
      { index: 0, function: named('read', '{"path":"a.ts"}') },
      { index: 1, function: named('read', '{"path":"b.ts"}') }
    ])
    expect(headersFirst.flatMap((chunk) => chunk.message?.closed_tool_calls ?? [])).toEqual([
      expect.objectContaining({ id: 'a', function: named('read', '{"path":"a.ts"}') })
    ])
    // No index: a new id starts the next call.
    const unindexed = await read([
      { id: 'a', function: named('read', '{"path":') },
      { function: { arguments: '"a.ts"}' } },
      { id: 'b', function: named('read', '{"path":"b.ts"}') }
    ])
    for (const chunks of [headersFirst, unindexed]) {
      expect(
        chunks.filter((chunk) => chunk.message?.tool_calls).at(-1)?.message?.tool_calls
      ).toEqual([
        expect.objectContaining({ id: 'a', function: named('read', '{"path":"a.ts"}') }),
        expect.objectContaining({ id: 'b', function: named('read', '{"path":"b.ts"}') })
      ])
    }
  })

  it('recovers tool calls from a non-streaming response when a local stream is empty', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        streamingResponse([
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n',
          'data: [DONE]\n'
        ])
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'recovered-1',
                      type: 'function',
                      function: { name: 'lookup', arguments: '{"query":"cuba"}' }
                    }
                  ]
                }
              }
            ],
            usage: { prompt_tokens: 10, completion_tokens: 3 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      ) as unknown as typeof fetch
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOpenAICompatibleChat(
      'http://localhost:1234/v1',
      { model: 'local', messages: request.messages, tools: request.tools },
      {},
      (chunk) => chunks.push(chunk),
      fetchImpl
    )

    expect(result.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(chunks.flatMap((chunk) => chunk.message?.tool_calls || [])[0]).toMatchObject({
      id: 'recovered-1',
      function: { name: 'lookup', arguments: '{"query":"cuba"}' }
    })
    expect(chunks.at(-1)).toMatchObject({
      done: true,
      done_reason: 'tool_calls',
      prompt_eval_count: 10,
      eval_count: 3
    })
  })

  it('returns the fallback failure when an OpenAI-compatible tool stream is empty', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamingResponse(['data: [DONE]\n']))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'model rejected tools' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        })
      ) as unknown as typeof fetch

    const result = await streamOpenAICompatibleChat(
      'http://localhost:1234/v1',
      { model: 'local', messages: request.messages, tools: request.tools },
      {},
      vi.fn(),
      fetchImpl
    )

    expect(result).toMatchObject({ ok: false, status: 400, error: 'model rejected tools' })
  })

  it('converts images and structured tool calls to OpenAI-compatible message content', () => {
    const converted = toOpenAICompatibleMessages([
      { role: 'user', content: 'Inspect', images: ['data:image/png;base64,AAAA'] },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call-1', function: { name: 'lookup', arguments: { query: 'cuba' } } }]
      },
      { role: 'tool', content: '{"ok":true}', tool_call_id: 'call-1' }
    ])

    expect(converted[0].content).toEqual([
      { type: 'text', text: 'Inspect' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }
    ])
    expect(converted[1]).toMatchObject({
      tool_calls: [{ function: { name: 'lookup', arguments: '{"query":"cuba"}' } }]
    })
    expect(converted[2]).toMatchObject({ tool_call_id: 'call-1' })
  })

  it('keeps OpenAI tool results contiguous before a linked multimodal observation', () => {
    const converted = toOpenAICompatibleMessages([
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call-1', function: { name: 'observe', arguments: {} } },
          { id: 'call-2', function: { name: 'read', arguments: {} } }
        ]
      },
      {
        role: 'tool',
        tool_call_id: 'call-1',
        content: 'Captured viewport.',
        media: [
          {
            type: 'image',
            mimeType: 'image/png',
            name: 'viewport.png',
            source: { type: 'data_url', dataUrl: 'data:image/png;base64,AAAA' }
          }
        ]
      },
      { role: 'tool', tool_call_id: 'call-2', content: 'read output' },
      { role: 'assistant', content: 'continuing' }
    ])

    expect(converted.map(({ role }) => role)).toEqual([
      'assistant',
      'tool',
      'tool',
      'user',
      'assistant'
    ])
    expect(converted[1]).toEqual({
      role: 'tool',
      tool_call_id: 'call-1',
      content: 'Captured viewport.'
    })
    expect(converted[3].content).toEqual([
      { type: 'text', text: 'Visual output from tool call call-1:' },
      { type: 'text', text: 'viewport.png' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }
    ])
  })

  it('normalizes Anthropic thinking, text, partial tool JSON, and cumulative usage', async () => {
    const events = [
      {
        type: 'message_start',
        message: { id: 'msg-1', usage: { input_tokens: 30, output_tokens: 1 } }
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'plan' }
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'signature_delta', signature: 'signed' }
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Checking.' } },
      { type: 'content_block_stop', index: 1 },
      {
        type: 'content_block_start',
        index: 2,
        content_block: { type: 'tool_use', id: 'tool-1', name: 'lookup', input: {} }
      },
      {
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'input_json_delta', partial_json: '{"query":' }
      },
      {
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'input_json_delta', partial_json: '"cuba"}' }
      },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 12 } },
      { type: 'message_stop' }
    ]
    const response = streamingResponse([
      events
        .slice(0, 5)
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join(''),
      events
        .slice(5)
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join('')
    ])
    let postedBody: Record<string, unknown> | undefined
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      postedBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return response
    }) as unknown as typeof fetch
    const chunks: ProviderStreamChunk[] = []
    const result = await streamAnthropicChat(
      anthropicInstance,
      { ...request, target: { ...request.target, providerKind: 'anthropic' } },
      (chunk) => chunks.push(chunk),
      fetchImpl
    )

    expect(result).toEqual({ ok: true, generationId: 'msg-1' })
    expect(postedBody).toMatchObject({ stream: true, thinking: expect.any(Object) })
    expect(text(chunks, 'thinking')).toBe('plan')
    expect(chunks.flatMap((chunk) => chunk.message?.thinking_blocks || [])).toEqual([
      { type: 'thinking', thinking: 'plan', signature: 'signed' }
    ])
    expect(text(chunks, 'content')).toBe('Checking.')
    const streamedCalls = chunks.flatMap((chunk) => chunk.message?.tool_calls || [])
    expect(streamedCalls[0]).toMatchObject({
      id: 'tool-1',
      function: { name: 'lookup', arguments: {} }
    })
    expect(streamedCalls.at(-1)).toMatchObject({
      id: 'tool-1',
      function: { name: 'lookup', arguments: { query: 'cuba' } }
    })
    expect(chunks.at(-1)).toMatchObject({
      done: true,
      done_reason: 'tool_use',
      prompt_eval_count: 30,
      eval_count: 12
    })
  })

  it('gives an Anthropic overload inside a stream the status of a refused request', async () => {
    // The stream answered 200, so only the error's type says the server is busy.
    const events = [
      { type: 'message_start', message: { id: 'msg-1', usage: { input_tokens: 3 } } },
      { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }
    ]
    const response = streamingResponse([
      events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
    ])
    const result = await streamAnthropicChat(
      {
        id: 'anthropic',
        name: 'Anthropic',
        type: 'anthropic',
        enabled: true,
        baseUrl: 'https://api.anthropic.test/v1',
        apiKey: 'hidden',
        modelSource: 'discover',
        models: []
      },
      { ...request, target: { ...request.target, providerKind: 'anthropic' } },
      () => undefined,
      vi.fn(async () => response) as unknown as typeof fetch
    )

    expect(result).toEqual({ ok: false, error: 'Overloaded', status: 529 })
  })

  it('converts OpenAI-style system, image, tool-use, and tool-result messages for Anthropic', () => {
    const converted = toAnthropicMessages([
      { role: 'system', content: 'System policy' },
      { role: 'user', content: 'Look', images: ['data:image/png;base64,AAAA'] },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'tool-1', function: { name: 'lookup', arguments: { query: 'cuba' } } }]
      },
      {
        role: 'tool',
        tool_call_id: 'tool-1',
        content: '{"value":1}',
        media: [
          {
            type: 'image',
            mimeType: 'image/png',
            source: { type: 'data_url', dataUrl: 'data:image/png;base64,AAAA' }
          }
        ]
      }
    ])
    expect(converted.system).toBe('System policy')
    expect(converted.messages[0].content).toContainEqual(expect.objectContaining({ type: 'image' }))
    expect(converted.messages[1].content).toContainEqual(
      expect.objectContaining({ type: 'tool_use', id: 'tool-1' })
    )
    expect(converted.messages[2].content).toEqual([
      expect.objectContaining({
        type: 'tool_result',
        tool_use_id: 'tool-1',
        content: expect.arrayContaining([expect.objectContaining({ type: 'image' })])
      })
    ])
  })

  it('preserves signed and redacted thinking blocks in Anthropic completions', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            content: [
              { type: 'thinking', thinking: 'plan', signature: 'signed' },
              { type: 'redacted_thinking', data: 'encrypted' },
              { type: 'tool_use', id: 'tool-1', name: 'lookup', input: { query: 'cuba' } }
            ],
            stop_reason: 'tool_use',
            usage: { input_tokens: 11, output_tokens: 7 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    ) as unknown as typeof fetch

    const result = await completeAnthropicChat(
      anthropicInstance,
      { ...request, target: { ...request.target, providerKind: 'anthropic' } },
      fetchImpl
    )

    expect(result.data?.message.thinking_blocks).toEqual([
      { type: 'thinking', thinking: 'plan', signature: 'signed' },
      { type: 'redacted_thinking', data: 'encrypted' }
    ])
    expect(result.data?.message.tool_calls?.[0]).toMatchObject({ id: 'tool-1' })
  })

  it('keeps one stable ID for an Ollama call even when a written call preceded it', async () => {
    const chunks: ProviderStreamChunk[] = []
    const written = '<tool name="lookup">{"query":"42"}</tool>'
    const native = { function: { name: 'lookup', arguments: { query: '42' } } }
    await streamOllamaChat(
      ollamaInstance,
      request,
      (chunk) => chunks.push(chunk),
      async () =>
        streamingResponse([
          JSON.stringify({ message: { content: written } }) + '\n',
          JSON.stringify({ message: { tool_calls: [native] }, done: true }) + '\n'
        ])
    )
    const calls = chunks.flatMap((chunk) => chunk.message?.tool_calls ?? [])
    expect(calls).toEqual([{ ...native, id: expect.any(String) }])
    expect(chunks.flatMap((chunk) => chunk.message?.closed_tool_calls ?? [])).toEqual(calls)
  })

  it('preserves fragmented Ollama NDJSON records', async () => {
    const response = streamingResponse([
      '{"message":{"content":"hel',
      'lo"},"done":false}\n{"done":true,"prompt_eval_count":2,"eval_count":1}\n'
    ])
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOllamaChat(
      ollamaInstance,
      { ...request, target: { ...request.target, providerKind: 'ollama' } },
      (chunk) => chunks.push(chunk),
      vi.fn(async () => response) as unknown as typeof fetch
    )
    expect(result).toEqual({ ok: true })
    expect(text(chunks, 'content')).toBe('hello')
    expect(chunks.at(-1)).toMatchObject({ done: true, prompt_eval_count: 2, eval_count: 1 })
  })

  it('strips data URL prefixes and links Ollama tool images after the tool batch', () => {
    const converted = toOllamaMessages([
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'observe-1', function: { name: 'observe', arguments: {} } }]
      },
      {
        role: 'tool',
        tool_call_id: 'observe-1',
        content: 'Captured.',
        media: [
          {
            type: 'image',
            mimeType: 'image/png',
            source: { type: 'data_url', dataUrl: 'data:image/png;base64,AAAA' }
          }
        ]
      },
      { role: 'assistant', content: 'done' }
    ])

    expect(converted.map(({ role }) => role)).toEqual(['assistant', 'tool', 'user', 'assistant'])
    expect(converted[1]).not.toHaveProperty('images')
    expect(converted[2]).toMatchObject({
      role: 'user',
      content: 'Visual output from tool call observe-1',
      images: ['AAAA']
    })
  })

  it('surfaces Ollama errors delivered inside a successful NDJSON response', async () => {
    const chunks: ProviderStreamChunk[] = []
    const result = await streamOllamaChat(
      ollamaInstance,
      { ...request, target: { ...request.target, providerKind: 'ollama' } },
      (chunk) => chunks.push(chunk),
      vi.fn(async () =>
        streamingResponse(['{"error":"model unloaded"}\n'])
      ) as unknown as typeof fetch
    )

    expect(result).toEqual({ ok: false, error: 'model unloaded' })
    expect(chunks.at(-1)).toMatchObject({ done: true, done_reason: 'error' })
  })
})
