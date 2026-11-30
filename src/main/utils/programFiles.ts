import { promises as fs } from 'fs'
import { basename, extname } from 'path'
import { shell } from 'electron'

/** File types the operating system runs when asked to open them. */
const PROGRAM_EXTENSIONS: Partial<Record<NodeJS.Platform, ReadonlySet<string>>> = {
  win32: new Set(
    [
      'exe com bat cmd lnk scr msi msp vbs vbe js jse wsf wsh ws wsc hta ps1 ps1xml psm1 reg pif cpl',
      'msc jar py pyw url scf appref-ms application chm inf settingcontent-ms'
    ]
      .join(' ')
      .split(' ')
  ),
  darwin: new Set(['app', 'command', 'workflow', 'terminal', 'pkg', 'mpkg', 'jar']),
  linux: new Set(['desktop', 'appimage', 'sh', 'run', 'jar'])
}

/** On Windows, the extensions this computer runs as commands as well, such as .PY once Python is installed. */
function runnableExtensions(platform: NodeJS.Platform): ReadonlySet<string> {
  const listed = PROGRAM_EXTENSIONS[platform] ?? new Set<string>()
  if (platform !== 'win32' || !process.env.PATHEXT) return listed
  return new Set([
    ...listed,
    ...process.env.PATHEXT.split(';')
      .map((extension) => extension.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean)
  ])
}

/** Whether opening this path would run it as a program rather than show it in an app. */
export async function runsAsProgram(
  path: string,
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  // A link is judged by what it points to as well as by its own name.
  const real = await fs.realpath(path).catch(() => path)
  const extensions = runnableExtensions(platform)
  for (const candidate of new Set([path, real])) {
    // Windows ignores trailing dots and spaces in a name, so `run.cmd.` is `run.cmd`.
    const name = basename(candidate)
    const trimmed = platform === 'win32' ? name.replace(/[. ]+$/, '') : name
    if (extensions.has(extname(trimmed).slice(1).toLowerCase())) return true
  }
  if (platform === 'win32') return false
  const stat = await fs.stat(real).catch(() => null)
  return Boolean(stat?.isFile() && stat.mode & 0o111)
}

/**
 * Opens a project file or folder in its default app. A program file is shown in its folder
 * instead, so opening a file from a message or the Files panel never starts it.
 * Returns an error message, or an empty string.
 */
export async function openProjectPath(path: string): Promise<string> {
  if (await runsAsProgram(path)) {
    shell.showItemInFolder(path)
    return ''
  }
  return shell.openPath(path)
}
