import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyDatabaseSchema, openApplicationDatabase } from '../bootstrap/database'
import {
  configureCommandOutputRoot,
  deleteConversation,
  removeConversationRunHistory,
  removeOrphanedRunHistory
} from './conversationActions'

describe('deleting a chat removes its run journal', () => {
  let db: Database.Database
  const worktrees = {
    worktreeIdFor: () => null,
    changesLostWithChat: async () => 0,
    removeIfUnused: async () => null
  }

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
    const root = mkdtempSync(join(tmpdir(), 'sidekick-command-outputs-'))
    configureCommandOutputRoot(root)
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
    for (const [command, run] of [
      ['cmd-orphan', 'orphan-a'],
      ['cmd-scheduled', 'scheduled']
    ]) {
      db.prepare(
        `INSERT INTO background_tasks (id, run_id, title, command, cwd, status, started_at)
         VALUES (?, ?, 't', 'c', '.', 'completed', 1)`
      ).run(command, run)
      writeFileSync(join(root, `${command}.log`), 'output')
      mkdirSync(join(root, 'scratch', run), { recursive: true })
    }
    try {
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
      expect(
        (db.prepare('SELECT id FROM background_tasks').all() as { id: string }[]).map((t) => t.id)
      ).toEqual(['cmd-scheduled'])
      expect(existsSync(join(root, 'cmd-orphan.log'))).toBe(false)
      expect(existsSync(join(root, 'scratch', 'orphan-a'))).toBe(false)
      expect(existsSync(join(root, 'cmd-scheduled.log'))).toBe(true)
      expect(existsSync(join(root, 'scratch', 'scheduled'))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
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
