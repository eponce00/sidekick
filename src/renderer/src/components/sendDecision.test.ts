import { describe, expect, it } from 'vitest'
import { decideSend } from './sendDecision'

describe('decideSend', () => {
  it('opens the providers list when no models exist and keeps the draft', () => {
    expect(decideSend(undefined, 0, null)).toBe('open-providers')
  })

  it('opens the model menu when models exist but none is selected', () => {
    expect(decideSend(undefined, 2, null)).toBe('open-model-menu')
  })

  it('opens the model menu when the chat model is no longer available', () => {
    expect(decideSend(undefined, 2, 'gone-model')).toBe('open-model-menu')
  })

  it('sends when a model is selected', () => {
    expect(decideSend({ id: 'm' }, 1, null)).toBe('send')
  })
})
