import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app } from 'electron'

type Helper = 'Automation' | 'Discovery' | 'Ocr'
type Discovery = 'running' | 'shortcuts' | 'installed' | 'resolve' | 'processes'

/** Packaged binaries live beside the archive. Their expected hashes live inside it. */
export function windowsHelperPath(helper: Helper): string {
  // Vitest runs the TypeScript source under Electron's Node mode without an app.
  const main = process.type === 'browser'
  const packaged = main && app.isPackaged
  const root = main ? app.getAppPath() : resolve(__dirname, '../../..')
  const build = join(root, 'build', 'windows-helpers')
  const file = 'SideKick.' + helper + '.exe'
  const path = join(packaged ? join(process.resourcesPath, 'windows-helpers') : build, file)
  const manifest = JSON.parse(readFileSync(join(build, 'manifest.json'), 'utf8')) as Record<
    string,
    string
  >
  if (createHash('sha256').update(readFileSync(path)).digest('hex') !== manifest[file]) {
    throw new Error('SideKick Windows helper failed its integrity check.')
  }
  return path
}

// Do not pass the agent's credentials or provider configuration to desktop helpers.
export function windowsHelperEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'SystemDrive',
    'COMSPEC',
    'PATH',
    'PATHEXT',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'USERNAME',
    'USERDOMAIN',
    'APPDATA',
    'LOCALAPPDATA',
    'PROGRAMDATA',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramW6432',
    'CommonProgramFiles',
    'CommonProgramFiles(x86)',
    'PUBLIC',
    'HOMEDRIVE',
    'HOMEPATH',
    'COMPUTERNAME',
    'OS',
    'PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS'
  ]) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

function query(
  helper: 'Discovery' | 'Ocr',
  args: Discovery[],
  input: string,
  timeout: number,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const child = execFile(
      windowsHelperPath(helper),
      args,
      {
        env: windowsHelperEnvironment(),
        windowsHide: true,
        signal,
        timeout,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024
      },
      (error, stdout) => {
        if (error) reject(signal?.reason ?? new Error('Windows ' + helper + ' helper failed.'))
        else resolve(stdout)
      }
    )
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input)
  })
}

export function windowsDiscovery(
  mode: Discovery,
  signal?: AbortSignal,
  input = ''
): Promise<string> {
  return query('Discovery', [mode], input, 10_000, signal)
}

export function windowsOcr(
  paths: readonly string[],
  timeout: number,
  signal?: AbortSignal
): Promise<string> {
  return query('Ocr', [], JSON.stringify(paths), timeout, signal)
}
