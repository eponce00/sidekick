import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyDatabaseSchema } from '../bootstrap/database'
import {
  deleteConversation,
  removeConversationRunHistory,
  removeOrphanedRunHistory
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

  it('sweeps finished runs of chats deleted earlier, in batches, but keeps a schedule run', () => {
    addRun('orphan-a', 'deleted-chat', 'completed')
    addRun('orphan-b', 'deleted-chat', 'failed')
    addRun('orphan-live', 'deleted-chat', 'streaming')
    addRun('scheduled', 'deleted-schedule-chat', 'completed')
    db.prepare(
      `INSERT INTO schedules (id, name, prompt, model_id, cadence, hour, minute, weekday,
         created_at, updated_at) VALUES ('s', 's', 'p', 'm', 'daily', 1, 0, 0, 1, 1)`
    ).run()
    db.prepare(
      `INSERT INTO schedule_runs (id, schedule_id, scheduled_for, outcome, trigger, agent_run_id,
         created_at) VALUES ('sr', 's', 1, 'started', 'schedule', 'scheduled', 1)`
    ).run()
    expect(removeOrphanedRunHistory(db, 1)).toBe(1)
    expect(removeOrphanedRunHistory(db, 10)).toBe(1)
    expect(removeOrphanedRunHistory(db, 10)).toBe(0)
    expect(
      (db.prepare('SELECT id FROM agent_runs ORDER BY id').all() as { id: string }[]).map(
        (run) => run.id
      )
    ).toEqual(['gone-done', 'gone-live', 'kept-done', 'orphan-live', 'scheduled'])
    expect(count('agent_run_events')).toBe(5)
    expect(count('workspace_change_events')).toBe(5)
  })

  it('keeps one index over run, type and sequence for the event journal', () => {
    const names = (db.prepare("PRAGMA index_list('agent_run_events')").all() as { name: string }[])
      .map((index) => index.name)
      .filter((name) => name.startsWith('idx_'))
    expect(names).toEqual(['idx_agent_run_events_run_type'])
  })
})
