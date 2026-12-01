import { useEffect, useRef } from 'react'
import type { KeyboardEvent, RefObject } from 'react'

const ITEMS = '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]'

function enabledItems(menu: HTMLElement | null): HTMLElement[] {
  return [...(menu?.querySelectorAll<HTMLElement>(ITEMS) ?? [])].filter(
    (item) => !(item as HTMLButtonElement).disabled
  )
}

/**
 * The keyboard behavior of a `role="menu"` popup: it opens on the item in use (or the first),
 * the arrow keys, Home and End move between items, and Escape or Tab close it. After the
 * keyboard was used, focus returns to what had it when the menu opened, so choosing an item
 * does not drop it to the top of the page. A mouse user's focus is left where the click put it.
 *
 * Put `menuRef` and `onKeyDown` on the element with `role="menu"`; `onClose` shuts it. Focus
 * returns to `trigger` when given, for a button that is not what holds focus when it opens.
 */
export function useMenuKeyboard<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
  trigger?: RefObject<HTMLElement | null>
): { menuRef: RefObject<T | null>; onKeyDown: (event: KeyboardEvent<T>) => void } {
  const menuRef = useRef<T>(null)
  const usedKeyboard = useRef(false)

  useEffect(() => {
    if (!open) return
    const opener = trigger?.current ?? document.activeElement
    usedKeyboard.current = false
    const items = enabledItems(menuRef.current)
    ;(items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus()
    return () => {
      const active = document.activeElement
      // Another control that took focus, such as a rename field or a dialog, keeps it.
      if (
        usedKeyboard.current &&
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (!active || active === document.body)
      ) {
        opener.focus()
      }
    }
  }, [open, trigger])

  const onKeyDown = (event: KeyboardEvent<T>): void => {
    usedKeyboard.current = true
    const items = enabledItems(menuRef.current)
    const focused = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (index: number): void => {
      event.preventDefault()
      items[(index + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') focusAt(focused + 1)
    else if (event.key === 'ArrowUp') focusAt(focused < 0 ? items.length - 1 : focused - 1)
    else if (event.key === 'Home') focusAt(0)
    else if (event.key === 'End') focusAt(items.length - 1)
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  return { menuRef, onKeyDown }
}
