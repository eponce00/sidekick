import { renameSync } from 'fs'
import { basename, dirname, extname, join } from 'path'

/**
 * Opens the settings store. A settings file that cannot be parsed (a hand-edit typo, or damage from
 * a crash or a sync tool) is renamed beside itself and replaced by fresh settings, so SideKick
 * still starts and the old file stays available to repair.
 */
export function openSettingsStore<T>(
  open: () => T,
  settingsPath: string,
  now: () => number = Date.now
): { store: T; setAsidePath?: string } {
  try {
    return { store: open() }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
    const extension = extname(settingsPath)
    const setAsidePath = join(
      dirname(settingsPath),
      `${basename(settingsPath, extension)}.corrupt-${stamp}${extension}`
    )
    renameSync(settingsPath, setAsidePath)
    console.warn(`[Startup] Settings file could not be read and was moved to ${setAsidePath}`)
    return { store: open(), setAsidePath }
  }
}
