import { afterEach, describe, expect, it, vi } from 'vitest'
import { openApplicationDatabase } from '../bootstrap/database'
import { deleteConversation } from './conversationActions'

const databases: ReturnType<typeof openApplicationDatabase>[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})

function fixture(lostFiles: number) {
  const db = openApplicationDatabase(':memory:')
  databases.push(db)
  db.exec(`
    INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('chat', 'Chat', 1, 1);
    INSERT INTO messages (id, conversation_id, role, content, timestamp)
      VALUES ('message', 'chat', 'user', 'hello', 1);
  `)
  const removeIfUnused = vi.fn(async () => ({ removed: true }))
  const worktrees = {
    worktreeIdFor: () => 'worktree',
    changesLostWithChat: async () => lostFiles,
    removeIfUnused
  }
  const rows = () => ({
    conversations: db.prepare('SELECT COUNT(*) AS n FROM conversations').get() as { n: number },
    messages: db.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }
  })
  return { db, worktrees, removeIfUnused, rows }
}

describe('deleting a chat whose worktree holds uncommitted files', () => {
  it('keeps the chat and the worktree when the user declines', async () => {
    const { db, worktrees, removeIfUnused, rows } = fixture(3)
    const confirm = vi.fn(async () => false)
    expect(await deleteConversation(db, worktrees, 'chat', confirm)).toEqual({ cancelled: true })
    expect(confirm).toHaveBeenCalledWith(3)
    expect(rows()).toEqual({ conversations: { n: 1 }, messages: { n: 1 } })
    expect(removeIfUnused).not.toHaveBeenCalled()
  })

  it('discards the worktree with the chat after a yes', async () => {
    const { db, worktrees, removeIfUnused, rows } = fixture(3)
    await deleteConversation(db, worktrees, 'chat', async () => true)
    expect(rows()).toEqual({ conversations: { n: 0 }, messages: { n: 0 } })
    expect(removeIfUnused).toHaveBeenCalledWith('worktree', { onlyIfClean: false })
  })

  it('keeps a worktree with changes when nobody can be asked', async () => {
    const { db, worktrees, removeIfUnused, rows } = fixture(3)
    await deleteConversation(db, worktrees, 'chat')
    expect(rows().conversations).toEqual({ n: 0 })
    expect(removeIfUnused).toHaveBeenCalledWith('worktree', { onlyIfClean: true })
  })
})
