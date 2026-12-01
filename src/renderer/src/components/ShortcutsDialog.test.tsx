// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { ShortcutsDialog } from './ShortcutsDialog'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Harness(): React.JSX.Element {
  const [open, setOpen] = useState(true)
  return (
    <div className="conversation-panel-slot">
      <textarea className="message-input" />
      <ShortcutsDialog isOpen={open} platform="windows" onClose={() => setOpen(false)} />
    </div>
  )
}

describe('ShortcutsDialog', () => {
  it('puts focus in the message box when it closes and nothing had focus before', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => root.render(<Harness />))
    expect(document.activeElement).toBe(document.body)
    await act(async () => {
      container
        .querySelector('button[aria-label="Close"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.message-input'))
    await act(async () => root.unmount())
    container.remove()
  })
})
