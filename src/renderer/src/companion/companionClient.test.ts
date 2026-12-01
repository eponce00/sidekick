// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CompanionClient } from './companionClient'

describe('CompanionClient.listen', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('tells the page the phone was removed instead of staying on Reconnecting', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new CompanionClient({
      deviceId: 'device',
      deviceSecret: 'secret',
      name: 'Phone',
      pairedAt: 0
    })
    const onConnection = vi.fn()
    const onForgotten = vi.fn()
    vi.useFakeTimers()
    client.listen(vi.fn(), onConnection, onForgotten)
    // Past the longest reconnect backoff, so a scheduled retry would have fired.
    await vi.advanceTimersByTimeAsync(20_000)
    expect(onForgotten).toHaveBeenCalledTimes(1)
    expect(onConnection).toHaveBeenCalledWith(false)
    // No retry is left running for a phone the computer no longer knows.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    client.close()
  })
})
