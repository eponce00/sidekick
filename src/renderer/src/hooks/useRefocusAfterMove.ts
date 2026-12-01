import { useCallback, useEffect, useRef } from 'react'

/**
 * A keyboard move can unmount the row's menu button as the list reorders. After the lists change,
 * focus goes back to the button marked `data-actions-trigger` with the requested key. The request
 * lapses if the move never arrives.
 */
export function useRefocusAfterMove(first: unknown, second: unknown): (key: string) => void {
  const pending = useRef<string | null>(null)
  const request = useCallback((key: string): void => {
    pending.current = key
    window.setTimeout(() => {
      if (pending.current === key) pending.current = null
    }, 3000)
  }, [])
  useEffect(() => {
    const key = pending.current
    if (!key || (document.activeElement && document.activeElement !== document.body)) return
    pending.current = null
    document.querySelector<HTMLElement>(`[data-actions-trigger="${CSS.escape(key)}"]`)?.focus()
  }, [first, second])
  return request
}
