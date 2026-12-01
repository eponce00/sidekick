// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VoiceStartResult } from '../../../shared/voice'
import { endDictation } from '../services/voice/dictationControl'
import { captureMicrophone } from '../services/voice/microphone'
import { DictationButton } from './DictationButton'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../services/voice/microphone', () => ({ captureMicrophone: vi.fn() }))

describe('DictationButton', () => {
  let root: Root | undefined
  afterEach(() => {
    root?.unmount()
    root = undefined
    vi.mocked(captureMicrophone).mockReset()
    delete (window as { api?: unknown }).api
  })

  it('ends a dictation cancelled while the speech model is still loading, without opening the microphone', async () => {
    let loaded: (result: VoiceStartResult) => void = () => undefined
    const startDictation = vi.fn(() => new Promise<VoiceStartResult>((done) => (loaded = done)))
    const cancelDictation = vi.fn(async () => undefined)
    ;(window as unknown as { api: unknown }).api = {
      voice: {
        getState: async () => ({
          enabled: true,
          models: { dictation: { status: 'ready', receivedBytes: 1, totalBytes: 1 } }
        }),
        onState: () => () => undefined,
        onDictationText: () => () => undefined,
        onDictationError: () => () => undefined,
        startDictation,
        cancelDictation
      }
    }
    const container = document.createElement('div')
    root = createRoot(container)
    await act(async () =>
      root!.render(<DictationButton inputRef={{ current: null }} onInputChange={vi.fn()} />)
    )

    await act(async () => container.querySelector('button')!.click())
    expect(startDictation).toHaveBeenCalledOnce()
    // Sending the message while the model loads.
    await act(async () => endDictation())
    await act(async () => loaded({ ok: true }))

    const id = (startDictation.mock.calls[0] as unknown as [string])[0]
    expect(cancelDictation).toHaveBeenCalledWith(id)
    expect(captureMicrophone).not.toHaveBeenCalled()
  })
})
