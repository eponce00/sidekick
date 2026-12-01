import { BrowserWindow, dialog, ipcMain } from 'electron'
import { open } from 'fs/promises'
import { randomUUID } from 'crypto'
import { getDb } from './state'
import { resolveKnownWorkspace } from './workspaceUtils'
import { ConversationCompactionStore } from '../services/conversationCompactionStore'
import { ConversationTitleStore } from '../services/conversationTitleStore'
import { loadContextUsageByOutputMessage } from '../services/agentRunContextUsage'
import type { SaveConversationCompactionInput } from '../../shared/conversationCompactions'
import {
  conversationTitleVersionForSource,
  isConversationTitleSource,
  type CompleteConversationTitleBackfillInput,
  type ConversationTitleBackfillIdentity,
  type ConversationTitleUpdateOptions,
  type FailConversationTitleBackfillInput
} from '../../shared/conversationTitles'
import { validateMessageImages } from '../../shared/messageImages'
import { validateMessageContextAttachments } from '../../shared/messageContextAttachments'
import type { ForkConversationInput } from '../../shared/projects'
import { getManagedWorktrees } from './worktrees'
import type { ManagedWorktreeSummary } from '../../shared/worktrees'
import { refreshSessionStatuses, sessionStatusService } from './sessionStatus'
import { existingAgentRuntimeCoordinator } from './agentRuns'
import { isConversationModelId } from '../services/conversationModelStore'
import { createConversation } from '../services/conversationCreation'
import {
  deleteConversation,
  removeConversationRunHistory,
  removeRunHistoryFiles,
  setConversationNotificationsMuted,
  setConversationPinned
} from '../services/conversationActions'
import { copyChatFolder, removeOrphanChatFolders } from '../services/chatFolders'
import { parseHistoryPoints } from '../../shared/workspaceHistory'
import {
  conversationToMarkdown,
  type ConversationExportMessage,
  type ConversationExportResult
} from '../../shared/conversationMarkdown'
import { createDesktopEventPublisher } from './desktopEventPublisher'

const publishDesktopEvent = createDesktopEventPublisher(() => BrowserWindow.getAllWindows())

function parseStoredJson(value: unknown): unknown {
  if (typeof value !== 'string') return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

/** A chat's title as a file name that is valid on every platform. */
function exportFileName(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80)
  return `${name || 'SideKick chat'}.md`
}

/** A message's History points as stored: only well-formed ones, or nothing. */
function checkpointsJson(value: unknown): string | null {
  const points = parseHistoryPoints(value)
  return points.length ? JSON.stringify(points.slice(0, 50)) : null
}

function validBackfillIdentity(input: unknown): input is ConversationTitleBackfillIdentity {
  if (!input || typeof input !== 'object') return false
  const candidate = input as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    candidate.id.length <= 100 &&
    typeof candidate.expectedTitle === 'string' &&
    candidate.expectedTitle.length <= 500
  )
}

export function registerDatabaseHandlers(): void {
  const db = getDb()
  const compactions = new ConversationCompactionStore(db)
  const conversationTitles = new ConversationTitleStore(db)
  const worktrees = getManagedWorktrees()

  ipcMain.handle('conversations:list', async () => {
    // Each chat carries its worktree's folder, so the renderer knows where it works.
    const stmt = db.prepare(
      `SELECT c.*, w.folder_path AS worktree_folder
       FROM conversations c
       LEFT JOIN managed_worktrees w ON w.id = c.worktree_id
       ORDER BY c.is_pinned DESC, c.sidebar_order ASC, c.updated_at DESC`
    )
    return stmt.all()
  })

  ipcMain.handle('conversations:search', async (_, query: string) => {
    const normalized = query.trim()
    if (!normalized) {
      return db
        .prepare(
          `SELECT c.*, w.folder_path AS worktree_folder
           FROM conversations c
           LEFT JOIN managed_worktrees w ON w.id = c.worktree_id
           ORDER BY c.is_pinned DESC, c.updated_at DESC`
        )
        .all()
    }
    const pattern = `%${normalized.replace(/[\\%_]/g, '\\$&')}%`
    // One or two characters match nearly every message, so they search titles only. Longer
    // queries also look in message bodies, stopping at a chat's first hit.
    const bodies = normalized.length >= 3
    return db
      .prepare(
        `SELECT c.*, w.folder_path AS worktree_folder
         FROM conversations c
         LEFT JOIN managed_worktrees w ON w.id = c.worktree_id
         WHERE c.title LIKE @pattern ESCAPE '\\'
           ${
             bodies
               ? `OR EXISTS (SELECT 1 FROM messages m
                    WHERE m.conversation_id = c.id AND m.content LIKE @pattern ESCAPE '\\')`
               : ''
           }
         ORDER BY c.is_pinned DESC, c.updated_at DESC
         LIMIT 100`
      )
      .all({ pattern })
  })

  ipcMain.handle(
    'conversations:create',
    async (
      _,
      title: string,
      projectId?: string | null,
      titleSource?: unknown,
      modelId?: unknown
    ) => {
      // A new chat starts on the model last chosen in any chat, and keeps it.
      return createConversation(db, {
        title,
        projectId: projectId ?? null,
        titleSource: isConversationTitleSource(titleSource) ? titleSource : 'placeholder',
        modelId: isConversationModelId(modelId) ? modelId : null
      })
    }
  )

  ipcMain.handle('conversations:fork', async (_event, input: ForkConversationInput) => {
    if (
      !input ||
      typeof input.sourceId !== 'string' ||
      !['current', 'worktree'].includes(input.workspaceMode) ||
      (input.messageId !== undefined && typeof input.messageId !== 'string')
    ) {
      throw new Error('Invalid conversation fork request')
    }
    const sourceId = input.sourceId
    const source = db
      .prepare(
        `SELECT title, project_id, home_workspace_root, home_project_name, worktree_id, model_id
         FROM conversations WHERE id = ?`
      )
      .get(sourceId) as
      | {
          title: string
          project_id: string | null
          home_workspace_root: string | null
          home_project_name: string | null
          worktree_id: string | null
          model_id: string | null
        }
      | undefined
    if (!source) throw new Error('Conversation not found')

    const boundary = input.messageId
      ? (db
          .prepare('SELECT id, timestamp FROM messages WHERE id = ? AND conversation_id = ?')
          .get(input.messageId, sourceId) as { id: string; timestamp: number } | undefined)
      : undefined
    if (input.messageId && !boundary) throw new Error('Fork message not found in conversation')

    // The fork stays in the source's project. In the current folder it shares the source's
    // worktree, if any; otherwise it gets a new worktree started from the source's commit.
    const targetProjectId = source.project_id
    let targetWorktreeId = source.worktree_id
    let createdWorktree: ManagedWorktreeSummary | null = null
    if (input.workspaceMode === 'worktree') {
      if (!source.project_id) throw new Error('An isolated fork requires a project')
      createdWorktree = await worktrees.create(source.project_id, source.title, {
        fromWorktreeId: source.worktree_id
      })
      targetWorktreeId = createdWorktree.id
    }

    const id = randomUUID()
    const now = Date.now()
    const title = `${source.title} (fork)`
    const placement = db
      .prepare(
        `SELECT COALESCE(MIN(sidebar_order), 0) - 1 AS sidebar_order
         FROM conversations WHERE project_id IS ?`
      )
      .get(targetProjectId) as { sidebar_order: number }
    const allRows = db
      .prepare(
        `SELECT * FROM messages
         WHERE conversation_id = ?
         ORDER BY timestamp ASC`
      )
      .all(sourceId) as Record<string, unknown>[]
    const boundaryIndex = boundary
      ? allRows.findIndex((row) => String(row.id) === boundary.id)
      : allRows.length - 1
    const rows = boundary ? allRows.slice(0, boundaryIndex + 1) : allRows

    try {
      db.transaction(() => {
        db.prepare(
          `INSERT INTO conversations
         (id, title, created_at, updated_at, project_id, title_source, title_version,
          sidebar_order, project_context_version, home_workspace_root, home_project_name,
          worktree_id, forked_from_conversation_id, forked_from_message_id, model_id)
         VALUES (?, ?, ?, ?, ?, 'fork', ?, ?, 0, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          title,
          now,
          now,
          targetProjectId,
          conversationTitleVersionForSource('fork'),
          placement.sidebar_order,
          source.home_workspace_root,
          source.home_project_name,
          targetWorktreeId,
          sourceId,
          boundary?.id ?? null,
          source.model_id
        )
        const insert = db.prepare(
          `INSERT INTO messages
         (id, conversation_id, role, content, thinking, segments, images, attachments, token_usage,
          checkpoints, run_mode, notice_tone, starts_goal, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        const messageIdMap = new Map<string, string>()
        for (const row of rows) {
          const copiedMessageId = randomUUID()
          messageIdMap.set(String(row.id), copiedMessageId)
          insert.run(
            copiedMessageId,
            id,
            row.role,
            row.content,
            row.thinking ?? null,
            row.segments ?? null,
            row.images ?? null,
            row.attachments ?? null,
            row.token_usage ?? null,
            row.checkpoints ?? null,
            row.run_mode === 'research'
              ? 'research'
              : row.run_mode === 'plan'
                ? 'plan'
                : 'conversation',
            row.notice_tone ?? null,
            row.starts_goal === 1 ? 1 : 0,
            row.timestamp
          )
        }
        compactions.copyLatestForFork(sourceId, id, messageIdMap, boundary?.timestamp)
      })()
    } catch (error) {
      if (createdWorktree) await worktrees.discardFresh(createdWorktree.id)
      throw error
    }
    if (!targetProjectId && !targetWorktreeId) {
      try {
        copyChatFolder(sourceId, id)
      } catch (error) {
        console.warn('[Conversations] The fork could not copy its chat’s files:', error)
      }
    }

    return {
      id,
      title,
      created_at: now,
      updated_at: now,
      project_id: targetProjectId,
      is_pinned: 0,
      title_source: 'fork',
      title_version: conversationTitleVersionForSource('fork'),
      sidebar_order: placement.sidebar_order,
      project_context_version: 0,
      home_workspace_root: source.home_workspace_root,
      home_project_name: source.home_project_name,
      worktree_id: targetWorktreeId,
      worktree_folder: targetWorktreeId
        ? (createdWorktree?.folderPath ??
          (
            db
              .prepare('SELECT folder_path FROM managed_worktrees WHERE id = ?')
              .get(targetWorktreeId) as { folder_path: string | null } | undefined
          )?.folder_path ??
          null)
        : null,
      forked_from_conversation_id: sourceId,
      forked_from_message_id: boundary?.id ?? null,
      unread_completion_at: null,
      model_id: source.model_id
    }
  })

  ipcMain.handle('conversations:markRead', async (_, id: string) => {
    const result = db
      .prepare('UPDATE conversations SET unread_completion_at = NULL WHERE id = ?')
      .run(id)
    refreshSessionStatuses([id])
    return { success: result.changes === 1 }
  })

  ipcMain.handle('conversations:setPinned', async (_, id: string, pinned: boolean) => {
    if (typeof id !== 'string' || !id || typeof pinned !== 'boolean') {
      throw new Error('Invalid conversation pin request')
    }
    return { success: setConversationPinned(db, id, pinned) }
  })

  ipcMain.handle('conversations:setNotificationsMuted', async (_, id: string, muted: boolean) => {
    if (typeof id !== 'string' || !id || typeof muted !== 'boolean') {
      throw new Error('Invalid conversation mute request')
    }
    const success = setConversationNotificationsMuted(db, id, muted)
    // The sidebar menu reads the mark from the list, so every window reloads it.
    if (success)
      publishDesktopEvent('conversations:listChanged', { conversationId: id, removed: false })
    return { success }
  })

  ipcMain.handle(
    'conversations:update',
    async (_, id: string, title: string, options?: ConversationTitleUpdateOptions) => {
      const source = isConversationTitleSource(options?.source) ? options.source : 'user'
      const titleVersion = conversationTitleVersionForSource(source)
      const preserveUpdatedAt = options?.preserveUpdatedAt ?? source !== 'user'
      const now = Date.now()
      const result = preserveUpdatedAt
        ? db
            .prepare(
              `UPDATE conversations
               SET title = ?, title_source = ?, title_version = ?, title_backfill_error = NULL
               WHERE id = ?`
            )
            .run(title, source, titleVersion, id)
        : db
            .prepare(
              `UPDATE conversations
               SET title = ?, title_source = ?, title_version = ?,
                   title_backfill_error = NULL, updated_at = ?
               WHERE id = ?`
            )
            .run(title, source, titleVersion, now, id)
      return {
        success: result.changes === 1,
        updatedAt: preserveUpdatedAt ? undefined : now
      }
    }
  )

  ipcMain.handle('conversations:listTitleBackfillCandidates', async (_, limit?: number) => {
    return conversationTitles.listCandidates(typeof limit === 'number' ? limit : undefined)
  })

  ipcMain.handle(
    'conversations:claimTitleBackfill',
    async (_, input: ConversationTitleBackfillIdentity) => {
      if (!validBackfillIdentity(input)) throw new Error('Invalid title backfill identity')
      return { claimed: conversationTitles.claim(input) }
    }
  )

  ipcMain.handle(
    'conversations:completeTitleBackfill',
    async (_, input: CompleteConversationTitleBackfillInput) => {
      if (
        !validBackfillIdentity(input) ||
        typeof input.title !== 'string' ||
        !input.title.trim() ||
        input.title.length > 500 ||
        (input.source !== undefined && input.source !== 'generated' && input.source !== 'fallback')
      ) {
        throw new Error('Invalid completed title backfill')
      }
      return { applied: conversationTitles.complete(input) }
    }
  )

  ipcMain.handle(
    'conversations:failTitleBackfill',
    async (_, input: FailConversationTitleBackfillInput) => {
      if (
        !validBackfillIdentity(input) ||
        typeof input.error !== 'string' ||
        input.error.length > 2_000
      ) {
        throw new Error('Invalid failed title backfill')
      }
      return { recorded: conversationTitles.fail(input) }
    }
  )

  ipcMain.handle(
    'conversations:preserveTitle',
    async (_, input: ConversationTitleBackfillIdentity) => {
      if (!validBackfillIdentity(input)) throw new Error('Invalid title preservation identity')
      return { preserved: conversationTitles.preserve(input) }
    }
  )

  ipcMain.handle('conversations:delete', async (event, id: string) => {
    // SideKick, not the window, asks before a chat's worktree takes uncommitted work with it.
    const result = await deleteConversation(db, worktrees, id, async (files) => {
      const { showTrustedDialog } = await import('../services/trustedDialog')
      const { response } = await showTrustedDialog(BrowserWindow.fromWebContents(event.sender), {
        type: 'warning',
        title: 'Delete chat?',
        message: `Delete this chat and ${files} uncommitted file${files === 1 ? '' : 's'} in its worktree?`,
        detail: 'The files are lost. Commits on its branch stay in the repository.',
        buttons: ['Cancel', 'Delete'],
        cancelId: 0,
        defaultId: 0,
        noLink: true
      })
      return response === 1
    })
    if (result.cancelled) return { success: false, cancelled: true as const }
    refreshSessionStatuses([id])
    return { success: true, ...result }
  })

  // A chat opened and left with nothing said in it does not stay behind in the sidebar. Only a
  // chat nothing has touched goes: no messages, runs, goal, queued prompt, schedule or session
  // link, and its placeholder title.
  ipcMain.handle('conversations:discardIfUntouched', async (_, id: unknown) => {
    if (typeof id !== 'string') return { discarded: false }
    const conversation = db
      .prepare(
        `SELECT worktree_id, title_source, started_by_conversation_id
         FROM conversations WHERE id = ?`
      )
      .get(id) as
      | {
          worktree_id: string | null
          title_source: string | null
          started_by_conversation_id: string | null
        }
      | undefined
    if (
      !conversation ||
      conversation.title_source !== 'placeholder' ||
      conversation.started_by_conversation_id
    ) {
      return { discarded: false }
    }
    const { touched } = db
      .prepare(
        `SELECT EXISTS(SELECT 1 FROM messages WHERE conversation_id = @id)
           OR EXISTS(SELECT 1 FROM agent_runs WHERE thread_id = @id)
           OR EXISTS(SELECT 1 FROM conversation_goals WHERE conversation_id = @id)
           OR EXISTS(SELECT 1 FROM agent_prompt_admissions WHERE conversation_id = @id)
           OR EXISTS(SELECT 1 FROM schedule_runs WHERE conversation_id = @id)
           OR EXISTS(SELECT 1 FROM session_messages WHERE to_conversation_id = @id)
           OR EXISTS(SELECT 1 FROM conversations WHERE started_by_conversation_id = @id)
           AS touched`
      )
      .get({ id }) as { touched: number }
    if (touched) return { discarded: false }
    if (
      conversation.worktree_id &&
      !(await worktrees.discardWithUnusedChat(conversation.worktree_id, id))
    ) {
      return { discarded: false }
    }
    db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
    refreshSessionStatuses([id])
    return { discarded: true }
  })

  ipcMain.handle('conversations:deleteAll', async () => {
    const files = db.transaction(() => {
      const removed = removeConversationRunHistory(db, null)
      db.prepare('DELETE FROM messages').run()
      db.prepare('DELETE FROM conversations').run()
      return removed
    })()
    removeRunHistoryFiles(files)
    removeOrphanChatFolders(db)
    refreshSessionStatuses(
      sessionStatusService()
        ?.statuses()
        .map(({ conversationId }) => conversationId) ?? []
    )
    return { success: true }
  })

  ipcMain.handle('conversations:getMessages', async (_, conversationId: string) => {
    const stmt = db.prepare(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC'
    )
    const rows = stmt.all(conversationId) as Record<string, unknown>[]
    const runUsage = loadContextUsageByOutputMessage(db, conversationId)
    return rows.map((row) => {
      const {
        token_usage,
        images,
        attachments,
        checkpoints,
        run_mode,
        run_id,
        notice_tone,
        starts_goal,
        ...rest
      } = row as Record<string, unknown>
      return {
        ...rest,
        segments: typeof row.segments === 'string' ? JSON.parse(row.segments) : undefined,
        images: typeof images === 'string' ? JSON.parse(images) : undefined,
        attachments: typeof attachments === 'string' ? JSON.parse(attachments) : undefined,
        tokenUsage: (() => {
          const persisted =
            typeof token_usage === 'string'
              ? (JSON.parse(token_usage) as Record<string, unknown>)
              : undefined
          const contextUsage = runUsage.get(String(row.id))
          if (!persisted && !contextUsage) return undefined
          return { ...(persisted ?? {}), ...(contextUsage ?? {}) }
        })(),
        checkpoints: (() => {
          const points = parseHistoryPoints(checkpoints)
          return points.length ? points : undefined
        })(),
        runId: typeof run_id === 'string' ? run_id : undefined,
        runMode:
          run_mode === 'research' ? 'research' : run_mode === 'plan' ? 'plan' : 'conversation',
        noticeTone: notice_tone === 'success' || notice_tone === 'error' ? notice_tone : undefined,
        startsGoal: starts_goal === 1 ? true : undefined
      }
    })
  })

  ipcMain.handle(
    'conversations:exportMarkdown',
    async (event, conversationId: unknown): Promise<ConversationExportResult> => {
      const notFound = { success: false, error: 'That chat could not be found.' }
      if (typeof conversationId !== 'string' || !conversationId) return notFound
      const conversation = db
        .prepare('SELECT title FROM conversations WHERE id = ?')
        .get(conversationId) as { title: string } | undefined
      if (!conversation) return notFound

      const rows = db
        .prepare(
          `SELECT role, content, segments, images, attachments
           FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC`
        )
        .all(conversationId) as Array<Record<string, unknown>>
      const messages: ConversationExportMessage[] = rows.map((row) => ({
        role: String(row.role),
        content: typeof row.content === 'string' ? row.content : '',
        segments: parseStoredJson(row.segments),
        images: parseStoredJson(row.images),
        attachments: parseStoredJson(row.attachments)
      }))

      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: 'Export chat as Markdown',
        defaultPath: exportFileName(conversation.title),
        buttonLabel: 'Export',
        filters: [{ name: 'Markdown', extensions: ['md'] }]
      }
      const selection = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options)
      if (selection.canceled || !selection.filePath) return { success: false, canceled: true }

      try {
        const output = await open(selection.filePath, 'w', 0o600)
        try {
          if (process.platform !== 'win32') await output.chmod(0o600)
          await output.writeFile(
            conversationToMarkdown(conversation.title, messages, new Date()),
            'utf8'
          )
        } finally {
          await output.close()
        }
        return { success: true }
      } catch (error) {
        console.error('[Conversations] Failed to export chat:', error)
        return {
          success: false,
          error: 'SideKick could not save the chat. Choose another location and try again.'
        }
      }
    }
  )

  ipcMain.handle('conversations:getLatestCompaction', async (_, conversationId: string) => {
    if (typeof conversationId !== 'string' || !conversationId || conversationId.length > 100) {
      throw new Error('Invalid conversation ID')
    }
    return compactions.latest(conversationId)
  })

  ipcMain.handle(
    'conversations:saveCompaction',
    async (_, input: SaveConversationCompactionInput) => {
      const validOptionalText = (value: unknown, max: number): boolean =>
        value == null || (typeof value === 'string' && value.length <= max)
      const validCount = (value: unknown): boolean =>
        typeof value === 'number' && Number.isFinite(value) && value >= 0
      if (
        !input ||
        typeof input.conversationId !== 'string' ||
        !input.conversationId ||
        input.conversationId.length > 100 ||
        typeof input.summary !== 'string' ||
        !input.summary.trim() ||
        input.summary.length > 1_000_000 ||
        !validOptionalText(input.compactedThroughMessageId, 100) ||
        !validOptionalText(input.previousCompactionId, 100) ||
        !validOptionalText(input.replyMessageId, 100) ||
        !validCount(input.replyMessagesCovered ?? 0) ||
        !validCount(input.compactedThroughTimestamp ?? 0) ||
        !validCount(input.originalTokens) ||
        !validCount(input.summaryTokens) ||
        !Number.isInteger(input.messagesCompacted) ||
        input.messagesCompacted < 0 ||
        !['model', 'deterministic'].includes(input.strategy) ||
        typeof input.promptVersion !== 'string' ||
        input.promptVersion.length > 100 ||
        typeof input.provider !== 'string' ||
        input.provider.length > 100 ||
        typeof input.model !== 'string' ||
        input.model.length > 500
      ) {
        throw new Error('Invalid conversation compaction')
      }
      return compactions.save(input)
    }
  )

  ipcMain.handle('conversations:saveMessage', async (_, message: Record<string, unknown>) => {
    const stmt = db.prepare(
      `INSERT INTO messages
       (id, conversation_id, role, content, thinking, segments, images, attachments, token_usage,
        checkpoints, run_mode, notice_tone, starts_goal, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const segmentsJson = message.segments ? JSON.stringify(message.segments) : null
    const images = validateMessageImages(message.images)
    const imagesJson = images.length ? JSON.stringify(images) : null
    const attachments = validateMessageContextAttachments(message.attachments)
    const attachmentsJson = attachments.length ? JSON.stringify(attachments) : null
    const tokenUsageJson = message.tokenUsage ? JSON.stringify(message.tokenUsage) : null
    stmt.run(
      message.id,
      message.conversation_id,
      message.role,
      message.content,
      message.thinking || null,
      segmentsJson,
      imagesJson,
      attachmentsJson,
      tokenUsageJson,
      checkpointsJson(message.checkpoints),
      message.runMode === 'research'
        ? 'research'
        : message.runMode === 'plan'
          ? 'plan'
          : 'conversation',
      message.noticeTone === 'success' || message.noticeTone === 'error'
        ? message.noticeTone
        : null,
      message.startsGoal === true ? 1 : 0,
      message.timestamp
    )

    const updateStmt = db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
    updateStmt.run(Date.now(), message.conversation_id)

    return { success: true }
  })

  ipcMain.handle('conversations:updateMessage', async (_, message: Record<string, unknown>) => {
    // Scope every statement to the conversation the caller named. An id that
    // belongs elsewhere must miss loudly rather than rewrite another
    // conversation's message and invalidate the wrong compaction window.
    const existing = db
      .prepare('SELECT timestamp FROM messages WHERE id = ? AND conversation_id = ?')
      .get(message.id, message.conversation_id) as { timestamp: number } | undefined
    if (!existing) throw new Error('Message not found in conversation')
    const stmt = db.prepare(
      `UPDATE messages
       SET content = ?, thinking = ?, segments = ?, images = ?, attachments = ?, token_usage = ?,
           checkpoints = ?, timestamp = ?,
           run_mode = COALESCE(?, run_mode), starts_goal = COALESCE(?, starts_goal)
       WHERE id = ? AND conversation_id = ?`
    )
    const segmentsJson = message.segments ? JSON.stringify(message.segments) : null
    const images = validateMessageImages(message.images)
    const imagesJson = images.length ? JSON.stringify(images) : null
    const attachments = validateMessageContextAttachments(message.attachments)
    const attachmentsJson = attachments.length ? JSON.stringify(attachments) : null
    const tokenUsageJson = message.tokenUsage ? JSON.stringify(message.tokenUsage) : null
    stmt.run(
      message.content,
      message.thinking || null,
      segmentsJson,
      imagesJson,
      attachmentsJson,
      tokenUsageJson,
      checkpointsJson(message.checkpoints),
      message.timestamp,
      // An edit may change the message's mode or whether it starts a goal; other updates keep them.
      message.runMode === 'plan' ||
        message.runMode === 'research' ||
        message.runMode === 'conversation'
        ? message.runMode
        : null,
      typeof message.startsGoal === 'boolean' ? (message.startsGoal ? 1 : 0) : null,
      message.id,
      message.conversation_id
    )

    const updateStmt = db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
    updateStmt.run(Date.now(), message.conversation_id)
    compactions.invalidateFromTimestamp(String(message.conversation_id), existing.timestamp)

    return { success: true }
  })

  ipcMain.handle(
    'conversations:deleteMessagesAfter',
    async (_, conversationId: string, timestamp: number) => {
      const stmt = db.prepare('DELETE FROM messages WHERE conversation_id = ? AND timestamp > ?')
      stmt.run(conversationId, timestamp)
      compactions.invalidateAfterTimestamp(conversationId, timestamp)
      existingAgentRuntimeCoordinator()?.historyRewound(conversationId)

      const updateStmt = db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
      updateStmt.run(Date.now(), conversationId)

      return { success: true }
    }
  )

  ipcMain.handle(
    'conversations:saveSkills',
    async (_, conversationId: string, skillIds: string[]) => {
      const stmt = db.prepare('UPDATE conversations SET active_skills = ? WHERE id = ?')
      stmt.run(JSON.stringify(skillIds), conversationId)
      return { success: true }
    }
  )

  ipcMain.handle('conversations:loadSkills', async (_, conversationId: string) => {
    const row = db
      .prepare('SELECT active_skills FROM conversations WHERE id = ?')
      .get(conversationId) as { active_skills: string | null } | undefined
    if (!row || !row.active_skills) return null
    try {
      return JSON.parse(row.active_skills) as string[]
    } catch {
      return null
    }
  })

  ipcMain.handle('memory:get', async (_, passedRoot?: string) => {
    try {
      const workspacePath = resolveKnownWorkspace(passedRoot)
      const row = db
        .prepare('SELECT content, updated_at FROM workspace_memory WHERE workspace_path = ?')
        .get(workspacePath) as { content: string; updated_at: number } | undefined
      return { ok: true, content: row?.content ?? '', updatedAt: row?.updated_at ?? null }
    } catch (error) {
      return { ok: false, content: '', updatedAt: null, error: (error as Error).message }
    }
  })

  ipcMain.handle('memory:save', async (_, passedRoot: string | undefined, content: string) => {
    try {
      const workspacePath = resolveKnownWorkspace(passedRoot)
      const normalized = content.trim().slice(0, 64_000)
      const updatedAt = Date.now()
      db.prepare(
        `INSERT INTO workspace_memory (workspace_path, content, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(workspace_path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`
      ).run(workspacePath, normalized, updatedAt)
      return { ok: true, content: normalized, updatedAt }
    } catch (error) {
      return { ok: false, content: '', updatedAt: null, error: (error as Error).message }
    }
  })
}
