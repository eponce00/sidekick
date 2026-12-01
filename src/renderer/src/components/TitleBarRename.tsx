import { useRef, useState } from 'react'
import { focusComposer } from '../utils/composerControls'

/** The title bar's chat title as an input: Enter or leaving it saves, Esc cancels. */
export function TitleBarRename({
  initial,
  onSave,
  onDone
}: {
  initial: string
  onSave: (title: string) => void
  onDone: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  const finished = useRef(false)
  // What had focus when the rename opened (the palette hands it back first), kept to return to.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null
  )

  const finish = (save: boolean): void => {
    if (finished.current) return
    finished.current = true
    const title = value.trim()
    if (save && title && title !== initial) onSave(title)
    onDone()
  }

  // Enter and Esc leave focus on the page body once the input goes; a click elsewhere keeps its own.
  const finishFromKey = (save: boolean): void => {
    finish(save)
    window.requestAnimationFrame(() => (opener?.isConnected ? opener.focus() : focusComposer()))
  }

  return (
    <input
      className="title-bar-rename-input"
      aria-label="Chat name"
      value={value}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finishFromKey(true)
        else if (event.key === 'Escape') finishFromKey(false)
      }}
    />
  )
}
