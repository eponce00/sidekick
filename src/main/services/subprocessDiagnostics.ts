import { AsyncLocalStorage } from 'node:async_hooks'
import type { ChildProcess } from 'node:child_process'
import { tracingChannel } from 'node:diagnostics_channel'
import { win32 } from 'node:path'
import { toolCapabilityForName } from '../../shared/agentToolCatalog'

const context = new AsyncLocalStorage<string>()
const knownPrograms = new Set([
  'sidekick.automation',
  'sidekick.discovery',
  'sidekick.ocr',
  'cua-driver',
  'cua-driver-uia',
  'powershell',
  'pwsh',
  'cmd',
  'bash',
  'node',
  'python',
  'python3',
  'git',
  'rg',
  'taskkill',
  'tesseract'
])
type Entry = { tool: string; program: string; pid: number; parentPid: number }
let sink: ((entry: Entry) => void) | undefined

export function withToolProcessContext<T>(name: string, run: () => T): T {
  if (!sink) return run()
  // Only built-in catalog identifiers can be logged verbatim. Connector names are private.
  const tool =
    name === 'mcp' || name.startsWith('mcp__')
      ? 'mcp'
      : toolCapabilityForName(name)
        ? name
        : 'other'
  return context.run(tool, run)
}

function record(
  program: string,
  pid: number | undefined,
  tool: string,
  parentPid = process.pid
): void {
  if (!sink || !pid) return
  try {
    sink({ tool, program, pid, parentPid })
  } catch {
    // Diagnostics must never interrupt a tool or a process event.
  }
}
function category(file: string): string {
  const name = win32
    .basename(file)
    .toLowerCase()
    .replace(/\.exe$/, '')
  return knownPrograms.has(name) ? name : 'other'
}

// A native PTY and ShellExecute do not pass through Node's child_process API.
export function recordTerminal(file: string, pid: number, user = false): void {
  record(category(file), pid, user ? 'terminal' : (context.getStore() ?? 'shell'))
}

export function recordApplication(pid: number, parentPid: number): void {
  record('application', pid, context.getStore() ?? 'background', parentPid)
}

export function installSubprocessDiagnostics(write: (entry: Entry) => void): () => void {
  const channel = tracingChannel('child_process.spawn').end
  const onSpawn = (message: unknown): void => {
    const child = (message as { process?: ChildProcess })?.process
    if (!child || typeof child.spawnfile !== 'string' || typeof child.once !== 'function') return
    const tool = context.getStore() ?? 'background'
    const program = category(child.spawnfile)
    child.once('spawn', () => record(program, child.pid, tool))
  }
  sink = write
  channel.subscribe(onSpawn)
  return () => {
    channel.unsubscribe(onSpawn)
    sink = undefined
  }
}
