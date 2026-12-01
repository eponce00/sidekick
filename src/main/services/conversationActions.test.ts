import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyDatabaseSchema } from '../bootstrap/database'
import {
  configureCommandOutputRoot,
  deleteConversation,
  removeConversationRunHistory
} from './conversationActions'

describe('deleting a chat removes its run journal', () => {
  let db: Database.Database
  const worktrees = { worktreeIdFor: () => null, removeIfUnused: async () => null }

  function addRun(id: string, threadId: string, phase: string): void {
    db.prepare(
      `INSERT INTO agent_runs (id, thread_id, surface, phase, provider, model, profile_json,
         started_at, updated_at)
       VALUES (?, ?, 'conversation', ?, 'p', 'm', '{}', 1, 1)`
    ).run(id, threadId, phase)
    db.prepare(
      `INSERT INTO agent_run_events (id, run_id, sequence, type, payload_json, timestamp)
       VALUES (?, ?, 1, 'assistant.delta', '{}', 1)`
    ).run(`${id}:event`, id)
    db.prepare(
      `INSERT INTO workspace_change_events
       (id, run_id, workspace_root, revision, source, changes_json, created_at)
       VALUES (?, ?, 'root', 1, 'tool', '[]', 1)`
    ).run(`${id}:change`, id)
  }

  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

  beforeEach(() => {
    db = new Database(':memory:')
    applyDatabaseSchema(db)
    for (const id of ['gone', 'kept'])
      db.prepare(
        'INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)'
      ).run(id, id)
    addRun('gone-done', 'gone', 'completed')
    addRun('gone-live', 'gone', 'streaming')
    addRun('kept-done', 'kept', 'completed')
  })

  it('deletes a finished run with its events but leaves other chats and a running run', async () => {
    await deleteConversation(db, worktrees, 'gone')
    const runs = db.prepare('SELECT id FROM agent_runs ORDER BY id').all()
    expect(runs).toEqual([{ id: 'gone-live' }, { id: 'kept-done' }])
    expect(count('agent_run_events')).toBe(2)
    expect(count('workspace_change_events')).toBe(2)
  })

  it('deletes every finished run when all chats go', () => {
    removeConversationRunHistory(db, null)
    expect(db.prepare('SELECT id FROM agent_runs').all()).toEqual([{ id: 'gone-live' }])
    expect(count('agent_run_events')).toBe(1)
  })

  it('removes the output files and scratch folders of the finished runs it deletes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sidekick-command-outputs-'))
    try {
      configureCommandOutputRoot(root)
      for (const [command, run] of [
        ['cmd-gone', 'gone-done'],
        ['cmd-kept', 'kept-done']
      ]) {
        db.prepare(
          `INSERT INTO background_tasks (id, run_id, title, command, cwd, status, started_at)
           VALUES (?, ?, 't', 'c', '.', 'completed', 1)`
        ).run(command, run)
        writeFileSync(join(root, `${command}.log`), 'output')
        mkdirSync(join(root, 'scratch', run), { recursive: true })
      }
      await deleteConversation(db, worktrees, 'gone')
      expect(existsSync(join(root, 'cmd-gone.log'))).toBe(false)
      expect(existsSync(join(root, 'scratch', 'gone-done'))).toBe(false)
      expect(existsSync(join(root, 'cmd-kept.log'))).toBe(true)
      expect(existsSync(join(root, 'scratch', 'kept-done'))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps one index over run, type and sequence for the event journal', () => {
    const names = (db.prepare("PRAGMA index_list('agent_run_events')").all() as { name: string }[])
      .map((index) => index.name)
      .filter((name) => name.startsWith('idx_'))
    expect(names).toEqual(['idx_agent_run_events_run_type'])
  })
})
