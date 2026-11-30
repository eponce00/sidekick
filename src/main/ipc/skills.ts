import { ipcMain, shell } from 'electron'
import { promises as fs } from 'fs'
import { getDb } from './state'
import { ProjectStore } from '../services/projectStore'
import { SkillLibrary } from '../services/skillLibrary'

export function registerSkillHandlers(): void {
  const library = new SkillLibrary()

  // The renderer names a project, never a folder, so it cannot have any folder searched.
  ipcMain.handle('skills:list', async (_, projectId: unknown) => {
    const project =
      typeof projectId === 'string' && projectId && projectId.length <= 100
        ? new ProjectStore(getDb()).get(projectId)
        : undefined
    return library.list(
      project ? [project.folder_path, ...(project.folders ?? []).map(({ path }) => path)] : []
    )
  })

  // Opens the one folder SideKick names, where a new personal skill goes.
  ipcMain.handle('skills:openFolder', async () => {
    const folder = library.personalFolder()
    await fs.mkdir(folder, { recursive: true })
    const error = await shell.openPath(folder)
    return error ? { success: false, error } : { success: true }
  })
}
