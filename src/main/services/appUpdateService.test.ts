import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppUpdateInfo } from '../../shared/appUpdates'

const mocks = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    getVersion: vi.fn(() => '1.0.0')
  },
  shell: {
    openExternal: vi.fn(async () => undefined)
  },
  log: {
    initialize: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    transports: { file: { level: 'info' } }
  }
}))

vi.mock('electron', () => ({ app: mocks.app, shell: mocks.shell }))
vi.mock('electron-log/main', () => ({ default: mocks.log }))

import { AppUpdateService, compareStableVersions, parseGitHubRelease } from './appUpdateService'

const originalPlatform = process.platform
const release: AppUpdateInfo = {
  version: '2.0.0',
  releaseName: 'SideKick 2.0.0',
  releaseNotes: 'Community release',
  releaseDate: '2026-07-22T12:00:00.000Z',
  releaseUrl: 'https://github.com/eponce00/sidekick/releases/tag/v2.0.0'
}

describe('AppUpdateService', () => {
  it('removes old update downloads when it starts, keeping only newer installers', () => {
    const removeStaleUpdates = vi.fn(async (_isNewer: (version: string) => boolean) => undefined)
    const service = new AppUpdateService({
      fetchLatestRelease: async () => null,
      downloadUpdate: null,
      removeStaleUpdates,
      automaticChecks: () => false
    })

    service.start()
    service.stop()

    expect(removeStaleUpdates).toHaveBeenCalledOnce()
    const isNewer = removeStaleUpdates.mock.calls[0][0]
    expect(isNewer('1.0.1')).toBe(true)
    expect(isNewer('1.0.0')).toBe(false)
    expect(isNewer('0.9.0')).toBe(false)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.app.isPackaged = true
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
  })

  afterAll(() => {
    Object.defineProperty(process, 'platform', { configurable: true, value: originalPlatform })
  })

  it('checks the public release feed and opens only the selected GitHub release', async () => {
    const fetchLatestRelease = vi.fn(async () => release)
    const openExternal = vi.fn(async () => undefined)
    const service = new AppUpdateService({ fetchLatestRelease, openExternal, downloadUpdate: null })

    expect(await service.check()).toMatchObject({ status: 'available', update: release })
    expect(await service.openRelease()).toEqual({ opened: true })
    expect(openExternal).toHaveBeenCalledWith(release.releaseUrl)
  })

  it('skips automatic checks the user turned off, but still checks on request', async () => {
    const fetchLatestRelease = vi.fn(async () => release)
    let automatic = false
    const service = new AppUpdateService({
      fetchLatestRelease,
      downloadUpdate: null,
      automaticChecks: () => automatic
    })

    expect(await service.check(false)).toMatchObject({ status: 'idle' })
    expect(fetchLatestRelease).not.toHaveBeenCalled()
    expect(await service.check()).toMatchObject({ status: 'available' })
    automatic = true
    await service.check(false)
    expect(fetchLatestRelease).toHaveBeenCalledTimes(2)
  })

  it('reports current and older releases as up to date', async () => {
    const service = new AppUpdateService({
      fetchLatestRelease: async () => ({ ...release, version: '1.0.0' }),
      now: () => 42
    })
    expect(await service.check()).toEqual({
      currentVersion: '1.0.0',
      status: 'up-to-date',
      checkedAt: 42
    })
  })

  it('downloads automatically, preserves a ready update across checks, and installs only on request', async () => {
    const downloadUpdate = vi.fn(async (_version, progress) => {
      progress(30)
      return {
        path: '/private/update',
        sha256: 'digest',
        version: release.version,
        mode: 'restart' as const
      }
    })
    const installUpdate = vi.fn(async () => false)
    const beforeQuit = vi.fn(async () => undefined)
    const service = new AppUpdateService({
      fetchLatestRelease: async () => release,
      downloadUpdate,
      installUpdate,
      beforeQuit
    })
    const states: string[] = []
    service.subscribe((state) => states.push(state.status))
    expect(await service.check(false)).toMatchObject({ status: 'ready', installMode: 'restart' })
    await service.check()
    expect(downloadUpdate).toHaveBeenCalledTimes(1)
    expect(states).toContain('downloading')
    expect(installUpdate).not.toHaveBeenCalled()
    await service.install()
    expect(installUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ version: '2.0.0' }),
      beforeQuit
    )
    expect(service.getState().status).toBe('ready')
  })

  it('surfaces failed automatic downloads and never allows installation', async () => {
    const installUpdate = vi.fn()
    const service = new AppUpdateService({
      fetchLatestRelease: async () => release,
      downloadUpdate: async () => {
        throw new Error('checksum mismatch')
      },
      installUpdate
    })
    expect(await service.check(false)).toMatchObject({
      status: 'error',
      message: 'checksum mismatch'
    })
    await service.install()
    expect(installUpdate).not.toHaveBeenCalled()
  })

  it('keeps a failed background check quiet but reports one the user asked for', async () => {
    const service = new AppUpdateService({
      fetchLatestRelease: async () => {
        throw new Error('fetch failed')
      }
    })
    expect(await service.check(false)).toMatchObject({ status: 'idle' })
    expect(await service.check(true)).toMatchObject({ status: 'error', message: 'fetch failed' })
  })

  it('reports a failure to a user whose check joined a background check in flight', async () => {
    const service = new AppUpdateService({
      fetchLatestRelease: async () => {
        await Promise.resolve()
        throw new Error('fetch failed')
      }
    })
    const background = service.check(false)
    const requested = service.check(true)
    expect(await requested).toMatchObject({ status: 'error', message: 'fetch failed' })
    expect(await background).toMatchObject({ status: 'error' })
  })

  it('does not initialize network checks for development builds', () => {
    mocks.app.isPackaged = false
    const service = new AppUpdateService()
    expect(service.getState()).toMatchObject({ status: 'disabled', reason: 'development' })
  })

  it('leaves a Microsoft Store install to the Store', () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
    Object.defineProperty(process, 'windowsStore', { configurable: true, value: true })
    try {
      const service = new AppUpdateService()
      expect(service.getState()).toMatchObject({ status: 'disabled', reason: 'store' })
    } finally {
      Reflect.deleteProperty(process, 'windowsStore')
    }
  })

  it('checks releases for packaged Linux builds', () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
    const service = new AppUpdateService()
    expect(service.getState()).toEqual({ currentVersion: '1.0.0', status: 'idle' })
  })
})

describe('GitHub release validation', () => {
  it('accepts only stable releases from the canonical public repository', () => {
    expect(
      parseGitHubRelease({
        tag_name: 'v2.0.0',
        name: 'SideKick 2.0.0',
        body: 'Community release',
        published_at: '2026-07-22T12:00:00.000Z',
        html_url: release.releaseUrl,
        draft: false,
        prerelease: false
      })
    ).toEqual(release)

    expect(() =>
      parseGitHubRelease({
        tag_name: 'v2.0.0',
        html_url: 'https://example.com/releases/tag/v2.0.0'
      })
    ).toThrow(/untrusted/)
    expect(() =>
      parseGitHubRelease({
        tag_name: 'v2.0.0-beta.1',
        html_url: release.releaseUrl
      })
    ).toThrow(/stable/)
  })

  it('compares stable semantic versions without accepting prereleases', () => {
    expect(compareStableVersions('1.0.9', '1.1.0')).toBeLessThan(0)
    expect(compareStableVersions('2.0.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareStableVersions('1.0.0', '1.0.0')).toBe(0)
    expect(() => compareStableVersions('1.0.0-beta.1', '1.0.0')).toThrow(/stable/)
  })
})
