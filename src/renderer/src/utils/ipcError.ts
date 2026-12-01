/**
 * The message to show a person for an error from a `window.api` call. Electron prefixes an error
 * thrown by a main-process handler with the channel name ("Error invoking remote method 'x': Error:
 * ..."), which names internals and buries the reason. `fallback` stands in when nothing readable
 * is left, such as a rejection that is not an Error.
 */
export function ipcErrorMessage(error: unknown, fallback?: string): string {
  const raw = error instanceof Error ? error.message : fallback === undefined ? String(error) : ''
  const message = raw.replace(/^(?:Error invoking remote method '[^']+': )?(?:Error: )?/, '')
  return message || fallback || 'Something went wrong'
}
