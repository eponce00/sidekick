import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, relative } from 'path'

type RegisteredHandler = (...args: unknown[]) => unknown

const {
  handlers,
  workspaceState,
  authorize,
  consume,
  trashItem,
  openPath,
  showItemInFolder,
  clipboardWriteText,
  menuPopup,
  menuTemplates,
  menuClosers,
  showOpenDialog,
  showMessageBox
} = vi.hoisted(() => ({
  handlers: new Map<string, RegisteredHandler>(),
  workspaceState: { root: '' },
  authorize: vi.fn(),
  consume: vi.fn(),
  trashItem: vi.fn(),
  openPath: vi.fn(),
  showItemInFolder: vi.fn(),
  clipboardWriteText: vi.fn(),
  menuPopup: vi.fn(),
  showOpenDialog: vi.fn(),
  showMessageBox: vi.fn(),
  menuClosers: [] as Array<() => void>,
  menuTemplates: [] as Array<
    Array<{
      label?: string
      icon?: unknown
      click?: () => void
      submenu?: Array<{ label?: string; click?: () => void }>
    }>
  >
}))

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn() },
  Menu: {
    buildFromTemplate: vi.fn((template) => {
      menuTemplates.push(template)
      return { popup: menuPopup }
    })
  },
  clipboard: { writeText: clipboardWriteText },
  dialog: { showOpenDialog, showMessageBox },
  ipcMain: {
    handle: vi.fn((channel: string, handler: RegisteredHandler) => {
      handlers.set(channel, handler)
    })
  },
  shell: {
    openPath,
    showItemInFolder,
    trashItem
  }
}))

// SideKick draws these menus itself; the main process hands it the template.
vi.mock('../services/appMenus', () => ({
  showAppMenu: vi.fn(
    (
      _contents: unknown,
      template: (typeof menuTemplates)[number],
      _position: unknown,
      onClose?: () => void
    ) => {
      menuTemplates.push(template)
      if (onClose) menuClosers.push(onClose)
      menuPopup()
      return true
    }
  )
}))

vi.mock('./state', () => ({
  appState: {
    mainWindowRef: null
  },
  getStore: () => ({ get: vi.fn(), set: vi.fn() })
}))

vi.mock('./workspaceUtils', () => ({
  getStoredWorkspace: () => workspaceState.root,
  resolveKnownWorkspace: (passedRoot?: string) => passedRoot || workspaceState.root,
  rememberPickedFolder: vi.fn(),
  setStoredWorkspace: vi.fn(),
  assertInsideWorkspace: (target: string, root: string) => {
    const rel = relative(root, target)
    if (rel.startsWith('..')) throw new Error('Path escapes workspace')
  }
}))

vi.mock('../services/workspaceRules', () => ({
  loadWorkspaceRules: vi.fn(),
  beginWorkspaceInstructionScope: vi.fn(),
  resolveWorkspaceInstructionsForPath: vi.fn(),
  resetWorkspaceInstructionScope: vi.fn(),
  clearWorkspaceInstructionScope: vi.fn()
}))
vi.mock('../services/permissionBroker', () => ({ permissionBroker: { authorize, consume } }))
vi.mock('../services/externalOpeners', () => ({
  discoverExternalOpeners: vi.fn().mockResolvedValue([
    {
      id: 'vscode',
      label: 'VS Code',
      kind: 'editor',
      executable: 'Code.exe',
      args: (target: string) => [target]
    }
  ]),
  fileManagerIcon: vi.fn().mockResolvedValue('file-manager-icon')
}))

import { registerWorkspaceHandlers } from './workspace'

type TrashFileHandler = (
  event: unknown,
  passedRoot: string,
  filePath: string
) => Promise<{ ok: boolean; error?: string }>

type ReadFileHandler = (
  event: unknown,
  passedRoot: string,
  filePath: string
) => Promise<{ ok: boolean; content: string | null; error?: string }>

describe('workspace file IPC', () => {
  beforeEach(async () => {
    handlers.clear()
    authorize.mockReset().mockResolvedValue({ approved: true, token: 'approved' })
    consume.mockReset()
    trashItem.mockReset()
    openPath.mockReset().mockResolvedValue('')
    showItemInFolder.mockReset()
    clipboardWriteText.mockReset()
    menuPopup.mockReset()
    showOpenDialog.mockReset()
    showMessageBox.mockReset()
    menuTemplates.length = 0
    workspaceState.root = await mkdtemp(join(tmpdir(), 'sidekick-workspace-'))
    registerWorkspaceHandlers()
  })

  afterEach(async () => {
    await rm(workspaceState.root, { recursive: true, force: true })
  })

  it('returns typed project-relative references from the attachment picker', async () => {
    await mkdir(join(workspaceState.root, 'src'))
    await writeFile(join(workspaceState.root, 'src', 'main.ts'), 'export {}', 'utf8')
    showMessageBox.mockResolvedValue({ response: 0 })
    showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [join(workspaceState.root, 'src', 'main.ts')]
    })

    const handler = handlers.get('workspace:selectContextAttachments') as RegisteredHandler
    const result = (await handler({ sender: {} }, workspaceState.root)) as {
      ok: boolean
      attachments: Array<{ kind: string; relativePath: string }>
    }

    expect(result.ok).toBe(true)
    expect(result.attachments).toMatchObject([{ kind: 'file', relativePath: 'src/main.ts' }])
  })

  it('moves a folder to the trash but never the project folder or Git’s own', async () => {
    const handler = handlers.get('workspace:trashFile') as TrashFileHandler
    await mkdir(join(workspaceState.root, 'notes'))
    await mkdir(join(workspaceState.root, '.git', 'hooks'), { recursive: true })

    expect(await handler({}, workspaceState.root, 'notes')).toEqual({ ok: true })
    expect(trashItem).toHaveBeenLastCalledWith(join(workspaceState.root, 'notes'))

    vi.mocked(trashItem).mockClear()
    for (const refused of ['', '.', '.git', '.git/hooks', '.GIT', 'vendor/lib/.Git']) {
      const result = await handler({}, workspaceState.root, refused)
      expect(result.ok, refused).toBe(false)
    }
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('asks about the path on disk at full strength, whatever the window asks for', async () => {
    const handler = handlers.get('workspace:trashFile') as TrashFileHandler
    await writeFile(join(workspaceState.root, 'draft.md'), 'draft', 'utf8')
    const sender = {}
    authorize.mockResolvedValueOnce({ approved: false })

    expect((await handler({ sender }, workspaceState.root, 'draft.md')).ok).toBe(false)
    expect(authorize).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedAccess: 'confirm',
        details: expect.objectContaining({ filePath: join(workspaceState.root, 'draft.md') })
      }),
      sender
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('moves a broken link in the project to the trash', async () => {
    await mkdir(join(workspaceState.root, 'build', 'run-1'), { recursive: true })
    const link = join(workspaceState.root, 'build', 'latest')
    await symlink(
      join(workspaceState.root, 'build', 'run-1'),
      link,
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await rm(join(workspaceState.root, 'build', 'run-1'), { recursive: true })
    const handler = handlers.get('workspace:trashFile') as TrashFileHandler

    expect(await handler({}, workspaceState.root, 'build/latest')).toEqual({ ok: true })
    expect(trashItem).toHaveBeenLastCalledWith(link)
  })

  it('refuses a path that is not there before asking about it', async () => {
    const handler = handlers.get('workspace:trashFile') as TrashFileHandler

    expect((await handler({}, workspaceState.root, 'gone.txt')).ok).toBe(false)
    expect(authorize).not.toHaveBeenCalled()
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('refuses a path through a link out of the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'sidekick-outside-workspace-'))
    try {
      await writeFile(join(outside, 'kept.txt'), 'kept', 'utf8')
      await symlink(
        outside,
        join(workspaceState.root, 'outside-link'),
        process.platform === 'win32' ? 'junction' : 'dir'
      )
      const handler = handlers.get('workspace:trashFile') as TrashFileHandler
      for (const refused of ['outside-link/kept.txt', 'outside-link']) {
        expect((await handler({}, workspaceState.root, refused)).ok, refused).toBe(false)
      }
      expect(authorize).not.toHaveBeenCalled()
      expect(trashItem).not.toHaveBeenCalled()
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('counts what a folder holds before it goes to the trash', async () => {
    await mkdir(join(workspaceState.root, 'counted', 'inner'), { recursive: true })
    await writeFile(join(workspaceState.root, 'counted', 'a.txt'), 'a', 'utf8')
    await writeFile(join(workspaceState.root, 'counted', 'inner', 'b.txt'), 'b', 'utf8')
    const handler = handlers.get('workspace:countPathItems') as (
      event: unknown,
      root: string,
      folder: string
    ) => Promise<{ count: number; more: boolean }>

    expect(await handler({}, workspaceState.root, 'counted')).toEqual({ count: 3, more: false })
    await expect(handler({}, workspaceState.root, '../outside')).rejects.toThrow()
  })

  it('uses the workspace supplied by the conversation instead of the visible workspace', async () => {
    const backgroundRoot = await mkdtemp(join(tmpdir(), 'sidekick-background-workspace-'))
    try {
      await writeFile(join(workspaceState.root, 'project.txt'), 'visible project', 'utf8')
      await writeFile(join(backgroundRoot, 'project.txt'), 'background project', 'utf8')

      const handler = handlers.get('workspace:readFile') as ReadFileHandler
      const result = await handler({}, backgroundRoot, 'project.txt')

      expect(result.ok).toBe(true)
      expect(result.content).toContain('background project')
      expect(result.content).not.toContain('visible project')
    } finally {
      await rm(backgroundRoot, { recursive: true, force: true })
    }
  })

  it('does not read through a symlink that escapes the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'sidekick-outside-workspace-'))
    try {
      await writeFile(join(outside, 'secret.txt'), 'outside secret', 'utf8')
      await symlink(
        outside,
        join(workspaceState.root, 'outside-link'),
        process.platform === 'win32' ? 'junction' : 'dir'
      )

      const handler = handlers.get('workspace:readFile') as ReadFileHandler
      const result = await handler({}, workspaceState.root, 'outside-link/secret.txt')

      expect(result.ok).toBe(false)
      expect(result.content).toBeNull()
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('copies the project-relative path of a workspace file from its menu', async () => {
    const handler = handlers.get('workspace:showPathMenu') as RegisteredHandler
    const shown = handler({ sender: {} }, 'notes/draft.md', workspaceState.root, false)
    await vi.waitFor(() => expect(menuTemplates).toHaveLength(1))
    menuClosers.at(-1)?.()
    expect(await shown).toBeUndefined()
    menuTemplates[0].find((item) => item.label === 'Copy Project-Relative Path')?.click?.()
    expect(clipboardWriteText).toHaveBeenCalledWith('notes/draft.md')
  })

  it('offers Move to the bin only where asked, and says when it was chosen', async () => {
    const handler = handlers.get('workspace:showPathMenu') as RegisteredHandler
    const binLabel = process.platform === 'win32' ? 'Move to Recycle Bin' : 'Move to Trash'

    const shown = handler({ sender: {} }, 'notes', workspaceState.root, true, true)
    await vi.waitFor(() => expect(menuTemplates).toHaveLength(1))
    const choice = menuTemplates[0].find((item) => item.label === binLabel)
    expect(choice).toBeDefined()
    // A chosen item closes the menu first; the choice still wins.
    menuClosers.at(-1)?.()
    choice?.click?.()
    expect(await shown).toBe('trash')

    // The project folder itself is never offered.
    const root = handler({ sender: {} }, '', workspaceState.root, true, true)
    await vi.waitFor(() => expect(menuTemplates).toHaveLength(2))
    expect(menuTemplates[1].some((item) => item.label === binLabel)).toBe(false)
    menuClosers.at(-1)?.()
    expect(await root).toBeUndefined()
  })

  it('opens a unique nested file when a message only references its basename', async () => {
    await mkdir(join(workspaceState.root, 'src', 'components'), { recursive: true })
    const target = join(workspaceState.root, 'src', 'components', 'lightbox.ts')
    await writeFile(target, 'export {}', 'utf8')
    const handler = handlers.get('workspace:openFileReference') as RegisteredHandler

    const result = await handler({ sender: {} }, 'lightbox.ts', workspaceState.root)

    expect(result).toMatchObject({ ok: true, status: 'opened', path: target })
    expect(openPath).toHaveBeenCalledWith(target)
  })

  it('opens a document but shows a program file in its folder', async () => {
    // Each platform's own script that runs when opened; macOS opens a .sh file in an editor.
    const program = join(
      workspaceState.root,
      process.platform === 'win32'
        ? 'run.cmd'
        : process.platform === 'darwin'
          ? 'run.command'
          : 'run.sh'
    )
    const document = join(workspaceState.root, 'notes.txt')
    await writeFile(program, 'echo', 'utf8')
    await writeFile(document, 'notes', 'utf8')
    const openFile = handlers.get('workspace:openFile') as RegisteredHandler

    await openFile({}, document, workspaceState.root)
    expect(openPath).toHaveBeenCalledWith(document)
    expect(showItemInFolder).not.toHaveBeenCalled()

    openPath.mockClear()
    await openFile({}, program, workspaceState.root)
    expect(openPath).not.toHaveBeenCalled()
    expect(showItemInFolder).toHaveBeenCalledWith(program)
  })

  it('shows a path chooser when a basename matches multiple workspace files', async () => {
    await mkdir(join(workspaceState.root, 'app'), { recursive: true })
    await mkdir(join(workspaceState.root, 'demo'), { recursive: true })
    await writeFile(join(workspaceState.root, 'app', 'main.js'), 'app', 'utf8')
    await writeFile(join(workspaceState.root, 'demo', 'main.js'), 'demo', 'utf8')
    const handler = handlers.get('workspace:openFileReference') as RegisteredHandler

    const result = await handler({ sender: {} }, 'main.js', workspaceState.root)

    expect(result).toMatchObject({ ok: true, status: 'choose' })
    expect(menuTemplates.at(-1)?.map((item) => item.label)).toEqual(['app/main.js', 'demo/main.js'])
    expect(menuPopup).toHaveBeenCalledOnce()
    expect(openPath).not.toHaveBeenCalled()
  })
})

describe('workspace:resolveFileReference', () => {
  beforeEach(async () => {
    handlers.clear()
    workspaceState.root = await mkdtemp(join(tmpdir(), 'sidekick-resolve-'))
    await mkdir(join(workspaceState.root, 'src', 'components'), { recursive: true })
    await writeFile(join(workspaceState.root, 'src', 'components', 'ChatPanel.tsx'), '', 'utf8')
    await writeFile(join(workspaceState.root, 'README.md'), '', 'utf8')
    registerWorkspaceHandlers()
  })

  afterEach(async () => {
    await rm(workspaceState.root, { recursive: true, force: true })
  })

  it('resolves a project-relative path or a bare file name anywhere in the tree', async () => {
    const resolve = handlers.get('workspace:resolveFileReference') as RegisteredHandler
    for (const reference of ['./src/components/ChatPanel.tsx', 'ChatPanel.tsx']) {
      expect(await resolve({}, reference, workspaceState.root)).toEqual({
        ok: true,
        matches: ['src/components/ChatPanel.tsx']
      })
    }
  })

  it('reports a mention the model imagined as unresolved so it stays plain text', async () => {
    const resolve = handlers.get('workspace:resolveFileReference') as RegisteredHandler
    const result = (await resolve({}, 'src/Missing.tsx', workspaceState.root)) as {
      ok: boolean
      matches: string[]
    }
    expect(result).toEqual({ ok: false, matches: [] })
  })
})
