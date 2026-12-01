// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installBrowserApiMock } from '../dev/browserApiMock'
import ChatPanel from './ChatPanel'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const run = vi.hoisted(() => ({ phase: 'completed' }))

// The run itself is the hook's; this test is about what the panel does with how it ended.
vi.mock('../hooks/useConversationRun', async (importOriginal) => {
  const original = await importOriginal<typeof import('../hooks/useConversationRun')>()
  return {
    ...original,
    useConversationRun: () => ({
      phase: 'idle',
      activeMode: 'conversation',
      isLoading: false,
      isStopping: false,
      runConversationId: null,
      queuedMessages: [],
      pivotMessage: null,
      startRun: vi.fn(async () => run.phase),
      finishRun: vi.fn(async () => null),
      requestStop: vi.fn(),
      submitDuringRun: vi.fn(),
      updatePendingMessage: vi.fn(),
      removePendingMessage: vi.fn(),
      moveQueuedMessage: vi.fn(),
      steerQueuedMessage: vi.fn(),
      resolveInteraction: vi.fn(),
      isRunActive: () => false,
      sendMessage: async (
        _content: string,
        stream: (...args: unknown[]) => Promise<void>
      ): Promise<void> => stream([], 'conversation-1', false, undefined, 'conversation')
    })
  }
})

describe('ChatPanel run announcements', () => {
  let container: HTMLDivElement
  let root: Root
  const onResponseComplete = vi.fn()

  async function sendAndSettle(phase: string): Promise<string> {
    run.phase = phase
    await act(async () => {
      root.render(
        <ChatPanel
          pinnedModels={[{ id: 'ollama:test', name: 'test', provider: 'ollama' }]}
          onOpenModelSearch={vi.fn()}
          conversationId="conversation-1"
          conversationTitle="Chat"
          welcomeSuggestions={[]}
          workspaceFolder={null}
          projectName={null}
          onOpenProject={vi.fn()}
          onUpdateConversationTitle={vi.fn()}
          onConversationTitleApplied={vi.fn()}
          onConversationCreated={vi.fn()}
          onForkConversation={vi.fn()}
          selectedModel="ollama:test"
          onModelChange={vi.fn()}
          onFocusChainUpdate={vi.fn()}
          onResponseComplete={onResponseComplete}
          onReasoningLevelChange={vi.fn()}
        />
      )
    })
    const box = container.querySelector('textarea') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'Hello'
      )
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      box.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      )
    })
    return container.querySelector('.chat-announcement')!.textContent ?? ''
  }

  beforeEach(() => {
    // jsdom has no CSS.escape, which the panel's scroll handling uses.
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    installBrowserApiMock()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onResponseComplete.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('announces a stopped run as stopped and does not report it complete', async () => {
    expect(await sendAndSettle('cancelled')).toBe('Stopped. Ready for your next message.')
    expect(onResponseComplete).not.toHaveBeenCalled()
  })

  it('still reports a completed run', async () => {
    expect(await sendAndSettle('completed')).toBe('Response complete. Ready for your next message.')
    expect(onResponseComplete).toHaveBeenCalledTimes(1)
  })
})
