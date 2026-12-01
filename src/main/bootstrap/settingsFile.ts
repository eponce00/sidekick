import { readFileSync, renameSync } from 'fs'
import { basename, dirname, extname, join } from 'path'
import { normalizePermissionMode } from '../../shared/permissions'

/** The settings that decide how much the agent may do without asking. */
export interface KeptSecuritySettings {
  commandPermissionMode?: string
  shellIsolation?: string
}

/**
 * Reads the permission mode and shell isolation from a damaged settings file, best effort: a
 * truncated file is not valid JSON, but a value written before the damage can still be found.
 */
export function readKeptSecuritySettings(setAsidePath: string): KeptSecuritySettings {
  let text: string
  try {
    text = readFileSync(setAsidePath, 'utf8')
  } catch {
    return {}
  }
  const find = (key: string, values: readonly string[]): string | undefined => {
    const found = new RegExp(`"${key}"\\s*:\\s*"([a-z-]+)"`).exec(text)?.[1]
    return found && values.includes(found) ? found : undefined
  }
  const kept: KeptSecuritySettings = {}
  // Older settings can still hold the two historical mode names, which read as their current ones.
  const mode = find('commandPermissionMode', [
    'always-ask',
    'sensitive-only',
    'full-access',
    'agent-decides',
    'bypass'
  ])
  if (mode) kept.commandPermissionMode = normalizePermissionMode(mode)
  const isolation = find('shellIsolation', ['host', 'docker'])
  if (isolation) kept.shellIsolation = isolation
  return kept
}

/** What the one-time dialog says after a settings file was set aside. */
export function settingsSetAsideDetail(setAsidePath: string, kept: KeptSecuritySettings): string {
  const base = `It was set aside as ${setAsidePath} and SideKick started with fresh settings.`
  return kept.commandPermissionMode
    ? `${base} Your permission mode was kept.`
    : `${base} Your settings, including the permission mode, were reset to their defaults. Review them in Settings.`
}

/**
 * Opens the settings store. A settings file that cannot be parsed (a hand-edit typo, or damage from
 * a crash or a sync tool) is renamed beside itself and replaced by fresh settings, so SideKick
 * still starts and the old file stays available to repair. The permission mode and shell
 * isolation are read back from the set-aside file when they can be, so damage does not loosen them.
 */
export function openSettingsStore<T>(
  open: () => T,
  settingsPath: string,
  now: () => number = Date.now
): { store: T; setAsidePath?: string; kept?: KeptSecuritySettings } {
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
    return { store: open(), setAsidePath, kept: readKeptSecuritySettings(setAsidePath) }
  }
}
