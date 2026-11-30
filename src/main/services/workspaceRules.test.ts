import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, parse } from 'path'
import {
  beginWorkspaceInstructionScope,
  clearWorkspaceInstructionScope,
  loadWorkspaceRules,
  readGlobalInstructions,
  resetWorkspaceInstructionScope,
  resolveWorkspaceInstructionsForPath,
  writeGlobalInstructions
} from './workspaceRules'

const tempRoots: string[] = []

afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))
  )
})

async function createWorkspace(): Promise<string> {
  const root = await fs.mkdtemp(join(tmpdir(), 'sidekick-rules-'))
  tempRoots.push(root)
  return root
}

describe('loadWorkspaceRules', () => {
  it('loads supported workspace instruction files in deterministic order', async () => {
    const root = await createWorkspace()
    await fs.mkdir(join(root, '.sidekick'))
    await fs.writeFile(join(root, 'AGENTS.md'), 'Run tests before shipping.')
    await fs.writeFile(join(root, 'SIDEKICK.md'), 'Prefer concise UI copy.')
    await fs.writeFile(join(root, '.sidekick', 'rules.md'), 'Never expose secrets.')

    const result = await loadWorkspaceRules(root, root, { includeGlobal: false })

    expect(result.sources).toEqual(['SIDEKICK.md', '.sidekick/rules.md', 'AGENTS.md'])
    expect(result.content).toContain('Run tests before shipping.')
    expect(result.content).toContain('Never expose secrets.')
  })

  it('prefers AGENTS.override.md over AGENTS.md in the same directory', async () => {
    const root = await createWorkspace()
    await fs.writeFile(join(root, 'AGENTS.md'), 'Base instructions')
    await fs.writeFile(join(root, 'AGENTS.override.md'), 'Override instructions')

    const result = await loadWorkspaceRules(root, root, { includeGlobal: false })

    expect(result.sources).toEqual(['AGENTS.override.md'])
    expect(result.content).toContain('Override instructions')
    expect(result.content).not.toContain('Base instructions')
  })

  it('layers AGENTS instructions from the project root to the working directory', async () => {
    const root = await createWorkspace()
    const featureDirectory = join(root, 'packages', 'desktop')
    await fs.mkdir(featureDirectory, { recursive: true })
    await fs.writeFile(join(root, 'AGENTS.md'), 'Project-wide rules')
    await fs.writeFile(join(featureDirectory, 'AGENTS.md'), 'Desktop package rules')

    const result = await loadWorkspaceRules(root, featureDirectory, { includeGlobal: false })

    expect(result.sources).toEqual(['AGENTS.md', 'packages/desktop/AGENTS.md'])
    expect(result.content.indexOf('Project-wide rules')).toBeLessThan(
      result.content.indexOf('Desktop package rules')
    )
  })

  it('rejects a working directory outside the project without walking forever', async () => {
    const root = await createWorkspace()
    const outside = dirname(root)

    await expect(loadWorkspaceRules(root, outside, { includeGlobal: false })).rejects.toThrow(
      'Working directory must be inside the project folder'
    )
  })

  it.runIf(process.platform === 'win32')(
    'rejects cross-drive instruction targets without walking the other drive root forever',
    async () => {
      const root = await createWorkspace()
      const rootDrive = parse(root).root.slice(0, 1).toUpperCase()
      const otherDrive = rootDrive === 'C' ? 'D' : 'C'
      const crossDriveTarget = `${otherDrive}:\\sidekick-outside\\file.ts`
      const scopeId = `test:${root}`
      await beginWorkspaceInstructionScope(scopeId, root)

      await expect(
        resolveWorkspaceInstructionsForPath(scopeId, root, crossDriveTarget, false, true)
      ).rejects.toThrow(`Path is outside the project: ${crossDriveTarget}`)
      clearWorkspaceInstructionScope(scopeId)
    }
  )

  it('loads one global instruction layer before project instructions', async () => {
    const root = await createWorkspace()
    const home = await createWorkspace()
    await fs.mkdir(join(home, '.sidekick'))
    await fs.writeFile(join(home, '.sidekick', 'AGENTS.md'), 'Personal defaults')
    await fs.writeFile(join(root, 'AGENTS.md'), 'Project rules')

    const result = await loadWorkspaceRules(root, root, { homeDirectory: home })

    expect(result.sources).toEqual(['~/.sidekick/AGENTS.md', 'AGENTS.md'])
    expect(result.sourceDetails.map(({ kind }) => kind)).toEqual(['global', 'project'])
  })

  it('loads the custom instructions Settings saves, and loads nothing once they are cleared', async () => {
    const root = await createWorkspace()
    const home = await createWorkspace()
    const options = { homeDirectory: home }

    const saved = await writeGlobalInstructions('Answer in Spanish.', home)
    expect(saved).toMatchObject({
      text: 'Answer in Spanish.',
      displayPath: '~/.sidekick/AGENTS.md'
    })
    expect((await loadWorkspaceRules(root, root, options)).content).toContain('Answer in Spanish.')

    // Settings edits the file the agent already loads, not a second one that would shadow it.
    await fs.writeFile(join(home, '.sidekick', 'AGENTS.override.md'), 'Override')
    expect((await readGlobalInstructions(home)).displayPath).toBe('~/.sidekick/AGENTS.override.md')
    await fs.rm(join(home, '.sidekick', 'AGENTS.override.md'))

    await writeGlobalInstructions('  \n', home)
    expect((await loadWorkspaceRules(root, root, options)).sources).toEqual([])
    await expect(writeGlobalInstructions('x'.repeat(32_001), home)).rejects.toThrow('at most')

    // Clearing empties the file rather than deleting it, so a lower-priority file stays shadowed.
    await fs.mkdir(join(home, '.agents'), { recursive: true })
    await fs.writeFile(join(home, '.agents', 'AGENTS.md'), 'Shared')
    await writeGlobalInstructions('Mine', home)
    await writeGlobalInstructions('', home)
    expect(await fs.readFile(join(home, '.sidekick', 'AGENTS.md'), 'utf8')).toBe('')
    expect((await loadWorkspaceRules(root, root, options)).sources).toEqual([])
  })

  it('delivers nested instructions once and requires a retry before mutation', async () => {
    const root = await createWorkspace()
    const nested = join(root, 'src', 'feature')
    await fs.mkdir(nested, { recursive: true })
    await fs.writeFile(join(root, 'AGENTS.md'), 'Root rules')
    await fs.writeFile(join(nested, 'AGENTS.md'), 'Feature rules')
    const scopeId = `test:${root}`
    await beginWorkspaceInstructionScope(scopeId, root)

    const first = await resolveWorkspaceInstructionsForPath(
      scopeId,
      root,
      'src/feature/file.ts',
      false,
      true
    )
    const duplicate = await resolveWorkspaceInstructionsForPath(
      scopeId,
      root,
      'src/feature/other.ts'
    )
    resetWorkspaceInstructionScope(scopeId)
    const afterCompaction = await resolveWorkspaceInstructionsForPath(
      scopeId,
      root,
      'src/feature/file.ts'
    )
    clearWorkspaceInstructionScope(scopeId)

    expect(first.sources).toEqual(['src/feature/AGENTS.md'])
    expect(first.retryRequired).toBe(true)
    expect(duplicate.content).toBe('')
    expect(afterCompaction.sources).toEqual(['src/feature/AGENTS.md'])
  })
})
