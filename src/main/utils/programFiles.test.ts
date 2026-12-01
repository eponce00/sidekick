import { chmod, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ shell: { openPath: vi.fn(), showItemInFolder: vi.fn() } }))

import { runsAsProgram } from './programFiles'

describe('program files', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  })

  it('lists self-running archives and package files on Windows', async () => {
    for (const name of ['tool.pyz', 'app.msix', 'session.rdp', 'notes.txt']) {
      expect(await runsAsProgram(join(tmpdir(), name), 'win32')).toBe(name !== 'notes.txt')
    }
  })

  it.skipIf(process.platform === 'win32')(
    'uses the executable bit only for scripts and extensionless files',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'program-files-'))
      roots.push(root)
      for (const name of ['report.pdf', 'tool', 'tool.sh']) {
        const path = join(root, name)
        await writeFile(path, 'x', 'utf8')
        await chmod(path, 0o755)
        expect(await runsAsProgram(path, 'linux')).toBe(name !== 'report.pdf')
      }
    }
  )
})
