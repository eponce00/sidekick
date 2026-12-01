// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { RenderErrorBoundary } from './RenderErrorBoundary'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Reply({ broken }: { broken: boolean }): React.JSX.Element {
  if (broken) throw new Error('half-written reply')
  return <p>Finished reply</p>
}

describe('RenderErrorBoundary', () => {
  it('shows the part again once its reset key changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() =>
      root.render(
        <RenderErrorBoundary resetKey="1">
          <Reply broken />
        </RenderErrorBoundary>
      )
    )
    expect(container.textContent).toContain('Could not display')

    act(() =>
      root.render(
        <RenderErrorBoundary resetKey="1">
          <Reply broken={false} />
        </RenderErrorBoundary>
      )
    )
    expect(container.textContent).toContain('Could not display')

    act(() =>
      root.render(
        <RenderErrorBoundary resetKey="2">
          <Reply broken={false} />
        </RenderErrorBoundary>
      )
    )
    expect(container.textContent).toBe('Finished reply')

    act(() => root.unmount())
    vi.restoreAllMocks()
  })
})
