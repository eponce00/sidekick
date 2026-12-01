// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopRunningReply } from './composerControls'

describe('composerControls', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('stops the current chat even while a full-size panel is in front of it', () => {
    document.body.innerHTML = `
      <div class="conversation-panel-stack is-behind-panel">
        <div class="conversation-panel-slot" hidden><button class="stop-button" id="other"></button></div>
        <div class="conversation-panel-slot"><button class="stop-button" id="current"></button></div>
      </div>`
    const other = vi.fn()
    const current = vi.fn()
    document.getElementById('other')!.addEventListener('click', other)
    document.getElementById('current')!.addEventListener('click', current)

    stopRunningReply()

    expect(current).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
  })
})
