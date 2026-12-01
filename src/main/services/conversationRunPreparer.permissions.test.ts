import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PermissionMode } from '../../shared/permissions'
import type { ProviderSettings } from '../../shared/settings'
import { openApplicationDatabase } from '../bootstrap/database'
import type { AgentToolRuntime } from './agentToolRuntime'
import { ConversationGoalStore } from './conversationGoalStore'
import { ConversationRunPreparer } from './conversationRunPreparer'

vi.mock('./computerUseHost', () => ({ computerUseService: () => ({ desktop: true }) }))
vi.mock('./chromeUseHost', () => ({ chromeBrowser: () => ({ browser: true }) }))

const databases: ReturnType<typeof openApplicationDatabase>[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})

/** The permission mode a run's tools receive, stopping preparation right after. */
async function preparedMode(setting: PermissionMode, ceiling: string | null): Promise<unknown> {
  const db = openApplicationDatabase(':memory:')
  databases.push(db)
  db.prepare(
    `INSERT INTO conversations (id, title, created_at, updated_at, permission_ceiling)
     VALUES ('chat', 'Chat', 1, 1, ?)`
  ).run(ceiling)
  const createSession = vi.fn().mockRejectedValue(new Error('stop here'))
  const preparer = new ConversationRunPreparer(
    db,
    { createSession } as unknown as AgentToolRuntime,
    new ConversationGoalStore(db),
    () => ({ commandPermissionMode: setting }) as ProviderSettings,
    () => 'assets'
  )
  await expect(
    preparer.prepare(
      {
        id: 'run',
        conversationId: 'chat',
        assistantMessageId: 'reply',
        model: { id: 'model', name: 'model', provider: 'ollama' }
      },
      async () => undefined
    )
  ).rejects.toThrow('stop here')
  return createSession.mock.calls[0][0].permissionMode
}

/** The desktop and browser tools a run is offered, with both turned on in Settings. */
async function preparedDesktopAndBrowser(
  columns: string,
  values: unknown[],
  starter?: string
): Promise<{ computer?: unknown; chrome?: unknown }> {
  // Open the database before changing the platform: its native loader picks a binary by it.
  const db = openApplicationDatabase(':memory:')
  databases.push(db)
  if (starter) {
    db.prepare(
      `INSERT INTO conversations (id, title, created_at, updated_at, started_by_kind)
       VALUES ('starter', 'Starter', 1, 1, ?)`
    ).run(starter)
  }
  db.prepare(
    `INSERT INTO conversations (id, title, created_at, updated_at, ${columns})
     VALUES ('chat', 'Chat', 1, 1, ${values.map(() => '?').join(', ')})`
  ).run(...values)
  const createSession = vi.fn().mockRejectedValue(new Error('stop here'))
  const preparer = new ConversationRunPreparer(
    db,
    { createSession } as unknown as AgentToolRuntime,
    new ConversationGoalStore(db),
    () => ({ computerUseEnabled: true, chromeUseEnabled: true }) as ProviderSettings,
    () => 'assets'
  )
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    await expect(
      preparer.prepare(
        {
          id: 'run',
          conversationId: 'chat',
          assistantMessageId: 'reply',
          model: { id: 'model', name: 'model', provider: 'ollama' }
        },
        async () => undefined
      )
    ).rejects.toThrow('stop here')
    return createSession.mock.calls[0][0]
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
}

describe('the desktop and the browser in a scheduled chat', () => {
  it('are offered to an ordinary chat', async () => {
    const session = await preparedDesktopAndBrowser('started_by_kind', ['user'])
    expect(session.computer).toBeDefined()
    expect(session.chrome).toBeDefined()
  })

  it('are never offered to a chat a schedule started, with or without a stored ceiling', async () => {
    for (const ceiling of [null, 'always-ask']) {
      const session = await preparedDesktopAndBrowser('started_by_kind, permission_ceiling', [
        'schedule',
        ceiling
      ])
      expect(session.computer).toBeUndefined()
      expect(session.chrome).toBeUndefined()
    }
  })

  it('are never offered to a chat that a schedule’s chat started', async () => {
    const session = await preparedDesktopAndBrowser(
      'started_by_kind, started_by_conversation_id',
      ['session', 'starter'],
      'schedule'
    )
    expect(session.computer).toBeUndefined()
    expect(session.chrome).toBeUndefined()
  })
})

describe('a chat permission ceiling', () => {
  it('narrows the setting for a scheduled chat and the chats it starts', async () => {
    expect(await preparedMode('full-access', 'always-ask')).toBe('always-ask')
    expect(await preparedMode('full-access', 'sensitive-only')).toBe('sensitive-only')
  })

  it('never widens the setting, and chats without one follow it', async () => {
    expect(await preparedMode('always-ask', 'full-access')).toBe('always-ask')
    expect(await preparedMode('sensitive-only', null)).toBe('sensitive-only')
    expect(await preparedMode('sensitive-only', 'not-a-mode')).toBe('sensitive-only')
  })
})
