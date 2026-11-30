import { useRef, useState } from 'react'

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

  const finish = (save: boolean): void => {
    if (finished.current) return
    finished.current = true
    const title = value.trim()
    if (save && title && title !== initial) onSave(title)
    onDone()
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
        if (event.key === 'Enter') finish(true)
        else if (event.key === 'Escape') finish(false)
      }}
    />
  )
}
