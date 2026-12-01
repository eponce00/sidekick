import {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  ipcMain,
  dialog,
  shell,
  type OpenDialogOptions,
  type MenuItemConstructorOptions
} from 'electron'
import { basename, dirname, isAbsolute, relative, resolve } from 'path'
import { getStore } from './state'
import {
  getStoredWorkspace,
  resolveKnownWorkspace,
  rememberPickedFolder,
  setStoredWorkspace
} from './workspaceUtils'
import { chatIdForFolder } from '../services/chatFolders'
import { saveUpload } from '../services/attachmentUploads'
import { promises as fs } from 'fs'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import {
  beginWorkspaceInstructionScope,
  clearWorkspaceInstructionScope,
  loadWorkspaceRules,
  readGlobalInstructions,
  resetWorkspaceInstructionScope,
  resolveWorkspaceInstructionsForPath,
  writeGlobalInstructions
} from '../services/workspaceRules'
import { workspacePermissionOperation } from '../../shared/permissions'
import { permissionBroker } from '../services/permissionBroker'
import {
  locateWorkspacePath,
  projectPathForRealPath,
  resolveSecureWorkspacePath,
  workspaceFolders
} from '../utils/workspacePaths'
import { WorkspaceReadService } from '../services/workspaceReadService'
import { listSavedPrompts } from '../services/savedPrompts'
import { discoverExternalOpeners, fileManagerIcon } from '../services/externalOpeners'
import { workspaceWatchers } from '../services/workspaceWatchers'
import type { ProjectContextAttachment } from '../../shared/messageContextAttachments'
import { showAppMenu } from '../services/appMenus'
import { showTrustedDialog } from '../services/trustedDialog'
import { countPathItems } from '../services/pathItems'
import { openProjectPath } from '../utils/programFiles'
import { trashRefusal } from '../../shared/workspaceTrash'
import { rankFileMentions } from '../../shared/fileMentionRanking'

const workspaceReads = new WorkspaceReadService()

// The @ menu searches every file and folder of the project on each keystroke, so a walk is shared
// for a moment instead of repeated. A very large folder is cut off, and the menu says so.
const MENTION_WALK_LIMIT = 100_000
const MENTION_WALK_REUSE_MS = 3_000
type MentionWalk = Promise<{ paths: string[]; limited: boolean }>
// `finishedAt` is set when the walk ends, so a slow walk is reused while it runs instead of
// being repeated. An entry is dropped once the reuse window passes, so no project stays in memory.
const mentionWalks = new Map<string, { finishedAt: number | null; walk: MentionWalk }>()

function walkForMentions(workspaceRoot: string): MentionWalk {
  const reusable = mentionWalks.get(workspaceRoot)
  if (
    reusable &&
    (reusable.finishedAt === null || Date.now() - reusable.finishedAt < MENTION_WALK_REUSE_MS)
  )
    return reusable.walk
  const walk = Promise.all(
    ['', ...workspaceFolders(workspaceRoot).map(({ name }) => name)].map((subPath) =>
      workspaceReads
        .listFiles(workspaceRoot, {
          subPath,
          maxResults: MENTION_WALK_LIMIT,
          ceiling: MENTION_WALK_LIMIT
        })
        .catch(() => ({ files: [] as string[], truncated: false }))
    )
  ).then((listed) => ({
    paths: listed.flatMap(({ files }) => files),
    limited: listed.some(({ truncated }) => truncated)
  }))
  const entry = { finishedAt: null as number | null, walk }
  mentionWalks.set(workspaceRoot, entry)
  const expire = (): void => {
    if (mentionWalks.get(workspaceRoot) === entry) mentionWalks.delete(workspaceRoot)
  }
  void walk.then(() => {
    entry.finishedAt = Date.now()
    setTimeout(expire, MENTION_WALK_REUSE_MS).unref()
  }, expire)
  return walk
}

/** Files matching a pattern in each of the project's folders, the primary first. */
async function listEveryFolder(workspaceRoot: string, glob: string): Promise<string[]> {
  const folders = ['', ...workspaceFolders(workspaceRoot).map(({ name }) => name)]
  const listed = await Promise.all(
    folders.map((subPath) =>
      workspaceReads
        .listFiles(workspaceRoot, { subPath, glob, maxResults: 50 })
        .then((result) => result.files)
        .catch(() => [] as string[])
    )
  )
  return listed.flat()
}

/** A file or folder the user chose, as a reference into the project when it is inside it. */
async function projectReference(
  workspaceRoot: string,
  chosenPath: string
): Promise<ProjectContextAttachment | null> {
  const canonicalPath = await fs.realpath(chosenPath)
  // Any of the project's folders; the path then starts with that folder's name.
  const relativePath = await projectPathForRealPath(workspaceRoot, canonicalPath)
  if (!relativePath || locateWorkspacePath(workspaceRoot, relativePath).path === '') return null
  const stat = await fs.stat(canonicalPath)
  if (!stat.isFile() && !stat.isDirectory()) return null
  return {
    id: randomUUID(),
    kind: stat.isDirectory() ? 'folder' : 'file',
    name: basename(canonicalPath),
    relativePath,
    ...(stat.isFile() ? { size: stat.size } : {})
  }
}

/** A symbolic link or junction whose target no longer exists. */
async function isBrokenLink(path: string): Promise<boolean> {
  // A path that is not there at all is not a link, so it fails later like any other missing path.
  const link = await fs.lstat(path).then(
    (stat) => stat.isSymbolicLink(),
    () => false
  )
  if (!link) return false
  try {
    await fs.stat(path)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

export function registerWorkspaceHandlers(): void {
  // Workspace: native folder picker
  ipcMain.handle('workspace:selectFolder', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      properties: ['openDirectory'],
      title: 'Open Project Folder'
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: null }
    }
    rememberPickedFolder(result.filePaths[0])
    return { canceled: false, path: result.filePaths[0] }
  })

  ipcMain.handle('workspace:selectContextAttachments', async (event, passedRoot: string) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      const win = BrowserWindow.fromWebContents(event.sender)
      const inChatFolder = Boolean(chatIdForFolder(workspaceRoot))
      // A chat with no project takes only files, as copies in its own folder.
      let selectFolder = false
      if (!inChatFolder) {
        const choice = await showTrustedDialog(win, {
          type: 'question' as const,
          title: 'Attach files',
          message: 'Choose files from anywhere, or one folder from this project',
          detail:
            'Project files and folders are read where they are. A file from elsewhere is copied into the project’s .sidekick/uploads folder, which git ignores.',
          buttons: ['Choose files', 'Choose folder', 'Cancel'],
          defaultId: 0,
          cancelId: 2,
          noLink: true
        })
        if (choice.response === 2) return { ok: true, canceled: true, attachments: [] }
        selectFolder = choice.response === 1
      }
      const openOptions: OpenDialogOptions = {
        title: selectFolder ? 'Attach a project folder' : 'Attach files',
        defaultPath: inChatFolder ? app.getPath('documents') : workspaceRoot,
        buttonLabel: 'Attach',
        properties: selectFolder ? ['openDirectory'] : ['openFile', 'multiSelections']
      }
      const selection = win
        ? await dialog.showOpenDialog(win, openOptions)
        : await dialog.showOpenDialog(openOptions)
      if (selection.canceled || !selection.filePaths.length) {
        return { ok: true, canceled: true, attachments: [] }
      }

      const attachments: ProjectContextAttachment[] = []
      for (const selectedPath of selection.filePaths.slice(0, 12)) {
        const reference = inChatFolder ? null : await projectReference(workspaceRoot, selectedPath)
        if (reference) attachments.push(reference)
        else if (selectFolder) throw new Error('Choose a folder inside the current project')
        else {
          const saved = await saveUpload(workspaceRoot, { path: selectedPath })
          attachments.push({ id: randomUUID(), kind: 'file' as const, ...saved })
        }
      }
      return { ok: true, canceled: false, attachments }
    } catch (error) {
      return { ok: false, canceled: false, attachments: [], error: (error as Error).message }
    }
  })

  // Files dropped or pasted on the message box. A project file is read where it is; anything else
  // comes as its bytes and is saved as a copy, so a path from the window is never read as such.
  ipcMain.handle('workspace:attachFiles', async (_event, passedRoot: string, files: unknown) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      if (!Array.isArray(files)) throw new Error('Invalid files')
      const inChatFolder = Boolean(chatIdForFolder(workspaceRoot))
      const attachments: ProjectContextAttachment[] = []
      for (const file of files.slice(0, 12) as Array<Record<string, unknown>>) {
        const name = typeof file?.name === 'string' ? file.name : 'File'
        const reference =
          !inChatFolder && typeof file?.path === 'string' && file.path
            ? await projectReference(workspaceRoot, file.path).catch(() => null)
            : null
        if (reference) attachments.push(reference)
        else if (file?.bytes instanceof Uint8Array) {
          const saved = await saveUpload(workspaceRoot, { name, bytes: file.bytes })
          attachments.push({ id: randomUUID(), kind: 'file' as const, ...saved })
        } else {
          throw new Error(
            inChatFolder
              ? `${name} is a folder; attach the files in it`
              : `${name} is a folder outside the project; attach a folder from inside it`
          )
        }
      }
      return { ok: true, attachments }
    } catch (error) {
      return { ok: false, attachments: [], error: (error as Error).message }
    }
  })

  // Workspace: persist folder path in electron-store
  ipcMain.handle('workspace:getPath', async () => {
    return getStore().get('workspacePath', null) as string | null
  })

  ipcMain.handle('instructions:getGlobal', () => readGlobalInstructions())
  ipcMain.handle('instructions:setGlobal', (_, text: unknown) =>
    writeGlobalInstructions(text as string)
  )

  ipcMain.handle('workspace:getRules', async (_, passedRoot?: string, scopeId?: string) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      const rules = scopeId
        ? await beginWorkspaceInstructionScope(scopeId, workspaceRoot)
        : await loadWorkspaceRules(workspaceRoot)
      return { ok: true, ...rules }
    } catch (error) {
      return {
        ok: false,
        content: '',
        sources: [],
        sourceDetails: [],
        truncated: false,
        error: (error as Error).message
      }
    }
  })

  ipcMain.handle(
    'workspace:resolveRulesForPath',
    async (
      _,
      passedRoot: string,
      targetPath: string,
      scopeId: string,
      isDirectory = false,
      mutation = false
    ) => {
      try {
        const workspaceRoot = resolveKnownWorkspace(passedRoot)
        return {
          ok: true,
          ...(await resolveWorkspaceInstructionsForPath(
            scopeId,
            workspaceRoot,
            targetPath,
            isDirectory,
            mutation
          ))
        }
      } catch (error) {
        return {
          ok: false,
          content: '',
          sources: [],
          sourceDetails: [],
          truncated: false,
          retryRequired: false,
          error: (error as Error).message
        }
      }
    }
  )

  ipcMain.handle('workspace:resetRuleScope', (_event, scopeId: string) => {
    resetWorkspaceInstructionScope(scopeId)
    return { ok: true }
  })

  ipcMain.handle('workspace:clearRuleScope', (_event, scopeId: string) => {
    clearWorkspaceInstructionScope(scopeId)
    return { ok: true }
  })

  ipcMain.handle('workspace:setPath', async (_, folderPath: unknown) => {
    setStoredWorkspace(folderPath)
    return { success: true }
  })

  // Each file tree watches the folder it shows; the reply is that subscription's id.
  ipcMain.handle('workspace:watch', (event, passedRoot: string) =>
    workspaceWatchers.subscribe(resolveKnownWorkspace(passedRoot), event.sender)
  )
  ipcMain.handle('workspace:unwatch', (event, subscriptionId: unknown) => {
    if (typeof subscriptionId === 'string')
      workspaceWatchers.unsubscribe(subscriptionId, event.sender)
  })

  // Every folder of a project, each listed from its own root, for the Files panel and mentions.
  ipcMain.handle('workspace:listProjectFiles', async (_, passedRoot: string) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      const folders = [...workspaceFolders(workspaceRoot)]
      const listed = await Promise.all(
        ['', ...folders.map(({ name }) => name)].map((subPath) =>
          workspaceReads
            .listFiles(workspaceRoot, { subPath, maxResults: 2_000 })
            .catch(() => ({ files: [] as string[], truncated: false }))
        )
      )
      return {
        ok: true,
        folders,
        files: listed.flatMap(({ files }) => files),
        // A folder cut off at the cap shows its late entries as empty folders, so the tree says so.
        truncated: listed.some(({ truncated }) => truncated)
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message, folders: [], files: [], truncated: false }
    }
  })

  // The files and folders of a project that match what follows an @, best first.
  ipcMain.handle('workspace:searchMentions', async (_, passedRoot: string, query: unknown) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      const { paths, limited } = await walkForMentions(workspaceRoot)
      return {
        ok: true,
        paths: rankFileMentions(paths, typeof query === 'string' ? query.slice(0, 500) : ''),
        limited
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message, paths: [], limited: false }
    }
  })

  // Saved prompts come from the open project and the user's home folder; nothing else is read.
  ipcMain.handle('workspace:listPrompts', async (_, passedRoot: string | null) => {
    try {
      const workspaceRoot = passedRoot ? resolveKnownWorkspace(passedRoot) : null
      return { ok: true, prompts: await listSavedPrompts(workspaceRoot) }
    } catch (err) {
      return { ok: false, error: (err as Error).message, prompts: [] }
    }
  })

  // Workspace: read an image for the in-app viewer. Text goes through readFile;
  // this is the only path that hands raw bytes to the renderer, so it is capped
  // and limited to image types by extension.
  ipcMain.handle('workspace:readImage', async (_, passedRoot: string, filePath: string) => {
    const IMAGE_MIME: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      svg: 'image/svg+xml',
      bmp: 'image/bmp',
      ico: 'image/x-icon',
      avif: 'image/avif'
    }
    const MAX_IMAGE_BYTES = 12 * 1024 * 1024
    try {
      if (typeof filePath !== 'string') throw new Error('Invalid file path')
      const mime = IMAGE_MIME[filePath.split('.').pop()?.toLowerCase() ?? '']
      if (!mime) throw new Error('Not an image file')
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      const fullPath = await resolveSecureWorkspacePath(workspaceRoot, filePath)
      const stat = await fs.stat(fullPath)
      if (!stat.isFile()) throw new Error('Not a file')
      if (stat.size > MAX_IMAGE_BYTES) throw new Error('Image is larger than 12 MB')
      const bytes = await fs.readFile(fullPath)
      return { ok: true, dataUrl: `data:${mime};base64,${bytes.toString('base64')}` }
    } catch (err) {
      return { ok: false, error: (err as Error).message, dataUrl: null }
    }
  })

  // Workspace: read file contents
  ipcMain.handle(
    'workspace:readFile',
    async (_, passedRoot: string, filePath: string, startLine?: number, endLine?: number) => {
      try {
        const workspaceRoot = resolveKnownWorkspace(passedRoot)
        return {
          ok: true,
          // The file viewer shows the file's own text; line numbers are for the model.
          ...(await workspaceReads.readFile(workspaceRoot, filePath, {
            startLine,
            endLine,
            numberLines: false
          }))
        }
      } catch (err) {
        return { ok: false, error: (err as Error).message, content: null }
      }
    }
  )

  // Workspace: move a user-selected file or folder to the system Trash / Recycle Bin.
  ipcMain.handle('workspace:trashFile', async (event, passedRoot: string, filePath: string) => {
    try {
      const workspaceRoot = resolveKnownWorkspace(passedRoot)
      if (typeof filePath !== 'string') throw new Error('Invalid file path')
      const located = locateWorkspacePath(workspaceRoot, filePath)
      // A link whose target is gone has nothing to resolve, and trashing it never touches a
      // target, so only the folder holding it must stay inside the project.
      const lexicalPath = resolve(located.root, located.path)
      const broken = await isBrokenLink(lexicalPath)
      // Links are followed, so the path must stay inside its project folder on disk too.
      if (broken) await resolveSecureWorkspacePath(workspaceRoot, dirname(lexicalPath))
      const fullPath = broken
        ? lexicalPath
        : await resolveSecureWorkspacePath(workspaceRoot, filePath)
      const [realRoot, realPath] = broken
        ? [located.root, fullPath]
        : await Promise.all([fs.realpath(located.root), fs.realpath(fullPath)])
      // Each project folder is a root of its own, which never goes to the bin from here. The
      // name on disk is checked too, as Windows answers to other spellings of a folder's name.
      const refusal = trashRefusal(located.path) ?? trashRefusal(relative(realRoot, realPath))
      if (refusal) throw new Error(refusal)
      // SideKick, not the window, decides whether this asks, and the question names the path.
      const operation = workspacePermissionOperation('delete', fullPath, undefined, 'confirm')
      const authorization = await permissionBroker.authorize(operation, event.sender)
      if (!authorization.approved || !authorization.token) {
        return { ok: false, error: 'Moving it to the trash was not approved.' }
      }
      permissionBroker.consume(authorization.token, operation)
      await shell.trashItem(fullPath)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  const resolveShellTarget = async (
    requestedPath: string,
    passedRoot?: string
  ): Promise<string> => {
    const workspaceRoot = passedRoot ? resolveKnownWorkspace(passedRoot) : getStoredWorkspace()
    return resolveSecureWorkspacePath(workspaceRoot, requestedPath)
  }

  // Shell integrations are restricted to the active workspace. In particular,
  // Opening a file never runs it: a program file is shown in its folder instead.
  ipcMain.handle('workspace:openFolder', async (_, folderPath: string, passedRoot?: string) => {
    const error = await openProjectPath(await resolveShellTarget(folderPath, passedRoot))
    if (error) throw new Error(error)
  })
  ipcMain.handle('workspace:openFile', async (_, filePath: string, passedRoot?: string) => {
    const error = await openProjectPath(await resolveShellTarget(filePath, passedRoot))
    if (error) throw new Error(error)
  })
  // Workspace: resolve a file reference from a message to project-relative
  // paths without opening anything. The renderer uses this to decide whether a
  // mention is worth turning into a chip at all, and to open it in-app.
  ipcMain.handle(
    'workspace:resolveFileReference',
    async (_event, fileReference: string, passedRoot?: string) => {
      try {
        if (typeof fileReference !== 'string' || fileReference.length > 4_096) {
          return { ok: false, matches: [] }
        }
        const workspaceRoot = passedRoot ? resolveKnownWorkspace(passedRoot) : getStoredWorkspace()
        const normalizedReference = fileReference.replace(/\\/g, '/').replace(/^\.\//, '')
        if (!isAbsolute(normalizedReference)) {
          const direct = await resolveSecureWorkspacePath(workspaceRoot, normalizedReference).catch(
            () => null
          )
          const directStat = direct
            ? await fs.stat(direct).catch((error: NodeJS.ErrnoException) => {
                if (error.code === 'ENOENT') return null
                throw error
              })
            : null
          if (directStat?.isFile()) return { ok: true, matches: [normalizedReference] }
        }
        const fileName = basename(normalizedReference)
        if (!fileName) return { ok: false, matches: [] }
        const listed = await listEveryFolder(workspaceRoot, `**/${fileName}`)
        const comparable = (value: string): string =>
          process.platform === 'win32' ? value.toLowerCase() : value
        const wantedSuffix = comparable(normalizedReference)
        const matches = listed
          .map((candidate) => candidate.replace(/\\/g, '/'))
          .filter((candidate) => {
            const normalized = comparable(candidate)
            return normalized === wantedSuffix || normalized.endsWith(`/${wantedSuffix}`)
          })
          .slice(0, 20)
        return { ok: matches.length > 0, matches }
      } catch {
        return { ok: false, matches: [] }
      }
    }
  )

  ipcMain.handle(
    'workspace:openFileReference',
    async (event, fileReference: string, passedRoot?: string) => {
      try {
        const workspaceRoot = passedRoot ? resolveKnownWorkspace(passedRoot) : getStoredWorkspace()
        const directTarget = await resolveShellTarget(fileReference, passedRoot)
        const directStat = await fs.stat(directTarget).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        if (directStat?.isFile()) {
          const error = await openProjectPath(directTarget)
          return error
            ? { ok: false, status: 'not_found' as const, error }
            : { ok: true, status: 'opened' as const, path: directTarget }
        }

        if (isAbsolute(fileReference)) {
          return {
            ok: false,
            status: 'not_found' as const,
            error: 'File not found in this project'
          }
        }
        const normalizedReference = fileReference.replace(/\\/g, '/').replace(/^\.\//, '')
        const fileName = basename(normalizedReference)
        const listed = await listEveryFolder(workspaceRoot, `**/${fileName}`)
        const comparable = (value: string): string =>
          process.platform === 'win32' ? value.toLowerCase() : value
        const wantedSuffix = comparable(normalizedReference)
        const matches = listed
          .filter((candidate) => {
            const normalized = comparable(candidate.replace(/\\/g, '/'))
            return normalized === wantedSuffix || normalized.endsWith(`/${wantedSuffix}`)
          })
          .slice(0, 20)

        if (matches.length === 1) {
          const target = await resolveSecureWorkspacePath(workspaceRoot, matches[0])
          const error = await openProjectPath(target)
          return error
            ? { ok: false, status: 'not_found' as const, error }
            : { ok: true, status: 'opened' as const, path: target }
        }
        if (matches.length > 1) {
          const template: MenuItemConstructorOptions[] = matches.map((match) => ({
            label: match,
            click: () => {
              void resolveSecureWorkspacePath(workspaceRoot, match)
                .then((target) => openProjectPath(target))
                .then((error) => {
                  if (error) console.warn('[Workspace] Could not open file reference:', error)
                })
                .catch((error) => console.warn('[Workspace] Could not open file reference:', error))
            }
          }))
          if (!showAppMenu(event.sender, template)) {
            const window = BrowserWindow.fromWebContents(event.sender)
            Menu.buildFromTemplate(template).popup(window ? { window } : undefined)
          }
          return { ok: true, status: 'choose' as const, matches }
        }
        return { ok: false, status: 'not_found' as const, error: 'File not found in this project' }
      } catch (error) {
        return { ok: false, status: 'not_found' as const, error: (error as Error).message }
      }
    }
  )
  // How much a folder holds, for the question before it goes to the Recycle Bin.
  ipcMain.handle('workspace:countPathItems', async (_, passedRoot: string, folderPath: string) => {
    const workspaceRoot = resolveKnownWorkspace(passedRoot)
    return countPathItems(await resolveSecureWorkspacePath(workspaceRoot, folderPath))
  })

  ipcMain.handle('workspace:revealFile', async (_, filePath: string, passedRoot?: string) => {
    shell.showItemInFolder(await resolveShellTarget(filePath, passedRoot))
  })
  ipcMain.handle(
    'workspace:showPathMenu',
    async (
      event,
      requestedPath: string,
      passedRoot?: string,
      isDirectory = false,
      offerTrash = false
    ): Promise<'trash' | undefined> => {
      const workspaceRoot = passedRoot ? resolveKnownWorkspace(passedRoot) : getStoredWorkspace()
      const target = await resolveShellTarget(requestedPath, passedRoot)
      const relativePath = locateWorkspacePath(workspaceRoot, target).path
      // The window asks before it moves anything, so the menu only says which item was chosen.
      let chose: (choice: 'trash' | undefined) => void = () => undefined
      const chosen = new Promise<'trash' | undefined>((resolve) => (chose = resolve))
      const closed = (): void => void setTimeout(() => chose(undefined), 50)
      const trash: MenuItemConstructorOptions[] =
        offerTrash && !trashRefusal(relativePath)
          ? [
              { type: 'separator' },
              {
                label: `Move to ${process.platform === 'win32' ? 'Recycle Bin' : 'Trash'}`,
                click: () => chose('trash')
              }
            ]
          : []
      const revealLabel = process.platform === 'win32' ? 'Show in File Explorer' : 'Show in Folder'
      const [openers, revealIcon] = await Promise.all([
        discoverExternalOpeners(),
        fileManagerIcon()
      ])
      const reveal = {
        label: revealLabel,
        icon: revealIcon,
        click: () => shell.showItemInFolder(target)
      }
      const editors = openers.filter((opener) => opener.kind === 'editor')
      const terminals = openers.filter((opener) => opener.kind === 'terminal')
      const launch = (opener: (typeof openers)[number]): void => {
        const child = spawn(opener.executable, opener.args(target, isDirectory), {
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        })
        child.on('error', (error) =>
          console.warn(`[Workspace] Could not open ${opener.label}:`, error)
        )
        child.unref()
      }
      const primaryEditor = editors[0]
      const template: MenuItemConstructorOptions[] = [
        ...(primaryEditor
          ? [
              {
                label: `Open in ${primaryEditor.label}`,
                icon: primaryEditor.icon,
                click: () => launch(primaryEditor)
              }
            ]
          : []),
        reveal,
        {
          label: 'Open with',
          submenu: [
            ...editors.map((opener) => ({
              label: opener.label,
              icon: opener.icon,
              click: () => launch(opener)
            })),
            ...(editors.length ? [{ type: 'separator' as const }] : []),
            {
              label: 'Default app',
              click: () => {
                void openProjectPath(target).then((error) => {
                  if (error) console.warn('[Workspace] Could not open path:', error)
                })
              }
            },
            ...(!isDirectory && process.platform === 'win32'
              ? [
                  {
                    label: 'Choose another app…',
                    click: () => {
                      const chooser = spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', target], {
                        detached: true,
                        stdio: 'ignore',
                        windowsHide: false
                      })
                      chooser.unref()
                    }
                  }
                ]
              : []),
            ...(terminals.length ? [{ type: 'separator' as const }] : []),
            ...terminals.map((opener) => ({
              label: opener.label,
              icon: opener.icon,
              click: () => launch(opener)
            }))
          ]
        },
        { type: 'separator' },
        {
          label: 'Copy Full Path',
          click: () => clipboard.writeText(target)
        },
        // The project folder itself has no path relative to itself.
        ...(relativePath
          ? [
              {
                label: 'Copy Project-Relative Path',
                click: () => clipboard.writeText(relativePath)
              }
            ]
          : []),
        ...trash
      ]
      if (!showAppMenu(event.sender, template, undefined, closed)) {
        const window = BrowserWindow.fromWebContents(event.sender)
        Menu.buildFromTemplate(template).popup({
          ...(window ? { window } : {}),
          callback: closed
        })
      }
      return chosen
    }
  )
}
