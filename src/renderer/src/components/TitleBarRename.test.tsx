// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { TitleBarRename } from './TitleBarRename'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Harness(): React.JSX.Element {
  const [renaming, setRenaming] = useState(true)
  return (
    <div className="conversation-panel-slot">
      <textarea className="message-input" />
      {renaming && (
        <TitleBarRename initial="Chat" onSave={() => undefined} onDone={() => setRenaming(false)} />
      )}
    </div>
  )
}

describe('TitleBarRename', () => {
  it('puts focus in the message box when Esc closes it and nothing else had focus', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => root.render(<Harness />))
    const input = container.querySelector('input') as HTMLInputElement
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)))
    })
    expect(container.querySelector('input')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.message-input'))
    await act(async () => root.unmount())
    container.remove()
  })
})
