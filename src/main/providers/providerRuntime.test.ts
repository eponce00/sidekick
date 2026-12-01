import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProviderChatRequest } from '../../shared/providerRuntime'
import {
  discoverProviderModels,
  executeOpenAICompatibleWithReasoningFallback,
  openAIRequest
} from './providerRuntime'

vi.mock('./providerResolver', () => ({
  resolveProviderDraft: (instance: unknown) => instance,
  requireProviderApiKey: () => undefined
}))

function openRouterRequest(thinkingEnabled = false): ProviderChatRequest {
  return {
    target: { providerKind: 'openrouter', model: 'openai/gpt-oss-20b:free' },
    messages: [{ role: 'user', content: 'Hello' }],
    thinkingEnabled,
    purpose: 'conversation'
  }
}

describe('OpenRouter request compatibility', () => {
  it('represents an explicit disabled-thinking preference', () => {
    expect(openAIRequest(openRouterRequest())).toMatchObject({
      reasoning: { effort: 'none' }
    })
  })

  it('retries once without the override when a model requires reasoning', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: 'Reasoning is mandatory for this endpoint and cannot be disabled.'
      })
      .mockResolvedValueOnce({ ok: true })

    await expect(
      executeOpenAICompatibleWithReasoningFallback(openRouterRequest(), execute)
    ).resolves.toEqual({ ok: true })
    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[0][0]).toMatchObject({ reasoning: { effort: 'none' } })
    expect(execute.mock.calls[1][0]).not.toHaveProperty('reasoning')
  })

  it('does not retry unrelated provider failures', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: false, error: 'Invalid API key' })
    await executeOpenAICompatibleWithReasoningFallback(openRouterRequest(), execute)
    expect(execute).toHaveBeenCalledOnce()
  })
})

describe('llama.cpp model discovery', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists the server models with the reasoning their chat template supports', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).endsWith('/props')
          ? Response.json({ chat_template: '{% if enable_thinking %}<think>{% endif %}' })
          : Response.json({ data: [{ id: 'qwen3' }] })
      )
    )
    const result = await discoverProviderModels({
      draft: {
        id: 'llama',
        name: 'llama.cpp',
        type: 'llamacpp',
        enabled: true,
        baseUrl: 'http://localhost:8080/v1',
        modelSource: 'discover',
        models: []
      }
    })
    expect(result.models).toEqual([
      expect.objectContaining({ id: 'qwen3', reasoningLevels: ['off', 'on'] })
    ])
  })

  it('probes a router-mode server per model without loading the models', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url))
        return String(url).includes('/props')
          ? Response.json({ chat_template: '' })
          : Response.json({ data: [{ id: 'qwen3' }, { id: 'gemma' }] })
      })
    )
    await discoverProviderModels({
      draft: {
        id: 'llama',
        name: 'llama.cpp',
        type: 'llamacpp',
        enabled: true,
        baseUrl: 'http://localhost:8080/v1',
        modelSource: 'discover',
        models: []
      }
    })
    const probes = urls.filter((url) => url.includes('/props'))
    expect(probes).toHaveLength(2)
    for (const url of probes) expect(url).toContain('autoload=false')
  })
})
