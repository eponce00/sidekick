import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fileChangeApprovalPreview } from './agentFileChangePreview'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sidekick-approval-diff-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('fileChangeApprovalPreview', () => {
  it('shows an edit as a diff against the file on disk without changing it', async () => {
    await writeFile(join(root, 'a.txt'), 'one\ntwo\nthree\n')
    const preview = await fileChangeApprovalPreview(root, 'edit', {
      file_path: 'a.txt',
      old_string: 'two',
      new_string: 'TWO'
    })
    expect(preview?.diff).toContain('-two')
    expect(preview?.diff).toContain('+TWO')
    expect(await readFile(join(root, 'a.txt'), 'utf8')).toBe('one\ntwo\nthree\n')
  })

  it('shows a write to a new path as a new file and a delete as its path and size', async () => {
    const created = await fileChangeApprovalPreview(root, 'write', {
      file_path: 'new.txt',
      content: 'hello\n'
    })
    expect(created?.summary).toBe('Creates new.txt.')
    expect(created?.diff).toContain('+hello')
    await writeFile(join(root, 'old.txt'), '12345')
    const deleted = await fileChangeApprovalPreview(root, 'delete_file', { file_path: 'old.txt' })
    expect(deleted?.facts).toEqual([
      { label: 'File', value: 'old.txt' },
      { label: 'Size', value: '5 bytes' }
    ])
    expect(deleted?.diff).toBeUndefined()
  })

  it('describes a binary or very large file without reading it into a diff', async () => {
    await writeFile(join(root, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0xfe, 0]))
    const binary = await fileChangeApprovalPreview(root, 'write', {
      file_path: 'pic.png',
      content: 'text'
    })
    expect(binary?.diff).toBeUndefined()
    expect(binary?.facts).toContainEqual({ label: 'Note', value: 'Replaces a binary file' })
    await writeFile(join(root, 'big.log'), 'x'.repeat(3 * 1024 * 1024))
    const large = await fileChangeApprovalPreview(root, 'write', {
      file_path: 'big.log',
      content: 'text'
    })
    expect(large?.diff).toBeUndefined()
    expect(large?.facts).toContainEqual({ label: 'Note', value: 'Too large to show a diff' })
  })

  it('shows no delete card for a file with more than one name', async () => {
    await writeFile(join(root, 'real.txt'), 'data')
    await link(join(root, 'real.txt'), join(root, 'alias.txt'))
    expect(
      await fileChangeApprovalPreview(root, 'delete_file', { file_path: 'alias.txt' })
    ).toBeUndefined()
  })

  it('shows nothing for a path outside the project or text that does not match', async () => {
    await writeFile(join(root, 'a.txt'), 'one\n')
    expect(
      await fileChangeApprovalPreview(root, 'write', { file_path: '../escape.txt', content: 'x' })
    ).toBeUndefined()
    expect(
      await fileChangeApprovalPreview(root, 'edit', {
        file_path: 'a.txt',
        old_string: 'missing',
        new_string: 'x'
      })
    ).toBeUndefined()
  })
})
