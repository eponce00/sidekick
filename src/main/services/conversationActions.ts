import { rmSync } from 'fs'
import { join, resolve } from 'path'
import type Database from 'better-sqlite3'
import { conversationTitleVersionForSource } from '../../shared/conversationTitles'
import type { RemoveManagedWorktreeResult } from '../../shared/worktrees'
import { removeChatFolder } from './chatFolders'

/**
 * What the user does to a chat from its menu, shared by the window's handlers and the phone, so
 * both change a chat the same way.
 */

export function setConversationPinned(
  db: Database.Database,
  conversationId: string,
  pinned: boolean
): boolean {
  return (
    db
      .prepare('UPDATE conversations SET is_pinned = ? WHERE id = ?')
      .run(pinned ? 1 : 0, conversationId).changes > 0
  )
}

/** A title the user gave; later automatic titles leave it alone. */
export function renameConversation(
  db: Database.Database,
  conversationId: string,
  title: string,
  now = Date.now()
): boolean {
  return (
    db
      .prepare(
        `UPDATE conversations
         SET title = ?, title_source = 'user', title_version = ?, title_backfill_error = NULL,
             updated_at = ?
         WHERE id = ?`
      )
      .run(title, conversationTitleVersionForSource('user'), now, conversationId).changes === 1
  )
}

let commandOutputRoot: string | null = null

/** Where commands write their output files and scratch folders, so a deleted chat's go too. */
export function configureCommandOutputRoot(root: string): void {
  commandOutputRoot = resolve(root)
}

/** The output files and scratch folders a deleted chat's commands and runs left on disk. */
export type RunHistoryFiles = { commandIds: string[]; runIds: string[] }

const FILE_ID = /^[A-Za-z0-9_-]{1,128}$/

/** Best effort and outside the transaction: a file in use stays until the next delete. */
export function removeRunHistoryFiles({ commandIds, runIds }: RunHistoryFiles): void {
  const root = commandOutputRoot
  if (!root) return
  const paths = [
    ...commandIds.filter((id) => FILE_ID.test(id)).map((id) => join(root, `${id}.log`)),
    ...runIds.filter((id) => FILE_ID.test(id)).map((id) => join(root, 'scratch', id))
  ]
  for (const path of paths) {
    try {
      rmSync(path, { recursive: true, force: true })
    } catch (error) {
      console.warn('[Conversations] Could not remove a command output file:', error)
    }
  }
}

/**
 * Removes the run journal of a deleted chat (one chat, or every chat when no id is given): its
 * runs with their events, todos, plans and prompts, and the command output, change and
 * verification rows keyed to those runs. A run still working keeps its rows, since the kernel is
 * writing to them. Call it inside the transaction that deletes the chat, and pass what it returns
 * to removeRunHistoryFiles once that has committed.
 */
export function removeConversationRunHistory(
  db: Database.Database,
  conversationId: string | null
): RunHistoryFiles {
  const finished = `SELECT id FROM agent_runs
    WHERE phase IN ('completed', 'failed', 'cancelled', 'interrupted')
      AND ${conversationId === null ? 'thread_id IN (SELECT id FROM conversations)' : 'thread_id = @id'}`
  const params = conversationId === null ? {} : { id: conversationId }
  const runIds = (db.prepare(finished).all(params) as { id: string }[]).map((row) => row.id)
  const commandIds = (
    db
      .prepare(
        `SELECT id FROM background_tasks WHERE status != 'running' AND run_id IN (${finished})`
      )
      .all(params) as { id: string }[]
  ).map((row) => row.id)
  db.prepare(`DELETE FROM workspace_change_events WHERE run_id IN (${finished})`).run(params)
  db.prepare(`DELETE FROM workspace_verification_events WHERE run_id IN (${finished})`).run(params)
  db.prepare(
    `DELETE FROM background_tasks WHERE status != 'running' AND run_id IN (${finished})`
  ).run(params)
  // Events, todos, plans and pending prompts go with their run.
  db.prepare(`DELETE FROM agent_runs WHERE id IN (${finished})`).run(params)
  return { commandIds, runIds }
}

/**
 * Deletes a chat and its messages and run journal, and its own folder when it has one; a
 * worktree its last chat leaves behind goes too.
 */
export async function deleteConversation(
  db: Database.Database,
  worktrees: {
    worktreeIdFor: (conversationId: string) => string | null
    removeIfUnused: (id: string) => Promise<RemoveManagedWorktreeResult | null>
  },
  conversationId: string
): Promise<{ worktreeCleanup?: RemoveManagedWorktreeResult }> {
  const worktreeId = worktrees.worktreeIdFor(conversationId)
  const files = db.transaction(() => {
    const removed = removeConversationRunHistory(db, conversationId)
    db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversationId)
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId)
    return removed
  })()
  removeRunHistoryFiles(files)
  try {
    removeChatFolder(conversationId)
  } catch (error) {
    // The next start removes it.
    console.warn('[Conversations] Could not remove the chat’s folder:', error)
  }
  const worktreeCleanup = worktreeId ? await worktrees.removeIfUnused(worktreeId) : null
  return worktreeCleanup ? { worktreeCleanup } : {}
}
