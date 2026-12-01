import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { findRanges, highlightApi } from '../companion/chatFind'

const MARK = 'chat-find'
const CURRENT_MARK = 'chat-find-current'

/**
 * Find in the open chat: the words are marked where they show, and Enter or the arrows step from
 * one to the next, scrolling to it. `focusSignal` changes when Ctrl+F is pressed again.
 */
export function ChatFindBar({
  containerRef,
  focusSignal,
  onClose
}: {
  containerRef: React.RefObject<HTMLElement | null>
  focusSignal: number
  onClose: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Range[]>([])
  const [current, setCurrent] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [focusSignal])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const container = containerRef.current
      setMatches(container ? findRanges(container, query) : [])
      setCurrent(0)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [containerRef, query])

  // Another chat taking the screen hides this one; its marks must not outlive its bar.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width === 0) onClose()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef, onClose])

  // The marks, and the current one brought into view.
  useEffect(() => {
    const api = highlightApi()
    if (api) {
      api.registry.set(MARK, new api.Highlight(...matches))
      api.registry.set(CURRENT_MARK, new api.Highlight(...matches.slice(current, current + 1)))
    }
    const range = matches[current]
    const container = containerRef.current
    if (range && container) {
      const box = range.getBoundingClientRect()
      const frame = container.getBoundingClientRect()
      if (box.top < frame.top + 80 || box.bottom > frame.bottom - 40)
        container.scrollBy({ top: box.top - frame.top - frame.height / 3, behavior: 'smooth' })
    }
  }, [matches, current, containerRef])

  useEffect(
    () => () => {
      const api = highlightApi()
      api?.registry.delete(MARK)
      api?.registry.delete(CURRENT_MARK)
    },
    []
  )

  const step = (by: number): void => {
    if (!matches.length) return
    setCurrent((index) => (index + by + matches.length) % matches.length)
  }

  return (
    <div className="chat-find-anchor">
      <div className="chat-find" role="search" aria-label="Find in chat">
        <div className="chat-find-field field-shell">
          <Search size={14} aria-hidden="true" />
          <input
            ref={input}
            value={query}
            placeholder="Find in chat"
            aria-label="Find in chat"
            maxLength={500}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                step(event.shiftKey ? -1 : 1)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                // Esc closes only this bar, not a dialog or menu behind it.
                event.stopPropagation()
                onClose()
              }
            }}
          />
          {query.trim() && (
            <span className="chat-find-count" aria-live="polite">
              {matches.length ? `${current + 1} of ${matches.length}` : 'No matches'}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Previous match"
          title="Previous (Shift+Enter)"
          disabled={!matches.length}
          onClick={() => step(-1)}
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          aria-label="Next match"
          title="Next (Enter)"
          disabled={!matches.length}
          onClick={() => step(1)}
        >
          <ChevronDown size={15} />
        </button>
        <button type="button" aria-label="Close find" title="Close (Esc)" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
