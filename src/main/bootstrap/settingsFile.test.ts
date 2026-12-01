import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { openSettingsStore, settingsSetAsideDetail } from './settingsFile'

describe('openSettingsStore', () => {
  const folders: string[] = []
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  })

  const settingsFolder = (content: string): { folder: string; path: string } => {
    const folder = mkdtempSync(join(tmpdir(), 'sidekick-settings-'))
    folders.push(folder)
    const path = join(folder, 'config.json')
    writeFileSync(path, content)
    return { folder, path }
  }
  const parseSettings = (path: string) => (): unknown => JSON.parse(readFileSync(path, 'utf8'))

  it('opens a readable settings file untouched', () => {
    const { path } = settingsFolder('{"a":1}')
    expect(openSettingsStore(parseSettings(path), path)).toEqual({ store: { a: 1 } })
  })

  it('sets an unparseable settings file aside and starts fresh', () => {
    const { folder, path } = settingsFolder('{"a":')
    const opened = openSettingsStore(
      () => {
        if (existsSync(path)) JSON.parse(readFileSync(path, 'utf8'))
        return 'fresh'
      },
      path,
      () => Date.UTC(2026, 0, 2, 3, 4, 5)
    )
    expect(opened.store).toBe('fresh')
    expect(opened.setAsidePath).toBe(join(folder, 'config.corrupt-2026-01-02T03-04-05-000Z.json'))
    expect(readdirSync(folder)).toEqual(['config.corrupt-2026-01-02T03-04-05-000Z.json'])
  })

  it('keeps the permission mode from a damaged file and says when it cannot', () => {
    const open = (path: string) => (): string => {
      if (existsSync(path)) JSON.parse(readFileSync(path, 'utf8'))
      return 'fresh'
    }
    const damaged = settingsFolder('{"settings":{"commandPermissionMode":"always-ask","shell')
    const kept = openSettingsStore(open(damaged.path), damaged.path).kept
    expect(kept).toEqual({ commandPermissionMode: 'always-ask' })
    expect(settingsSetAsideDetail('x', kept ?? {})).toContain('permission mode was kept')

    const older = settingsFolder('{"settings":{"commandPermissionMode":"agent-decides","shell')
    expect(openSettingsStore(open(older.path), older.path).kept).toEqual({
      commandPermissionMode: 'sensitive-only'
    })

    const empty = settingsFolder('')
    const lost = openSettingsStore(open(empty.path), empty.path).kept
    expect(lost).toEqual({})
    expect(settingsSetAsideDetail('x', lost ?? {})).toContain('including the permission mode')
  })

  it('does not hide other failures', () => {
    const { folder, path } = settingsFolder('{}')
    expect(() =>
      openSettingsStore(() => {
        throw new Error('locked')
      }, path)
    ).toThrow('locked')
    expect(readdirSync(folder)).toEqual(['config.json'])
  })
})
