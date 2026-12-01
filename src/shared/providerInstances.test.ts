import { describe, expect, it } from 'vitest'
import type { ProviderInstance, ProviderSettings } from './settings'
import {
  mergeDiscoveredModels,
  migrateLegacyProviderInstances,
  pinnedModelsFromProviderInstances,
  providerInstanceForModel,
  refreshProviderTargetMetadata,
  syncLegacyProviderSettings,
  transportForProviderInstance,
  transportForProviderType
} from './providerInstances'

const legacySettings: ProviderSettings = {
  openRouterApiKey: '',
  ollamaEndpoint: 'http://localhost:11434',
  lmStudioEndpoint: 'https://example.test/v1',
  lmStudioApiKey: 'secret',
  llamaCppEndpoint: 'http://localhost:8080/v1'
}

describe('provider instance migration', () => {
  it('resolves transport from provider type and preset', () => {
    expect(transportForProviderType('openrouter')).toBe('openrouter')
    expect(transportForProviderType('openai-compatible')).toBe('lmstudio')
    expect(transportForProviderInstance({ type: 'openai-compatible', preset: 'lmstudio' })).toBe(
      'lmstudio'
    )
  })

  it('migrates only providers that were actually configured or used', () => {
    const instances = migrateLegacyProviderInstances(legacySettings, [
      { id: 'lmstudio:model-a', name: 'model-a', provider: 'lmstudio' }
    ])

    expect(instances).toHaveLength(1)
    expect(instances[0]).toMatchObject({
      id: 'lm-studio',
      type: 'openai-compatible',
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret'
    })
    expect(instances[0].models[0]).toMatchObject({ id: 'model-a', enabled: true })
  })

  it('creates stable instance-scoped model ids for the chat picker', () => {
    const [instance] = migrateLegacyProviderInstances(legacySettings, [
      { id: 'lmstudio:model-a', name: 'model-a', provider: 'lmstudio' }
    ])
    instance.health = { status: 'online', checkedAt: 123 }
    const models = pinnedModelsFromProviderInstances([instance])

    expect(models[0]).toMatchObject({
      id: 'lmstudio:lm-studio/model-a',
      providerKind: 'lmstudio',
      providerInstanceId: 'lm-studio',
      providerModelId: 'model-a',
      providerHealth: { status: 'online', checkedAt: 123 }
    })
    expect(
      providerInstanceForModel({ ...legacySettings, providerInstances: [instance] }, models[0])
    ).toBe(instance)
  })

  it('keeps legacy runtime fields synchronized during the transition', () => {
    const synchronized = syncLegacyProviderSettings({
      ...legacySettings,
      providerInstances: [
        {
          id: 'custom',
          name: 'Custom',
          type: 'openai-compatible',
          enabled: true,
          baseUrl: 'https://new.example/v1',
          apiKey: 'new-secret',
          modelSource: 'discover',
          models: []
        }
      ]
    })

    expect(synchronized.lmStudioEndpoint).toBe('https://new.example/v1')
    expect(synchronized.lmStudioApiKey).toBe('')
  })

  it('preserves LiteLLM capability metadata in chat model entries', () => {
    const models = pinnedModelsFromProviderInstances([
      {
        id: 'home-gateway',
        name: 'Home gateway',
        type: 'litellm',
        enabled: true,
        baseUrl: 'https://gateway.test/v1',
        modelSource: 'discover',
        models: [
          {
            id: 'coding',
            enabled: true,
            contextLength: 128_000,
            maxOutputTokens: 16_000,
            supportsTools: true,
            supportsReasoning: true,
            editingDialect: 'auto',
            upstreamModel: 'openai/gpt-5.4-codex',
            editingCalibration: {
              version: 2,
              model: 'coding',
              upstreamModel: 'openai/gpt-5.4-codex',
              selectedDialect: 'apply-patch',
              verifiedDialects: ['apply-patch'],
              results: [],
              calibratedAt: 1,
              source: 'active-probe'
            }
          }
        ]
      }
    ])

    expect(models[0]).toMatchObject({
      id: 'litellm:home-gateway/coding',
      provider: 'litellm',
      providerKind: 'litellm',
      contextLength: 128_000,
      maxOutputTokens: 16_000,
      supportsTools: true,
      supportsReasoning: true,
      editingDialect: 'auto',
      upstreamModel: 'openai/gpt-5.4-codex',
      editingCalibration: expect.objectContaining({ selectedDialect: 'apply-patch' })
    })
  })

  it('refreshes a persisted provider target from current model overrides', () => {
    expect(
      refreshProviderTargetMetadata(
        {
          providerInstanceId: 'home-gateway',
          providerKind: 'litellm',
          model: 'local-loaded-model',
          contextLength: 32_768,
          maxOutputTokens: 16_384
        },
        [
          {
            id: 'home-gateway',
            name: 'Home gateway',
            type: 'litellm',
            enabled: true,
            baseUrl: 'https://gateway.test/v1',
            modelSource: 'discover',
            models: [
              {
                id: 'local-loaded-model',
                enabled: true,
                contextLength: 32_768,
                maxOutputTokens: 16_384,
                editingDialect: 'structured-edit',
                metadataOverrides: { contextLength: 180_000, maxOutputTokens: 32_000 }
              }
            ]
          }
        ]
      )
    ).toMatchObject({
      contextLength: 180_000,
      maxOutputTokens: 32_000,
      editingDialect: 'structured-edit'
    })
  })
})

describe('Ollama chat context', () => {
  const ollama = (overrides?: { contextLength: number }): ProviderInstance[] => [
    {
      id: 'local',
      name: 'Ollama',
      type: 'ollama',
      enabled: true,
      baseUrl: 'http://localhost:11434',
      modelSource: 'discover',
      models: [
        { id: 'llama3.1', enabled: true, contextLength: 131_072, metadataOverrides: overrides },
        { id: 'small', enabled: true, contextLength: 8192 }
      ]
    }
  ]

  it('caps the window requested for a long-context model unless the user set one', () => {
    const lengths = (instances: ProviderInstance[]): Array<number | undefined> =>
      pinnedModelsFromProviderInstances(instances).map((model) => model.contextLength)
    expect(lengths(ollama())).toEqual([32_768, 8192])
    expect(lengths(ollama({ contextLength: 65_536 }))).toEqual([65_536, 8192])
  })
})

describe('LM Studio chat context', () => {
  const lmStudio = (overrides?: { contextLength: number }): ProviderInstance[] => [
    {
      id: 'lm',
      name: 'LM Studio',
      type: 'openai-compatible',
      preset: 'lmstudio',
      enabled: true,
      baseUrl: 'http://localhost:1234/v1',
      modelSource: 'discover',
      models: [{ id: 'm', enabled: true, contextLength: 131_072, metadataOverrides: overrides }]
    }
  ]
  const refreshed = (instances: ProviderInstance[]): number | undefined =>
    refreshProviderTargetMetadata(
      { providerKind: 'lmstudio', providerInstanceId: 'lm', model: 'm', contextLength: 131_072 },
      instances
    ).contextLength

  it('leaves the window to be read from the loaded model unless the user set one', () => {
    expect(refreshed(lmStudio())).toBeUndefined()
    expect(refreshed(lmStudio({ contextLength: 8192 }))).toBe(8192)
  })
})

describe('mergeDiscoveredModels', () => {
  it('takes the fresh list but never drops a model the user chose', () => {
    const merged = mergeDiscoveredModels(
      [
        { id: 'kept', enabled: true },
        { id: 'gone-hidden', enabled: false },
        { id: 'gone-shown', enabled: true },
        { id: 'gone-tuned', enabled: false, metadataOverrides: { contextLength: 8192 } }
      ],
      [
        { id: 'kept', enabled: false, contextLength: 131_072 },
        { id: 'new', enabled: false, contextLength: 32_768 }
      ]
    )
    expect(merged).toEqual([
      { id: 'gone-shown', enabled: true },
      { id: 'gone-tuned', enabled: false, metadataOverrides: { contextLength: 8192 } },
      { id: 'kept', enabled: true, contextLength: 131_072 },
      { id: 'new', enabled: false, contextLength: 32_768 }
    ])
  })
})
