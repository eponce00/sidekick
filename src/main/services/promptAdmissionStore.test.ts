import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyDatabaseSchema } from '../bootstrap/database'
import {
  createPastedTextAttachment,
  MAX_PASTED_TEXT_CHARACTERS
} from '../../shared/messageContextAttachments'
import { PromptAdmissionStore } from './promptAdmissionStore'

describe('PromptAdmissionStore', () => {
  let db: Database.Database
  let store: PromptAdmissionStore

  beforeEach(() => {
    db = new Database(':memory:')
    applyDatabaseSchema(db)
    db.prepare(
      'INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run('conversation-1', 'Test', 1, 1)
    store = new PromptAdmissionStore(db)
  })

  afterEach(() => db.close())

  it('persists ordering and atomically admits a pivot before queued prompts', () => {
    store.replace({
      conversationId: 'conversation-1',
      pivot: { id: 'pivot', content: 'steer', mode: 'conversation' },
      queued: [
        { id: 'first', content: 'one', mode: 'research' },
        { id: 'second', content: 'two', mode: 'plan' }
      ]
    })

    expect(store.takeNext('conversation-1')).toMatchObject({ id: 'pivot', behavior: 'pivot' })
    expect(store.takeNext('conversation-1')).toMatchObject({ id: 'first', behavior: 'queue' })
    expect(store.takeNext('conversation-1')).toMatchObject({ id: 'second', behavior: 'queue' })
    expect(store.takeNext('conversation-1')).toBeNull()
  })

  it('replaces a renderer snapshot without resetting original creation time', () => {
    const first = store.replace({
      conversationId: 'conversation-1',
      pivot: null,
      queued: [{ id: 'message', content: 'before', mode: 'conversation' }]
    }).queued[0]
    const second = store.replace({
      conversationId: 'conversation-1',
      pivot: null,
      queued: [{ id: 'message', content: 'after', mode: 'research' }]
    }).queued[0]

    expect(second).toMatchObject({ id: 'message', content: 'after', mode: 'research' })
    expect(second.createdAt).toBe(first.createdAt)
  })

  it('keeps file and folder references with a queued prompt', () => {
    const attachment = {
      id: 'attachment-1',
      kind: 'folder' as const,
      name: 'src',
      relativePath: 'src'
    }
    store.replace({
      conversationId: 'conversation-1',
      pivot: null,
      queued: [
        { id: 'message', content: 'review', attachments: [attachment], mode: 'conversation' }
      ]
    })

    expect(store.takeNext('conversation-1')?.attachments).toEqual([attachment])
  })

  it('checks the attachments of queued and steered messages as saved ones are', () => {
    const paste = (id: string, characters: number) =>
      createPastedTextAttachment('x'.repeat(characters), id)
    const half = MAX_PASTED_TEXT_CHARACTERS / 2
    store.replace({
      conversationId: 'conversation-1',
      pivot: null,
      queued: [
        {
          id: 'fits',
          content: 'two pastes within the limit',
          attachments: [paste('a', half), paste('b', half)],
          mode: 'conversation'
        }
      ]
    })
    expect(store.get('conversation-1', 'fits')?.attachments).toHaveLength(2)

    const tooMuch = [paste('a', half), paste('b', half + 1)]
    const input = (field: 'queued' | 'pivot') => ({
      conversationId: 'conversation-1',
      pivot: null,
      queued: [],
      [field]:
        field === 'queued'
          ? [{ id: 'big', content: 'x', attachments: tooMuch, mode: 'conversation' as const }]
          : { id: 'big', content: 'x', attachments: tooMuch, mode: 'conversation' as const }
    })
    expect(() => store.replace(input('queued'))).toThrow(/Pasted text in one message/)
    expect(() => store.replace(input('pivot'))).toThrow(/Pasted text in one message/)
    // A refused snapshot leaves the saved one as it was.
    expect(store.get('conversation-1', 'fits')).not.toBeNull()
  })

  it('reads and drops one admission once a running reply has taken it in', () => {
    store.replace({
      conversationId: 'conversation-1',
      pivot: { id: 'pivot', content: 'steer', mode: 'conversation' },
      queued: [{ id: 'later', content: 'later', mode: 'conversation' }]
    })

    expect(store.get('conversation-1', 'pivot')).toMatchObject({ content: 'steer' })
    expect(store.get('conversation-2', 'pivot')).toBeNull()
    store.remove('conversation-1', 'pivot')

    expect(store.get('conversation-1', 'pivot')).toBeNull()
    expect(store.takeNext('conversation-1')).toMatchObject({ id: 'later' })
  })
})
