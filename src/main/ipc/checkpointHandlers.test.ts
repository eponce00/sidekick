import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (...args: unknown[]) => Promise<{ ok: boolean; error?: string }>

const { handlers, authorize, consume, restoreWorkspaceHistory } = vi.hoisted(() => ({
  handlers: new Map<string, Handler>(),
  authorize: vi.fn(),
  consume: vi.fn(),
  restoreWorkspaceHistory: vi.fn()
}))

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn() },
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  shell: {}
}))
vi.mock('../services/checkpoints', () => ({ restoreWorkspaceHistory }))
vi.mock('../services/gitInstaller', () => ({ installGit: vi.fn() }))
vi.mock('../services/permissionBroker', () => ({ permissionBroker: { authorize, consume } }))
vi.mock('../services/trustedDialog', () => ({ showTrustedDialog: vi.fn() }))
vi.mock('./state', () => ({ appState: { gitAvailable: true } }))
vi.mock('./workspaceUtils', () => ({
  resolveKnownWorkspace: (root: unknown) => {
    if (root !== 'C:/project') throw new Error('Unknown workspace')
    return root
  }
}))

import { registerCheckpointHandlers } from './checkpointHandlers'

describe('restoring History from the window', () => {
  beforeEach(() => {
    handlers.clear()
    authorize.mockReset()
    consume.mockReset()
    restoreWorkspaceHistory.mockReset().mockResolvedValue({ ok: true, workspaces: [] })
    registerCheckpointHandlers()
  })

  const restore = (targets: unknown): ReturnType<Handler> =>
    handlers.get('workspace:restoreHistory')!({ sender: {} }, targets)

  it('asks at full strength about the checked folders before restoring', async () => {
    authorize.mockResolvedValue({ approved: true, token: 'approved' })
    expect(await restore([{ workspaceRoot: 'C:/project', hashes: ['abcdef123456'] }])).toEqual({
      ok: true,
      changedFiles: 0
    })
    const operation = authorize.mock.calls[0][0]
    expect(operation).toMatchObject({ kind: 'checkpoint', requestedAccess: 'confirm' })
    expect(operation.details.points).toContain('C:/project')
    expect(consume).toHaveBeenCalledWith('approved', operation)
  })

  it('restores nothing when the user says no', async () => {
    authorize.mockResolvedValue({ approved: false })
    const result = await restore([{ workspaceRoot: 'C:/project', hashes: ['abcdef123456'] }])
    expect(result.ok).toBe(false)
    expect(restoreWorkspaceHistory).not.toHaveBeenCalled()
  })
})
