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

/**
 * A muted chat sends no notification for a finished reply or a failure; approvals and questions
 * still do, so nothing waits on the user unseen.
 */
export function setConversationNotificationsMuted(
  db: Database.Database,
  conversationId: string,
  muted: boolean
): boolean {
  return (
    db
      .prepare('UPDATE conversations SET notifications_muted = ? WHERE id = ?')
      .run(muted ? 1 : 0, conversationId).changes > 0
  )
}

export function isConversationNotificationsMuted(
  db: Database.Database,
  conversationId: string
): boolean {
  const row = db
    .prepare('SELECT notifications_muted FROM conversations WHERE id = ?')
    .get(conversationId) as { notifications_muted: number } | undefined
  return row?.notifications_muted === 1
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
    WHERE phase IN ${FINISHED_PHASES}
      AND ${conversationId === null ? 'thread_id IN (SELECT id FROM conversations)' : 'thread_id = @id'}`
  return deleteRunRows(db, finished, conversationId === null ? {} : { id: conversationId })
}

const FINISHED_PHASES = "('completed', 'failed', 'cancelled', 'interrupted')"

/** `runIds` is a subquery selecting the run ids as one column. */
function deleteRunRows(db: Database.Database, runIds: string, params: object): RunHistoryFiles {
  const runs = (db.prepare(runIds).all(params) as { id: string }[]).map((row) => row.id)
  const commandIds = (
    db
      .prepare(
        `SELECT id FROM background_tasks WHERE status != 'running' AND run_id IN (${runIds})`
      )
      .all(params) as { id: string }[]
  ).map((row) => row.id)
  db.prepare(`DELETE FROM workspace_change_events WHERE run_id IN (${runIds})`).run(params)
  db.prepare(`DELETE FROM workspace_verification_events WHERE run_id IN (${runIds})`).run(params)
  db.prepare(
    `DELETE FROM background_tasks WHERE status != 'running' AND run_id IN (${runIds})`
  ).run(params)
  // Events, todos, plans and pending prompts go with their run.
  db.prepare(`DELETE FROM agent_runs WHERE id IN (${runIds})`).run(params)
  return { commandIds, runIds: runs }
}

/**
 * Removes the run journal of up to `limit` finished runs whose chat is gone, left by chats deleted
 * before deleting a chat cleaned up after it, with their command output files. Runs that belong to no chat stay: a schedule's
 * history still points at its runs, and a run with no chat is its own thread. Returns how many
 * runs went, so a caller can repeat in small batches until none are left.
 */
export function removeOrphanedRunHistory(db: Database.Database, limit: number): number {
  const ids = (
    db
      .prepare(
        `SELECT id FROM agent_runs
         WHERE phase IN ${FINISHED_PHASES}
           AND thread_id NOT IN (SELECT id FROM conversations)
           AND thread_id NOT IN (SELECT id FROM agent_runs)
           AND id NOT IN (SELECT agent_run_id FROM schedule_runs WHERE agent_run_id IS NOT NULL)
         LIMIT ?`
      )
      .all(limit) as { id: string }[]
  ).map((row) => row.id)
  if (!ids.length) return 0
  const files = db.transaction(() =>
    deleteRunRows(db, 'SELECT value AS id FROM json_each(@ids)', { ids: JSON.stringify(ids) })
  )()
  removeRunHistoryFiles(files)
  return ids.length
}

/**
 * Clears the orphaned run journal a little at a time once the window is up, so a large database is
 * neither read nor held for long in one go. `getDb` returns null once the database has closed.
 */
export function scheduleOrphanedRunSweep(
  getDb: () => Database.Database | null,
  options: { delayMs?: number; pauseMs?: number; batchSize?: number } = {}
): void {
  const { delayMs = 20_000, pauseMs = 250, batchSize = 25 } = options
  const step = (): void => {
    const db = getDb()
    if (!db?.open) return
    try {
      if (removeOrphanedRunHistory(db, batchSize) > 0) setTimeout(step, pauseMs).unref()
    } catch (error) {
      console.warn('[Database] Could not clean up old run history:', error)
    }
  }
  setTimeout(step, delayMs).unref()
}

/**
 * Deletes a chat and its messages and run journal, and its own folder when it has one; a
 * worktree its last chat leaves behind goes too. When that worktree holds uncommitted work,
 * `confirmLoss` is asked with how many files would be lost, and the chat stays if the answer is
 * no. Without one, the worktree stays, ownerless, for the user to recover from Worktrees.
 */
export async function deleteConversation(
  db: Database.Database,
  worktrees: {
    worktreeIdFor: (conversationId: string) => string | null
    changesLostWithChat: (conversationId: string) => Promise<number>
    removeIfUnused: (
      id: string,
      options?: { onlyIfClean?: boolean }
    ) => Promise<RemoveManagedWorktreeResult | null>
  },
  conversationId: string,
  confirmLoss?: (files: number) => Promise<boolean>
): Promise<{ worktreeCleanup?: RemoveManagedWorktreeResult; cancelled?: true }> {
  const worktreeId = worktrees.worktreeIdFor(conversationId)
  const lostFiles = worktreeId ? await worktrees.changesLostWithChat(conversationId) : 0
  let discardChanges = false
  if (lostFiles > 0 && confirmLoss) {
    if (!(await confirmLoss(lostFiles))) return { cancelled: true }
    discardChanges = true
  }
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
  const worktreeCleanup = worktreeId
    ? await worktrees.removeIfUnused(worktreeId, { onlyIfClean: lostFiles > 0 && !discardChanges })
    : null
  return worktreeCleanup ? { worktreeCleanup } : {}
}
