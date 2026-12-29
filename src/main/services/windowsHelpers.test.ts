import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import {
  windowsHelperEnvironment,
  windowsDiscovery,
  windowsHelperPath,
  windowsOcr
} from './windowsHelpers'
import { ComputerUseWindows } from './computerUseWindows'
import { computerAppAccess } from './computerUseApps'

it('leaves provider keys and agent secrets out of helper environments', () => {
  const key = 'SIDEKICK_TEST_SENTINEL'
  const old = process.env[key]
  try {
    process.env[key] = 'not for child processes'
    expect(windowsHelperEnvironment()).not.toHaveProperty(key)
  } finally {
    if (old === undefined) delete process.env[key]
    else process.env[key] = old
  }
})

describe.runIf(process.platform === 'win32')('Windows helpers', () => {
  it('enumerates windows, shortcuts, Store apps and process ancestry without control', async () => {
    const [apps, shortcuts, installed, processes] = await Promise.all([
      new ComputerUseWindows().apps(),
      windowsDiscovery('shortcuts'),
      windowsDiscovery('installed'),
      windowsDiscovery('processes')
    ])
    expect(Array.isArray(apps)).toBe(true)
    expect(Array.isArray(JSON.parse(shortcuts))).toBe(true)
    expect(Array.isArray(JSON.parse(installed))).toBe(true)
    expect(processes).toMatch(new RegExp('^' + process.pid + ' ' + process.ppid + ' [0-9]+', 'm'))
    await expect(
      promisify(execFile)(windowsHelperPath('Discovery'), ['start'], { windowsHide: true })
    ).rejects.toThrow()
  }, 20000)
  it('limits OCR to the supplied image list', async () => {
    expect(JSON.parse(await windowsOcr([], 10000))).toEqual(
      expect.toBeOneOf([{ texts: [] }, { unavailable: true }])
    )
  }, 15000)
  it('reads a known process path and refuses non-executable launch targets', async () => {
    const control = new ComputerUseWindows()
    try {
      expect((await control.pathOf(process.pid)).toLowerCase()).toBe(process.execPath.toLowerCase())
      expect(await control.launch('not-an-app.txt')).toBe(false)
    } finally {
      control.close()
    }
  })
  it('does not spawn a discovery request after cancellation', async () => {
    await expect(windowsDiscovery('running', AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError'
    })
  })
})

it.each(['Automation', 'Discovery', 'Ocr'])('blocks computer access to SideKick.%s', (name) => {
  expect(computerAppAccess('C:\\Apps\\SideKick.' + name + '.exe').kind).toBe('blocked')
})
