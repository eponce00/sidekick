import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { desktopPlatform } from '../shared/platform'
import { isAppCommand } from '../shared/appCommands'
import type { DesktopApi } from './api'
import type { VoiceAPI } from '../shared/voice'

function voiceEvent<T>(channel: string) {
  return (callback: (event: T) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

function voiceApi(): VoiceAPI {
  return {
    getState: () => ipcRenderer.invoke('voice:getState'),
    onState: voiceEvent('voice:state'),
    prioritize: (id) => ipcRenderer.invoke('voice:prioritize', id),
    startDictation: (sessionId) => ipcRenderer.invoke('voice:dictation:start', sessionId),
    pushDictationAudio: (sessionId, samples) =>
      ipcRenderer.send('voice:dictation:audio', sessionId, samples),
    stopDictation: (sessionId) => ipcRenderer.invoke('voice:dictation:stop', sessionId),
    cancelDictation: (sessionId) => ipcRenderer.invoke('voice:dictation:cancel', sessionId),
    onDictationText: voiceEvent('voice:dictation:text'),
    speak: (speechId, text, options) => ipcRenderer.invoke('voice:speak', speechId, text, options),
    stopSpeech: (speechId) => ipcRenderer.invoke('voice:speech:stop', speechId),
    onSpeechAudio: voiceEvent('voice:speech:audio'),
    onSpeechEnd: voiceEvent('voice:speech:end')
  }
}

// Custom APIs for renderer
const api = {
  providers: {
    probe: (target: import('../shared/providerRuntime').ProviderTarget, includeVision?: boolean) =>
      ipcRenderer.invoke('providers:probe', target, includeVision),
    cancelProbe: () => ipcRenderer.invoke('providers:cancelProbe'),
    complete: (request: import('../shared/providerRuntime').ProviderChatRequest) =>
      ipcRenderer.invoke('providers:complete', request),
    discoverModels: (request: import('../shared/providerRuntime').ProviderDiscoveryRequest) =>
      ipcRenderer.invoke('providers:discoverModels', request),
    resolveContext: (target: import('../shared/providerRuntime').ProviderTarget) =>
      ipcRenderer.invoke('providers:resolveContext', target),
    getGenerationStats: (
      target: import('../shared/providerRuntime').ProviderTarget,
      generationId: string
    ) => ipcRenderer.invoke('providers:getGenerationStats', target, generationId),
    onHealthChanged: (
      callback: (change: import('../shared/providerRuntime').ProviderHealthChangedEvent) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/providerRuntime').ProviderHealthChangedEvent
      ): void => callback(change)
      ipcRenderer.on('providers:healthChanged', listener)
      return () => ipcRenderer.removeListener('providers:healthChanged', listener)
    }
  },
  menus: {
    onShow: voiceEvent<import('../shared/appMenus').AppMenuRequest>('menus:show'),
    choose: (token: string, itemId: string) => ipcRenderer.invoke('menus:choose', token, itemId),
    dismiss: (token: string) => ipcRenderer.invoke('menus:dismiss', token)
  },
  chromeUse: {
    status: () => ipcRenderer.invoke('chromeUse:status'),
    setUp: () => ipcRenderer.invoke('chromeUse:setUp'),
    disconnect: () => ipcRenderer.invoke('chromeUse:disconnect')
  },
  computerUse: {
    rememberedApps: () => ipcRenderer.invoke('computerUse:rememberedApps'),
    forgetApp: (path: string) => ipcRenderer.invoke('computerUse:forgetApp', path)
  },
  settings: {
    selectOfficeInterpreter: () => ipcRenderer.invoke('settings:selectOfficeInterpreter'),
    save: (settings: unknown) => ipcRenderer.invoke('settings:save', settings),
    load: () => ipcRenderer.invoke('settings:load'),
    onChanged: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('settings:changed', listener)
      return () => ipcRenderer.removeListener('settings:changed', listener)
    }
  },
  commandLine: {
    status: () => ipcRenderer.invoke('commandLine:status'),
    install: () => ipcRenderer.invoke('commandLine:install')
  },
  memory: {
    get: (workspaceRoot?: string) => ipcRenderer.invoke('memory:get', workspaceRoot),
    save: (workspaceRoot: string, content: string) =>
      ipcRenderer.invoke('memory:save', workspaceRoot, content)
  },
  pinnedModels: {
    save: (models: unknown) => ipcRenderer.invoke('pinnedModels:save', models),
    load: () => ipcRenderer.invoke('pinnedModels:load')
  },
  conversations: {
    list: () => ipcRenderer.invoke('conversations:list'),
    onListChanged: (callback: (change: { conversationId: string; removed: boolean }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: { conversationId: string; removed: boolean }
      ): void => callback(change)
      ipcRenderer.on('conversations:listChanged', listener)
      return () => {
        ipcRenderer.removeListener('conversations:listChanged', listener)
      }
    },
    onMessagesChanged: (callback: (conversationId: string) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: { conversationId: string }
      ): void => callback(change.conversationId)
      ipcRenderer.on('conversations:messagesChanged', listener)
      return () => ipcRenderer.removeListener('conversations:messagesChanged', listener)
    },
    search: (query: string) => ipcRenderer.invoke('conversations:search', query),
    create: (
      title: string,
      projectId?: string | null,
      titleSource?: import('../shared/conversationTitles').ConversationTitleSource,
      modelId?: string
    ) => ipcRenderer.invoke('conversations:create', title, projectId, titleSource, modelId),
    fork: (input: import('../shared/projects').ForkConversationInput) =>
      ipcRenderer.invoke('conversations:fork', input),
    update: (
      id: string,
      title: string,
      options?: import('../shared/conversationTitles').ConversationTitleUpdateOptions
    ) => ipcRenderer.invoke('conversations:update', id, title, options),
    setPinned: (id: string, pinned: boolean) =>
      ipcRenderer.invoke('conversations:setPinned', id, pinned),
    setModel: (id: string, modelId: string) =>
      ipcRenderer.invoke('conversations:setModel', id, modelId),
    listTitleBackfillCandidates: (limit?: number) =>
      ipcRenderer.invoke('conversations:listTitleBackfillCandidates', limit),
    claimTitleBackfill: (
      input: import('../shared/conversationTitles').ConversationTitleBackfillIdentity
    ) => ipcRenderer.invoke('conversations:claimTitleBackfill', input),
    completeTitleBackfill: (
      input: import('../shared/conversationTitles').CompleteConversationTitleBackfillInput
    ) => ipcRenderer.invoke('conversations:completeTitleBackfill', input),
    failTitleBackfill: (
      input: import('../shared/conversationTitles').FailConversationTitleBackfillInput
    ) => ipcRenderer.invoke('conversations:failTitleBackfill', input),
    preserveTitle: (
      input: import('../shared/conversationTitles').ConversationTitleBackfillIdentity
    ) => ipcRenderer.invoke('conversations:preserveTitle', input),
    markRead: (id: string) => ipcRenderer.invoke('conversations:markRead', id),
    delete: (id: string) => ipcRenderer.invoke('conversations:delete', id),
    discardIfUntouched: (id: string) => ipcRenderer.invoke('conversations:discardIfUntouched', id),
    deleteAll: () => ipcRenderer.invoke('conversations:deleteAll'),
    getMessages: (conversationId: string) =>
      ipcRenderer.invoke('conversations:getMessages', conversationId),
    getLatestCompaction: (conversationId: string) =>
      ipcRenderer.invoke('conversations:getLatestCompaction', conversationId),
    saveCompaction: (
      input: import('../shared/conversationCompactions').SaveConversationCompactionInput
    ) => ipcRenderer.invoke('conversations:saveCompaction', input),
    saveMessage: (message: Record<string, unknown>) =>
      ipcRenderer.invoke('conversations:saveMessage', message),
    updateMessage: (message: Record<string, unknown>) =>
      ipcRenderer.invoke('conversations:updateMessage', message),
    deleteMessagesAfter: (conversationId: string, timestamp: number) =>
      ipcRenderer.invoke('conversations:deleteMessagesAfter', conversationId, timestamp),
    saveSkills: (conversationId: string, skillIds: string[]) =>
      ipcRenderer.invoke('conversations:saveSkills', conversationId, skillIds),
    loadSkills: (conversationId: string) =>
      ipcRenderer.invoke('conversations:loadSkills', conversationId)
  },
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    create: (folderPath: string, name?: string) =>
      ipcRenderer.invoke('projects:create', folderPath, name),
    update: (id: string, input: { name?: string; isPinned?: boolean }) =>
      ipcRenderer.invoke('projects:update', id, input),
    updateFolders: (input: import('../shared/projects').UpdateProjectFoldersInput) =>
      ipcRenderer.invoke('projects:updateFolders', input),
    remove: (id: string) => ipcRenderer.invoke('projects:remove', id),
    getConversationContext: (conversationId: string) =>
      ipcRenderer.invoke('projects:getConversationContext', conversationId),
    moveConversation: (input: import('../shared/projects').MoveConversationInput) =>
      ipcRenderer.invoke('projects:moveConversation', input),
    move: (input: import('../shared/projects').MoveProjectInput) =>
      ipcRenderer.invoke('projects:move', input)
  },
  worktrees: {
    list: () => ipcRenderer.invoke('worktrees:list'),
    branchOptions: (projectId: string) => ipcRenderer.invoke('worktrees:branchOptions', projectId),
    createForConversation: (input: import('../shared/worktrees').CreateConversationWorktreeInput) =>
      ipcRenderer.invoke('worktrees:createForConversation', input),
    remove: (id: string) => ipcRenderer.invoke('worktrees:remove', id),
    reveal: (id: string) => ipcRenderer.invoke('worktrees:reveal', id)
  },
  agentRuns: {
    browserWorkspace: (input: import('../shared/browserWorkspace').BrowserWorkspaceRequest) =>
      ipcRenderer.invoke('agentRuns:browserWorkspace', input),
    browserAnnotations: (
      input:
        | { conversationId: string; action: 'list' }
        | {
            conversationId: string
            action: 'take'
            ids: string[]
          }
    ) => ipcRenderer.invoke('agentRuns:browserAnnotations', input),
    onBrowserAnnotationsChanged: (
      callback: (change: import('../shared/browserWorkspace').BrowserAnnotationsChange) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/browserWorkspace').BrowserAnnotationsChange
      ): void => callback(change)
      ipcRenderer.on('agentRuns:browserAnnotationsChanged', listener)
      return () => ipcRenderer.removeListener('agentRuns:browserAnnotationsChanged', listener)
    },
    startConversation: (input: import('../shared/agentRunApi').StartConversationAgentRunInput) =>
      ipcRenderer.invoke('agentRuns:startConversation', input),
    stop: (runId: string) => ipcRenderer.invoke('agentRuns:stop', runId),
    workspaceOccupants: (conversationId: string) =>
      ipcRenderer.invoke('agentRuns:workspaceOccupants', conversationId),
    events: (runId: string, afterSequence?: number) =>
      ipcRenderer.invoke('agentRuns:events', runId, afterSequence),
    latest: (threadId: string) => ipcRenderer.invoke('agentRuns:latest', threadId),
    resolveInteraction: (input: import('../shared/agentRunApi').ResolveAgentInteractionInput) =>
      ipcRenderer.invoke('agentRuns:resolveInteraction', input),
    steer: (input: import('../shared/agentRunApi').SteerConversationRunInput) =>
      ipcRenderer.invoke('agentRuns:steer', input),
    admissionsList: (conversationId: string) =>
      ipcRenderer.invoke('agentRuns:admissionsList', conversationId),
    admissionsReplace: (input: import('../shared/agentRunApi').ReplacePromptAdmissionsInput) =>
      ipcRenderer.invoke('agentRuns:admissionsReplace', input),
    admissionsTakeNext: (conversationId: string) =>
      ipcRenderer.invoke('agentRuns:admissionsTakeNext', conversationId),
    onAdmissionsChanged: (callback: (conversationId: string) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: { conversationId: string }
      ): void => callback(change.conversationId)
      ipcRenderer.on('agentRuns:admissionsChanged', listener)
      return () => ipcRenderer.removeListener('agentRuns:admissionsChanged', listener)
    },
    onEvent: (callback: (change: import('../shared/agentRunApi').AgentRunChangedEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/agentRunApi').AgentRunChangedEvent
      ): void => callback(change)
      ipcRenderer.on('agentRuns:event', listener)
      return () => ipcRenderer.removeListener('agentRuns:event', listener)
    },
    onArtifactDraft: (
      callback: (draft: import('../shared/agentRunApi').AgentArtifactDraft) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        draft: import('../shared/agentRunApi').AgentArtifactDraft
      ): void => callback(draft)
      ipcRenderer.on('agentRuns:artifactDraft', listener)
      return () => ipcRenderer.removeListener('agentRuns:artifactDraft', listener)
    }
  },
  terminal: {
    list: (conversationId: string) => ipcRenderer.invoke('terminal:list', conversationId),
    read: (id: string, offset?: number) => ipcRenderer.invoke('terminal:read', id, offset),
    stop: (id: string) => ipcRenderer.invoke('terminal:stop', id),
    moveToBackground: (id: string) => ipcRenderer.invoke('terminal:moveToBackground', id),
    write: (id: string, data: string) => ipcRenderer.invoke('terminal:write', id, data),
    onEvent: (
      callback: (event: import('../shared/terminalSessions').TerminalSessionEvent) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        event: import('../shared/terminalSessions').TerminalSessionEvent
      ): void => callback(event)
      ipcRenderer.on('terminal:event', listener)
      return () => ipcRenderer.removeListener('terminal:event', listener)
    }
  },
  userTerminal: {
    list: () => ipcRenderer.invoke('userTerminal:list'),
    create: (input: { conversationId: string | null; cols: number; rows: number }) =>
      ipcRenderer.invoke('userTerminal:create', input),
    read: (id: string, offset?: number) => ipcRenderer.invoke('userTerminal:read', id, offset),
    write: (id: string, data: string) => ipcRenderer.invoke('userTerminal:write', id, data),
    resize: (id: string, cols: number, rows: number) =>
      ipcRenderer.invoke('userTerminal:resize', id, cols, rows),
    close: (id: string) => ipcRenderer.invoke('userTerminal:close', id),
    onEvent: (callback: (event: import('../shared/userTerminals').UserTerminalEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        event: import('../shared/userTerminals').UserTerminalEvent
      ): void => callback(event)
      ipcRenderer.on('userTerminal:event', listener)
      return () => ipcRenderer.removeListener('userTerminal:event', listener)
    }
  },
  conversationGoals: {
    current: (conversationId: string) =>
      ipcRenderer.invoke('conversationGoals:current', conversationId),
    create: (input: import('../shared/conversationGoals').CreateConversationGoalInput) =>
      ipcRenderer.invoke('conversationGoals:create', input),
    edit: (input: import('../shared/conversationGoals').UpdateConversationGoalInput) =>
      ipcRenderer.invoke('conversationGoals:edit', input),
    pause: (goalId: string) => ipcRenderer.invoke('conversationGoals:pause', goalId),
    resume: (goalId: string) => ipcRenderer.invoke('conversationGoals:resume', goalId),
    clear: (goalId: string) => ipcRenderer.invoke('conversationGoals:clear', goalId),
    onChanged: (
      callback: (change: import('../shared/conversationGoals').ConversationGoalChangedEvent) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/conversationGoals').ConversationGoalChangedEvent
      ): void => callback(change)
      ipcRenderer.on('conversationGoals:changed', listener)
      return () => ipcRenderer.removeListener('conversationGoals:changed', listener)
    }
  },
  schedules: {
    list: () => ipcRenderer.invoke('schedules:list'),
    create: (input: import('../shared/schedules').ScheduleInput) =>
      ipcRenderer.invoke('schedules:create', input),
    update: (input: import('../shared/schedules').UpdateScheduleInput) =>
      ipcRenderer.invoke('schedules:update', input),
    pause: (id: string) => ipcRenderer.invoke('schedules:pause', id),
    resume: (id: string) => ipcRenderer.invoke('schedules:resume', id),
    delete: (id: string) => ipcRenderer.invoke('schedules:delete', id),
    runNow: (id: string) => ipcRenderer.invoke('schedules:runNow', id),
    runs: (id: string) => ipcRenderer.invoke('schedules:runs', id),
    onChanged: (
      callback: (change: import('../shared/schedules').SchedulesChangedEvent) => void
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/schedules').SchedulesChangedEvent
      ): void => callback(change)
      ipcRenderer.on('schedules:changed', listener)
      return () => ipcRenderer.removeListener('schedules:changed', listener)
    }
  },
  companion: {
    status: () => ipcRenderer.invoke('companion:status'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('companion:setEnabled', enabled),
    newCode: () => ipcRenderer.invoke('companion:newCode'),
    removeDevice: (deviceId: string) => ipcRenderer.invoke('companion:removeDevice', deviceId),
    onChanged: (callback: (status: import('../shared/companion').CompanionStatus) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: import('../shared/companion').CompanionStatus
      ): void => callback(status)
      ipcRenderer.on('companion:changed', listener)
      return () => ipcRenderer.removeListener('companion:changed', listener)
    }
  },
  sessions: {
    statuses: () => ipcRenderer.invoke('sessions:statuses'),
    family: (conversationId: string) => ipcRenderer.invoke('sessions:family', conversationId),
    messages: (conversationId: string, options?: { limit?: number; beforeCreatedAt?: number }) =>
      ipcRenderer.invoke('sessions:messages', conversationId, options),
    markMessagesRead: (conversationId: string) =>
      ipcRenderer.invoke('sessions:markMessagesRead', conversationId),
    attachment: (id: string) => ipcRenderer.invoke('sessions:attachment', id),
    start: (input: import('../shared/sessions').StartSessionsInput) =>
      ipcRenderer.invoke('sessions:start', input),
    proposals: (conversationId: string) => ipcRenderer.invoke('sessions:proposals', conversationId),
    startProposal: (
      id: string,
      overrides?: Partial<import('../shared/sessions').StartSessionSpec>
    ) => ipcRenderer.invoke('sessions:startProposal', id, overrides),
    dismissProposal: (id: string) => ipcRenderer.invoke('sessions:dismissProposal', id),
    stop: (conversationId: string) => ipcRenderer.invoke('sessions:stop', conversationId),
    archive: (conversationId: string, options?: { family?: boolean }) =>
      ipcRenderer.invoke('sessions:archive', conversationId, options),
    unarchive: (conversationId: string) => ipcRenderer.invoke('sessions:unarchive', conversationId),
    detach: (conversationId: string) => ipcRenderer.invoke('sessions:detach', conversationId),
    interrupted: (managerConversationId?: string) =>
      ipcRenderer.invoke('sessions:interrupted', managerConversationId),
    resume: (conversationId: string) => ipcRenderer.invoke('sessions:resume', conversationId),
    grants: (conversationId: string) => ipcRenderer.invoke('sessions:grants', conversationId),
    grantProject: (conversationId: string, projectId: string) =>
      ipcRenderer.invoke('sessions:grantProject', conversationId, projectId),
    revokeProject: (conversationId: string, projectId: string) =>
      ipcRenderer.invoke('sessions:revokeProject', conversationId, projectId),
    onChanged: (callback: (change: import('../shared/sessions').SessionsChangedEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        change: import('../shared/sessions').SessionsChangedEvent
      ): void => callback(change)
      ipcRenderer.on('sessions:changed', listener)
      return () => ipcRenderer.removeListener('sessions:changed', listener)
    }
  },
  mcp: {
    listTools: () => ipcRenderer.invoke('mcp:listTools'),
    authenticate: (serverId: string) => ipcRenderer.invoke('mcp:authenticate', serverId),
    approve: (serverId: string) => ipcRenderer.invoke('mcp:approve', serverId),
    disconnect: (serverId: string) => ipcRenderer.invoke('mcp:disconnect', serverId)
  },
  skills: {
    list: (projectId: string | null) => ipcRenderer.invoke('skills:list', projectId),
    openFolder: () => ipcRenderer.invoke('skills:openFolder')
  },
  permissions: {
    authorize: (operation: import('../shared/permissions').PermissionOperation) =>
      ipcRenderer.invoke('permissions:authorize', operation)
  },
  browserNetwork: {
    list: () => ipcRenderer.invoke('browserNetwork:list'),
    revoke: (origin: string) => ipcRenderer.invoke('browserNetwork:revoke', origin),
    certificates: () => ipcRenderer.invoke('browserNetwork:certificates'),
    revokeCertificate: (origin: string) =>
      ipcRenderer.invoke('browserNetwork:revokeCertificate', origin)
  },
  // Names a browser and a profile it was shown; never a path, and nothing secret comes back.
  browserLibrary: {
    importSources: () => ipcRenderer.invoke('browserLibrary:importSources'),
    browserIcon: (browser: string) => ipcRenderer.invoke('browserLibrary:browserIcon', browser),
    previewImport: (browser: string, profileId: string) =>
      ipcRenderer.invoke('browserLibrary:previewImport', browser, profileId),
    runImport: (request: import('../shared/browserLibrary').BrowserImportRequest) =>
      ipcRenderer.invoke('browserLibrary:runImport', request),
    importBookmarksFile: () => ipcRenderer.invoke('browserLibrary:importBookmarksFile'),
    sources: () => ipcRenderer.invoke('browserLibrary:sources'),
    suggest: (query: string) => ipcRenderer.invoke('browserLibrary:suggest', query),
    remove: (sourceId?: string) => ipcRenderer.invoke('browserLibrary:remove', sourceId)
  },
  // Set and replace only: no call returns a stored value.
  credentials: {
    status: () => ipcRenderer.invoke('credentials:status'),
    list: () => ipcRenderer.invoke('credentials:list'),
    save: (input: import('../shared/credentials').CredentialSaveInput) =>
      ipcRenderer.invoke('credentials:save', input),
    delete: (id: string) => ipcRenderer.invoke('credentials:delete', id),
    events: (credentialId?: string) => ipcRenderer.invoke('credentials:events', credentialId),
    onChanged: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('credentials:changed', listener)
      return () => ipcRenderer.removeListener('credentials:changed', listener)
    }
  },
  pullRequests: {
    getStatus: (workspaceRoot: string) =>
      ipcRenderer.invoke('pullRequests:getStatus', workspaceRoot)
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    isFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
    onMaximizedChange: (callback: (maximized: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: unknown): void => {
        if (typeof maximized === 'boolean') callback(maximized)
      }
      ipcRenderer.on('window:maximized-changed', listener)
      return () => ipcRenderer.removeListener('window:maximized-changed', listener)
    },
    onFullScreenChange: (callback: (fullScreen: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, fullScreen: unknown): void => {
        if (typeof fullScreen === 'boolean') callback(fullScreen)
      }
      ipcRenderer.on('window:fullscreen-changed', listener)
      return () => ipcRenderer.removeListener('window:fullscreen-changed', listener)
    }
  },
  panelWindows: {
    open: (entry) => ipcRenderer.invoke('panelWindows:open', entry),
    list: () => ipcRenderer.invoke('panelWindows:list'),
    focus: (entry) => ipcRenderer.invoke('panelWindows:focus', entry),
    dock: () => ipcRenderer.send('panelWindows:dock'),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, entries: unknown): void => {
        if (Array.isArray(entries)) callback(entries)
      }
      ipcRenderer.on('panelWindows:changed', listener)
      return () => ipcRenderer.removeListener('panelWindows:changed', listener)
    },
    onDocked: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        entry: import('../shared/panelWindows').PanelWindowEntry
      ): void => callback(entry)
      ipcRenderer.on('panelWindows:docked', listener)
      return () => ipcRenderer.removeListener('panelWindows:docked', listener)
    }
  } satisfies import('../shared/panelWindows').PanelWindowsAPI,
  notification: {
    show: (request: import('../shared/desktopNotifications').DesktopNotificationRequest) =>
      ipcRenderer.invoke('notification:show', request)
  },
  siteIcons: {
    get: (url: string) => ipcRenderer.invoke('siteIcons:get', url)
  },
  app: {
    platform: desktopPlatform(process.platform),
    onCommand: (callback: (command: import('../shared/appCommands').AppCommand) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, command: unknown): void => {
        if (isAppCommand(command)) callback(command)
      }
      ipcRenderer.on('app:command', listener)
      return () => ipcRenderer.removeListener('app:command', listener)
    },
    onOpenConversation: (callback: (conversationId: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, id: unknown): void => {
        if (typeof id === 'string' && id) callback(id)
      }
      ipcRenderer.on('app:openConversation', listener)
      return () => ipcRenderer.removeListener('app:openConversation', listener)
    },
    onOpenProviderKey: (callback: (providerInstanceId: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, id: unknown): void => {
        if (typeof id === 'string' && id) callback(id)
      }
      ipcRenderer.on('app:openProviderKey', listener)
      return () => ipcRenderer.removeListener('app:openProviderKey', listener)
    },
    onOpenCredential: (
      callback: (request: import('../shared/credentials').CredentialRequest) => void
    ) => {
      const listener = (_event: Electron.IpcRendererEvent, request: unknown): void => {
        const value = request as Partial<import('../shared/credentials').CredentialRequest>
        if (value && typeof value.alias === 'string' && value.alias) {
          callback({
            alias: value.alias,
            ...(typeof value.description === 'string' ? { description: value.description } : {}),
            ...(value.kind === 'secret' || value.kind === 'sign_in' ? { kind: value.kind } : {})
          })
        }
      }
      ipcRenderer.on('app:openCredential', listener)
      return () => ipcRenderer.removeListener('app:openCredential', listener)
    }
  },
  appUpdates: {
    getState: () => ipcRenderer.invoke('appUpdates:getState'),
    check: () => ipcRenderer.invoke('appUpdates:check'),
    install: () => ipcRenderer.invoke('appUpdates:install'),
    openRelease: () => ipcRenderer.invoke('appUpdates:openRelease'),
    onState: (callback: (state: import('../shared/appUpdates').AppUpdateState) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        state: import('../shared/appUpdates').AppUpdateState
      ): void => callback(state)
      ipcRenderer.on('appUpdates:state', listener)
      return () => ipcRenderer.removeListener('appUpdates:state', listener)
    }
  },
  voice: voiceApi(),
  support: {
    export: () => ipcRenderer.invoke('support:exportDiagnostics')
  },
  clipboard: {
    writeText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text)
  },
  workspace: {
    selectFolder: () => ipcRenderer.invoke('workspace:selectFolder'),
    selectContextAttachments: (workspaceRoot: string) =>
      ipcRenderer.invoke('workspace:selectContextAttachments', workspaceRoot),
    attachFiles: (
      workspaceRoot: string,
      files: Array<{ name: string; path?: string; bytes?: Uint8Array }>
    ) => ipcRenderer.invoke('workspace:attachFiles', workspaceRoot, files),
    pathForFile: (file: File) => webUtils.getPathForFile(file),
    getPath: () => ipcRenderer.invoke('workspace:getPath'),
    getRules: (workspaceRoot?: string, scopeId?: string) =>
      ipcRenderer.invoke('workspace:getRules', workspaceRoot, scopeId),
    getGlobalInstructions: () => ipcRenderer.invoke('instructions:getGlobal'),
    setGlobalInstructions: (text: string) => ipcRenderer.invoke('instructions:setGlobal', text),
    resolveRulesForPath: (
      workspaceRoot: string,
      targetPath: string,
      scopeId: string,
      isDirectory?: boolean,
      mutation?: boolean
    ) =>
      ipcRenderer.invoke(
        'workspace:resolveRulesForPath',
        workspaceRoot,
        targetPath,
        scopeId,
        isDirectory,
        mutation
      ),
    resetRuleScope: (scopeId: string) => ipcRenderer.invoke('workspace:resetRuleScope', scopeId),
    clearRuleScope: (scopeId: string) => ipcRenderer.invoke('workspace:clearRuleScope', scopeId),
    setPath: (folderPath: string | null) => ipcRenderer.invoke('workspace:setPath', folderPath),
    listFiles: (workspaceRoot: string, subPath?: string, glob?: string) =>
      ipcRenderer.invoke('workspace:listFiles', workspaceRoot, subPath, glob),
    listProjectFiles: (workspaceRoot: string) =>
      ipcRenderer.invoke('workspace:listProjectFiles', workspaceRoot),
    listPrompts: (workspaceRoot: string | null) =>
      ipcRenderer.invoke('workspace:listPrompts', workspaceRoot),
    readFile: (workspaceRoot: string, filePath: string, startLine?: number, endLine?: number) =>
      ipcRenderer.invoke('workspace:readFile', workspaceRoot, filePath, startLine, endLine),
    readImage: (workspaceRoot: string, filePath: string) =>
      ipcRenderer.invoke('workspace:readImage', workspaceRoot, filePath),
    resolveFileReference: (fileReference: string, workspaceRoot?: string) =>
      ipcRenderer.invoke('workspace:resolveFileReference', fileReference, workspaceRoot),
    searchFiles: (
      workspaceRoot: string,
      searchPath: string,
      regexPattern: string,
      filePattern?: string,
      contextLines?: number
    ) =>
      ipcRenderer.invoke(
        'workspace:searchFiles',
        workspaceRoot,
        searchPath,
        regexPattern,
        filePattern,
        contextLines
      ),
    trashFile: (
      workspaceRoot: string,
      filePath: string,
      authorization: import('../shared/types').WorkspaceMutationAuthorization
    ) => ipcRenderer.invoke('workspace:trashFile', workspaceRoot, filePath, authorization),
    gitAvailable: (lookAgain?: boolean) => ipcRenderer.invoke('workspace:gitAvailable', lookAgain),
    installGit: () => ipcRenderer.invoke('workspace:installGit'),
    beginHistoryCapture: (workspaceRoot: string, conversationId: string, agentMessageId: string) =>
      ipcRenderer.invoke(
        'workspace:beginHistoryCapture',
        workspaceRoot,
        conversationId,
        agentMessageId
      ),
    discardHistoryCapture: (captureId: string) =>
      ipcRenderer.invoke('workspace:discardHistoryCapture', captureId),
    createCheckpoint: (workspaceRoot: string, message: string, captureId?: string) =>
      ipcRenderer.invoke('workspace:createCheckpoint', workspaceRoot, message, captureId),
    restoreHistory: (
      targets: import('../shared/workspaceHistory').HistoryRestoreTarget[],
      authorization: import('../shared/types').CheckpointMutationAuthorization
    ) => ipcRenderer.invoke('workspace:restoreHistory', targets, authorization),
    openFolder: (folderPath: string, workspaceRoot?: string) =>
      ipcRenderer.invoke('workspace:openFolder', folderPath, workspaceRoot),
    openFile: (filePath: string, workspaceRoot?: string) =>
      ipcRenderer.invoke('workspace:openFile', filePath, workspaceRoot),
    openFileReference: (fileReference: string, workspaceRoot?: string) =>
      ipcRenderer.invoke('workspace:openFileReference', fileReference, workspaceRoot),
    revealFile: (filePath: string, workspaceRoot?: string) =>
      ipcRenderer.invoke('workspace:revealFile', filePath, workspaceRoot),
    showPathMenu: (
      filePath: string,
      workspaceRoot?: string,
      isDirectory?: boolean,
      offerTrash?: boolean
    ) =>
      ipcRenderer.invoke(
        'workspace:showPathMenu',
        filePath,
        workspaceRoot,
        isDirectory,
        offerTrash
      ),
    countPathItems: (workspaceRoot: string, folderPath: string) =>
      ipcRenderer.invoke('workspace:countPathItems', workspaceRoot, folderPath),
    watchFiles: (workspaceRoot: string, callback: () => void) => {
      let subscriptionId: string | null = null
      let stopped = false
      const listener = (_event: Electron.IpcRendererEvent, changedId: string): void => {
        if (changedId === subscriptionId) callback()
      }
      ipcRenderer.on('workspace:filesChanged', listener)
      ipcRenderer
        .invoke('workspace:watch', workspaceRoot)
        .then((id: string) => {
          if (stopped) void ipcRenderer.invoke('workspace:unwatch', id)
          else subscriptionId = id
        })
        // An unknown folder simply gets no live updates.
        .catch(() => undefined)
      return () => {
        stopped = true
        ipcRenderer.removeListener('workspace:filesChanged', listener)
        if (subscriptionId) void ipcRenderer.invoke('workspace:unwatch', subscriptionId)
      }
    }
  }
} satisfies DesktopApi

contextBridge.exposeInMainWorld('api', api)
