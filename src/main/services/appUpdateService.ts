import { app, shell } from 'electron'
import log from 'electron-log/main'
import type {
  AppUpdateDisabledReason,
  AppUpdateInfo,
  AppUpdateState
} from '../../shared/appUpdates'
import { PRODUCT_IDENTITY } from '../../shared/productIdentity'
import {
  downloadAppUpdate,
  installAppUpdate,
  removeStaleUpdates,
  type PreparedAppUpdate
} from './appUpdateInstaller'

const INITIAL_CHECK_DELAY_MS = 15_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000
const REQUEST_TIMEOUT_MS = 30_000
const RELEASES_URL = `https://github.com/${PRODUCT_IDENTITY.repositoryOwner}/${PRODUCT_IDENTITY.repositoryName}/releases`
const LATEST_RELEASE_API = `https://api.github.com/repos/${PRODUCT_IDENTITY.repositoryOwner}/${PRODUCT_IDENTITY.repositoryName}/releases/latest`

interface GitHubRelease {
  tag_name?: unknown
  name?: unknown
  body?: unknown
  published_at?: unknown
  html_url?: unknown
  draft?: unknown
  prerelease?: unknown
}

interface AppUpdateServiceOptions {
  disabledReason?: AppUpdateDisabledReason
  fetchLatestRelease?: () => Promise<AppUpdateInfo | null>
  openExternal?: (url: string) => Promise<void>
  now?: () => number
  downloadUpdate?: typeof downloadAppUpdate | null
  installUpdate?: typeof installAppUpdate
  removeStaleUpdates?: typeof removeStaleUpdates
  beforeQuit?: () => Promise<void>
  /** Whether the startup and periodic checks run; a check the user asks for always does. */
  automaticChecks?: () => boolean
}

function stableVersion(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareStableVersions(left: string, right: string): number {
  const a = stableVersion(left)
  const b = stableVersion(right)
  if (!a || !b) throw new Error('Release versions must use stable semantic versioning')
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index]
  }
  return 0
}

function trustedReleaseUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const expectedPrefix = `/${PRODUCT_IDENTITY.repositoryOwner}/${PRODUCT_IDENTITY.repositoryName}/releases/`
    return url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.pathname.startsWith(expectedPrefix)
      ? url.toString()
      : null
  } catch {
    return null
  }
}

export function parseGitHubRelease(value: unknown): AppUpdateInfo {
  if (!value || typeof value !== 'object') throw new Error('GitHub returned an invalid release')
  const release = value as GitHubRelease
  if (release.draft === true || release.prerelease === true) {
    throw new Error('GitHub returned a non-stable release')
  }
  const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
  const version = tag.startsWith('v') ? tag.slice(1) : ''
  if (!stableVersion(version)) throw new Error('GitHub returned an invalid stable release tag')
  const releaseUrl = trustedReleaseUrl(release.html_url)
  if (releaseUrl !== `${RELEASES_URL}/tag/v${version}`)
    throw new Error('GitHub returned an untrusted release URL')

  return {
    version,
    releaseName:
      typeof release.name === 'string' && release.name.trim() ? release.name.trim() : null,
    releaseNotes:
      typeof release.body === 'string' && release.body.trim() ? release.body.trim() : null,
    releaseDate:
      typeof release.published_at === 'string' && release.published_at
        ? release.published_at
        : null,
    releaseUrl
  }
}

async function fetchLatestGitHubRelease(): Promise<AppUpdateInfo | null> {
  const response = await fetch(LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${PRODUCT_IDENTITY.productName}/${app.getVersion()}`
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`GitHub release check failed with HTTP ${response.status}`)
  return parseGitHubRelease(await response.json())
}

export function updateDisabledReason(): AppUpdateDisabledReason | undefined {
  if (!app.isPackaged) return 'development'
  // The Microsoft Store installs and updates its own package; replacing it would break it.
  if (process.windowsStore) return 'store'
  if (!['darwin', 'linux', 'win32'].includes(process.platform)) {
    return 'unsupported-platform'
  }
  return undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class AppUpdateService {
  private state: AppUpdateState
  private readonly listeners = new Set<(next: AppUpdateState) => void>()
  private readonly fetchLatestRelease: () => Promise<AppUpdateInfo | null>
  private readonly openExternal: (url: string) => Promise<void>
  private readonly now: () => number
  private checkPromise: Promise<AppUpdateState> | null = null
  // Set when the user asks for a check, including one that joins a background check in flight.
  private userRequested = false
  private prepared: PreparedAppUpdate | null = null
  private readonly downloadUpdate: typeof downloadAppUpdate | null
  private readonly installUpdate: typeof installAppUpdate
  private readonly removeStaleUpdates: typeof removeStaleUpdates
  private readonly beforeQuit: () => Promise<void>
  private readonly automaticChecks?: () => boolean
  private controller = new AbortController()
  private installing = false
  private initialCheckTimer: ReturnType<typeof setTimeout> | null = null
  private checkInterval: ReturnType<typeof setInterval> | null = null

  constructor(options: AppUpdateServiceOptions = {}) {
    const disabledReason = options.disabledReason ?? updateDisabledReason()
    this.state = disabledReason
      ? { currentVersion: app.getVersion(), status: 'disabled', reason: disabledReason }
      : { currentVersion: app.getVersion(), status: 'idle' }
    this.fetchLatestRelease = options.fetchLatestRelease ?? fetchLatestGitHubRelease
    this.openExternal = options.openExternal ?? ((url) => shell.openExternal(url))
    this.now = options.now ?? Date.now
    this.downloadUpdate =
      options.downloadUpdate === undefined ? downloadAppUpdate : options.downloadUpdate
    this.installUpdate = options.installUpdate ?? installAppUpdate
    this.removeStaleUpdates = options.removeStaleUpdates ?? removeStaleUpdates
    this.beforeQuit = options.beforeQuit ?? (async () => undefined)
    this.automaticChecks = options.automaticChecks
    log.initialize()
    log.transports.file.level = 'info'
  }

  getState(): AppUpdateState {
    return this.state
  }

  subscribe(listener: (next: AppUpdateState) => void): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => this.listeners.delete(listener)
  }

  private transition(next: AppUpdateState): AppUpdateState {
    log.info('Release checker state changed', { from: this.state.status, to: next.status })
    this.state = next
    for (const listener of this.listeners) listener(next)
    return next
  }

  check(userInitiated = true): Promise<AppUpdateState> {
    if (!userInitiated && this.automaticChecks?.() === false) return Promise.resolve(this.state)
    if (this.state.status === 'disabled') return Promise.resolve(this.state)
    if (this.state.status === 'ready' || this.installing) return Promise.resolve(this.state)
    if (userInitiated) this.userRequested = true
    if (this.checkPromise) return this.checkPromise

    const base = { currentVersion: app.getVersion() }
    this.checkPromise = (async () => {
      this.transition({ ...base, status: 'checking' })
      const latest = await this.fetchLatestRelease()
      if (!latest || compareStableVersions(base.currentVersion, latest.version) >= 0) {
        return this.userRequested
          ? this.transition({ ...base, status: 'up-to-date', checkedAt: this.now() })
          : this.transition({ ...base, status: 'idle' })
      }
      this.transition({ ...base, status: 'available', update: latest })
      if (!this.downloadUpdate) return this.state
      this.transition({ ...base, status: 'downloading', update: latest, percent: 0 })
      this.controller = new AbortController()
      this.prepared = await this.downloadUpdate(
        latest.version,
        (percent) => {
          if (this.state.status !== 'downloading' || this.state.percent !== percent) {
            this.transition({ ...base, status: 'downloading', update: latest, percent })
          }
        },
        this.controller.signal
      )
      return this.transition({
        ...base,
        status: 'ready',
        update: latest,
        installMode: this.prepared.mode
      })
    })()
      .catch((error) => {
        log.warn('Release check failed', {
          message: errorMessage(error),
          userInitiated: this.userRequested
        })
        // A background lookup that found nothing yet (offline, rate limited) is not worth a toast.
        if (!this.userRequested && this.state.status === 'checking') {
          return this.transition({ ...base, status: 'idle' })
        }
        return this.transition({ ...base, status: 'error', message: errorMessage(error) })
      })
      .finally(() => {
        this.checkPromise = null
        this.userRequested = false
      })
    return this.checkPromise
  }

  async openRelease(): Promise<{ opened: boolean }> {
    const url = 'update' in this.state ? this.state.update.releaseUrl : RELEASES_URL
    await this.openExternal(url)
    return { opened: true }
  }

  async install(): Promise<AppUpdateState> {
    if (this.installing || this.state.status !== 'ready' || !this.prepared) return this.state
    this.installing = true
    const ready = this.state
    this.transition({ currentVersion: ready.currentVersion, status: 'installing' })
    try {
      if (!(await this.installUpdate(this.prepared, this.beforeQuit))) this.transition(ready)
    } catch (error) {
      this.prepared = null
      this.transition({
        currentVersion: ready.currentVersion,
        status: 'error',
        message: errorMessage(error)
      })
    } finally {
      this.installing = false
    }
    return this.state
  }

  start(): void {
    if (this.state.status === 'disabled' || this.initialCheckTimer || this.checkInterval) return
    const current = this.state.currentVersion
    void this.removeStaleUpdates((version) => compareStableVersions(version, current) > 0).catch(
      (error: unknown) => log.warn('[Updates] Could not remove old update downloads', error)
    )
    this.initialCheckTimer = setTimeout(() => {
      this.initialCheckTimer = null
      void this.check(false)
    }, INITIAL_CHECK_DELAY_MS)
    this.initialCheckTimer.unref()
    this.checkInterval = setInterval(() => void this.check(false), CHECK_INTERVAL_MS)
    this.checkInterval.unref()
  }

  stop(): void {
    this.controller.abort()
    if (this.initialCheckTimer) clearTimeout(this.initialCheckTimer)
    if (this.checkInterval) clearInterval(this.checkInterval)
    this.initialCheckTimer = null
    this.checkInterval = null
  }
}
