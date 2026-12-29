import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { it, expect } from 'vitest'
import {
  installSubprocessDiagnostics,
  recordTerminal,
  withToolProcessContext
} from './subprocessDiagnostics'

it('attributes concurrent child processes without logging arguments, paths or connector names', async () => {
  const events: unknown[] = []
  const uninstall = installSubprocessDiagnostics((entry) => events.push(entry))
  try {
    await Promise.all(
      ['computer', 'mcp__private__secret', 'secret'].map((name) =>
        withToolProcessContext(name, async () => {
          await Promise.resolve()
          await promisify(execFile)(process.execPath, ['-e', '/*secret*/'], {
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            windowsHide: true
          })
        })
      )
    )
    recordTerminal('C:\\secret\\pwsh.exe', 123, true)
    expect(events).toEqual(
      expect.arrayContaining(
        ['computer', 'mcp', 'other', 'terminal'].map((tool) =>
          expect.objectContaining({ tool, pid: expect.any(Number), parentPid: process.pid })
        )
      )
    )
    expect(events).toContainEqual({
      tool: 'terminal',
      program: 'pwsh',
      pid: 123,
      parentPid: process.pid
    })
    expect(JSON.stringify(events)).not.toMatch(/secret|private|\.exe|spawnargs/i)
  } finally {
    uninstall()
  }
})

it('keeps a failing log sink out of the command path', () => {
  const uninstall = installSubprocessDiagnostics(() => {
    throw new Error('disk full')
  })
  try {
    expect(() => recordTerminal('unknown', 123)).not.toThrow()
  } finally {
    uninstall()
  }
})
