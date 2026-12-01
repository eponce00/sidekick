import { execFile } from 'child_process'
import { homedir } from 'os'
import { join } from 'path'

// Only macOS and Linux get here, so PATH entries are always colon separated.
const delimiter = ':'
const START = '__SIDEKICK_PATH_START__'
const END = '__SIDEKICK_PATH_END__'
const SHELL_TIMEOUT_MS = 4000

/** Reads PATH from the user's login shell; resolves to its raw output, or rejects. */
export type LoginShellRunner = (shell: string) => Promise<string>

function runLoginShell(shell: string): Promise<string> {
  return new Promise((resolve, reject) => {
    // Markers keep a profile's own output (greetings, warnings) out of the PATH value.
    execFile(
      shell,
      ['-ilc', `printf '%s' "${START}$PATH${END}"`],
      {
        timeout: SHELL_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: 1024 * 1024,
        windowsHide: true
      },
      (error, stdout) => (error ? reject(error) : resolve(String(stdout)))
    ).stdin?.end()
  })
}

export function parseLoginShellPath(output: string): string | null {
  const start = output.lastIndexOf(START)
  const end = output.lastIndexOf(END)
  if (start < 0 || end < start) return null
  return output.slice(start + START.length, end) || null
}

function mergePaths(...lists: Array<string | undefined>): string {
  const seen = new Set<string>()
  for (const list of lists) {
    for (const entry of (list ?? '').split(delimiter)) if (entry) seen.add(entry)
  }
  return [...seen].join(delimiter)
}

/**
 * An app started from the Dock, Finder or a desktop entry gets a bare PATH, so the agent's shell,
 * MCP servers, language servers and editor discovery cannot find Homebrew, nvm or ~/.local/bin
 * tools. Read the login shell's PATH once and put it in front. Never throws and never waits
 * longer than the shell timeout; on any failure the usual tool folders are appended instead.
 */
export async function applyLoginShellPath(
  env: NodeJS.ProcessEnv = process.env,
  options: { platform?: NodeJS.Platform; run?: LoginShellRunner } = {}
): Promise<void> {
  const platform = options.platform ?? process.platform
  if (platform !== 'darwin' && platform !== 'linux') return
  const fallback = [
    ...(platform === 'darwin' ? ['/opt/homebrew/bin', '/opt/homebrew/sbin'] : []),
    '/usr/local/bin',
    join(homedir(), '.local', 'bin')
  ].join(delimiter)
  let shellPath: string | null = null
  try {
    const shell = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
    shellPath = parseLoginShellPath(await (options.run ?? runLoginShell)(shell))
  } catch {
    // A missing, slow or failing shell leaves the fallback folders.
  }
  env.PATH = shellPath ? mergePaths(shellPath, env.PATH) : mergePaths(env.PATH, fallback)
}
