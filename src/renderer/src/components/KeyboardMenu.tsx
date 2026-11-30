import type { HTMLAttributes } from 'react'
import { useMenuKeyboard } from '../hooks/useMenuKeyboard'

/** A `role="menu"` popup with the keyboard behavior of `useMenuKeyboard`, open while mounted. */
export function KeyboardMenu({
  onClose,
  ...div
}: HTMLAttributes<HTMLDivElement> & { onClose: () => void }): React.JSX.Element {
  const { menuRef, onKeyDown } = useMenuKeyboard<HTMLDivElement>(true, onClose)
  return <div role="menu" ref={menuRef} onKeyDown={onKeyDown} {...div} />
}
