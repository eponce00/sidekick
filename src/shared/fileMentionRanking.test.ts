import { describe, expect, it } from 'vitest'
import { rankFileMentions } from './fileMentionRanking'

describe('rankFileMentions', () => {
  it('ranks nearer files first, and a folder below a file that matches as well', () => {
    const paths = [
      'docs/',
      'web/src/index.css',
      'site/index.html',
      'index.html',
      'index/',
      'web/src/components/IndexCard.tsx',
      'notes/inbox.md'
    ]
    expect(rankFileMentions(paths, 'index')).toEqual([
      'index.html',
      'site/index.html',
      'web/src/index.css',
      'web/src/components/IndexCard.tsx',
      'index/'
    ])
    // Letters in order still match, after every closer match.
    expect(rankFileMentions(paths, 'sih')).toEqual(['site/index.html'])
  })

  it('offers a folder by its own name, and still finds it when its path is typed', () => {
    const paths = ['src/utils/', 'src/utils/a.ts', 'src/main/']
    expect(rankFileMentions(paths, 'utils')[0]).toBe('src/utils/')
    expect(rankFileMentions(paths, 'src/utils/')).toEqual(['src/utils/a.ts', 'src/utils/'])
  })

  it('returns only the best few, in order, however many paths match', () => {
    const paths = Array.from({ length: 50 }, (_, i) => `dir${49 - i}/file.ts`)
    expect(rankFileMentions(paths, 'file', 3)).toEqual([
      'dir0/file.ts',
      'dir1/file.ts',
      'dir2/file.ts'
    ])
  })
})
