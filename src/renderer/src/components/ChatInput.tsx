import React from 'react'
import {
  AlertTriangle,
  AtSign,
  Check,
  Command,
  FileText,
  Folder,
  FolderOpen,
  ImagePlus,
  ListChecks,
  Loader2,
  MessageSquareText,
  Microscope,
  Paperclip,
  Plus,
  StickyNote,
  Target,
  X
} from 'lucide-react'
import type { PinnedModel } from '../types/models.types'
import type { AgentRunPhase } from '../../../shared/agentRuntime'
import { ChatComposer } from './ChatComposer'
import { ChatModelPicker } from './ChatModelPicker'
import { PermissionModePicker } from './PermissionModePicker'
import type { PermissionMode } from '../../../shared/permissions'
import {
  nextReasoningLevel,
  REASONING_LEVEL_LABELS,
  type ReasoningLevel,
  type ReasoningOptions
} from '../../../shared/reasoning'
import { ScrollToBottomButton } from './ScrollToBottomButton'
import { promptRefinementModelForPinnedModel } from '../services/providers/promptRefinement'
import type { ConversationGoal } from '../../../shared/conversationGoals'
import type { PromptRefinementHistorySelection } from '../utils/promptRefinementHistory'
import { ConversationGoalBar, GoalArmedBar } from './ConversationGoalBar'
import { ComposerEditingBar } from './ComposerEditingBar'
import { QueuedMessageTray } from './QueuedMessageTray'
import { PullRequestBar } from './PullRequestBar'
import type { PendingRunMessageItem } from '../hooks/useConversationRun'
import type { MessageImageAttachment } from '../../../shared/messageImages'
import type { ProviderImageProfile } from '../../../shared/imagePreparation'
import {
  isBrowserAnnotationAttachment,
  isPastedTextAttachment,
  isReviewCommentAttachment,
  pastedTextNeedsFile,
  reviewCommentLineLabel,
  shouldAttachPastedText,
  type BrowserAnnotationAttachment,
  type MessageContextAttachment
} from '../../../shared/messageContextAttachments'
import { BrowserMarkChip } from './BrowserMarkChip'
import { ImageAttachmentPreview } from './ImageAttachmentPreview'
import { DictationButton } from './DictationButton'
import { useDictating } from '../services/voice/dictationControl'
import { useMenuKeyboard } from '../hooks/useMenuKeyboard'
import { PastedTextAttachmentCard } from './PastedTextAttachment'
import {
  caretAllowsPromptHistoryStep,
  isBrowsingPromptHistory,
  stepPromptHistory,
  type PromptHistoryEntry,
  type PromptHistoryPosition
} from '../utils/composerPromptHistory'
import { activeFileMentionAtCursor, insertFileMention } from '../utils/fileMentions'
import { SAVED_PROMPT_ARGUMENTS, type SavedPrompt } from '../../../shared/savedPrompts'
import { ALL_SKILLS } from '../skills'
import './ChatInput.css'
import { Select } from './Select'
import { StopGlyph } from './StopGlyph'

interface FeatureMenuActionProps {
  label: string
  description: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
  unavailableReason?: string
  selected?: boolean
  /** Shows the description in the row, for behaviour that is unfamiliar from its name alone. */
  showHint?: boolean
  /** Quiet text at the row's end, such as the folder an action would change. */
  trailing?: string
}

function FeatureMenuAction({
  label,
  description,
  icon,
  onClick,
  disabled = false,
  unavailableReason,
  selected = false,
  showHint = false,
  trailing
}: FeatureMenuActionProps): React.JSX.Element {
  const helpText = unavailableReason || description

  return (
    <button
      type="button"
      role="menuitem"
      className="features-menu-item features-menu-action"
      onClick={onClick}
      disabled={disabled}
      title={helpText}
      // The trailing text is hidden from the name's parts, so the name says it once.
      aria-label={trailing ? `${label}, ${trailing}. ${helpText}` : `${label}. ${helpText}`}
    >
      <span className="features-menu-item-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="features-menu-item-label">{label}</span>
      {showHint && (
        <span className="features-menu-item-hint" aria-hidden="true">
          {helpText}
        </span>
      )}
      {trailing && (
        <span className="features-menu-item-trailing" aria-hidden="true">
          {trailing}
        </span>
      )}
      {selected && (
        <span className="features-menu-item-check" aria-label="Selected">
          <Check size={15} />
        </span>
      )}
    </button>
  )
}

interface FeatureMenuStatusProps {
  label: string
  description: string
  title: string
  error?: boolean
}

function FeatureMenuStatus({
  label,
  description,
  title,
  error = false
}: FeatureMenuStatusProps): React.JSX.Element {
  return (
    <div
      className={`features-menu-status${error ? ' is-error' : ''}`}
      role="status"
      title={title}
      aria-label={`${label}. ${description}`}
    >
      <span className="features-menu-item-icon" aria-hidden="true">
        <FileText size={16} />
      </span>
      <span className="features-menu-item-label">{label}</span>
    </div>
  )
}

interface ChatInputProps {
  inputValue: string
  attachedImages: MessageImageAttachment[]
  /** What the selected model accepts, so an image's chip can say it will get a smaller copy. */
  imageSendProfile?: ProviderImageProfile
  attachedContext: MessageContextAttachment[]
  /** Places marked in the Browser panel, which go with the next message. */
  browserMarks?: BrowserAnnotationAttachment[]
  onRemoveBrowserMark?: (id: string) => void
  attachmentError: string | null
  /** Summarizing the chat for `/compact`, or what came of it. */
  compaction?: { busy: boolean; message: string } | null
  compactAvailable?: boolean
  onCompact?: () => void
  visionAvailable: boolean
  visionUnavailableReason?: string
  isLoading: boolean
  isStopping: boolean
  /** A message from the chat is being edited here; sending replaces it and what follows. */
  editingMessageId: string | null
  onCancelEdit?: () => void
  /** A queued message is being edited here; sending saves it back in the queue. */
  editingQueuedId?: string | null
  onEditQueuedMessage: (message: PendingRunMessageItem, source: HTMLElement | null) => void
  onCancelQueuedEdit?: () => void
  researchSelected: boolean
  researchActive: boolean
  researchPhase: AgentRunPhase | 'idle'
  researchAvailable: boolean
  researchUnavailableReason?: string
  planSelected: boolean
  planActive: boolean
  planAvailable: boolean
  planUnavailableReason?: string
  planningModelId: string
  planningModels: PinnedModel[]
  executorModelName: string
  goal: ConversationGoal | null
  goalArmed: boolean
  goalAvailable: boolean
  goalUnavailableReason?: string
  /** The selected model's reasoning levels, or null when it has none to set. */
  reasoningOptions: ReasoningOptions | null
  reasoningLevel?: ReasoningLevel
  isFeaturesMenuOpen: boolean
  isModelMenuOpen: boolean
  selectedModel: string
  /** This chat's model, when it is no longer set up; the chat asks for another before sending. */
  unavailableModelName?: string | null
  /** The chosen model cannot call tools, so the agent answers in text only. */
  modelHasNoTools?: boolean
  onChooseModel?: () => void
  pinnedModels: PinnedModel[]
  queuedMessages: PendingRunMessageItem[]
  pivotMessage: PendingRunMessageItem | null
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  featuresMenuRef: React.RefObject<HTMLDivElement | null>
  modelMenuRef: React.RefObject<HTMLDivElement | null>
  onInputChange: (value: string) => void
  onAddImageFiles: (files: File[]) => void
  /** Files dropped or pasted on the box, images and any other kind. */
  onAddFiles: (files: File[]) => void
  onAddContextAttachments: () => void
  /** Attaches a project file named with `@` in the message, so it is read before the reply. */
  onAddFileMention?: (relativePath: string) => void
  onAddPastedText: (text: string) => void
  onInsertPastedText: (id: string) => void
  onRemoveImage: (id: string) => void
  onRemoveContextAttachment: (id: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onSendMessage: () => void
  onStopGeneration: () => void
  onToggleResearch: () => void
  onTogglePlan: () => void
  onPlanModelChange: (modelId: string) => void
  onToggleGoal: () => void
  onPauseGoal: () => void
  onResumeGoal: () => void
  onClearGoal: () => void
  onReasoningLevelChange: (level: ReasoningLevel) => void
  onToggleFeaturesMenu: () => void
  onToggleModelMenu: () => void
  onModelChange: (modelId: string) => void
  onOpenModelSearch: () => void
  permissionMode?: PermissionMode
  /** Shows the permission picker beside the model. */
  onPermissionModeChange?: (mode: PermissionMode) => void
  workspaceFolder: string | null
  /** The chat's project, whose own skills the `/` menu offers. */
  projectId?: string | null
  /** The chat has no project and keeps attached files as copies in its own folder. */
  attachesToChatFolder?: boolean
  /** Shown after the add menu, such as the chat's worktree. */
  toolbarExtra?: React.ReactNode
  onOpenWorkspace: () => void
  onOpenWorkspaceMemory: () => void
  workspaceMemoryAvailable: boolean
  workspaceMemoryUnavailableReason?: string
  onRemovePendingMessage: (id: string) => void
  onMoveQueuedMessage: (id: string, toIndex: number) => void
  onSteerQueuedMessage: (id: string) => void
  instructionSources?: string[]
  instructionsTruncated?: boolean
  instructionError?: string
  /** Read when refine runs, so the history is not rebuilt on every streamed update. */
  getPromptRefinementHistory?: () => PromptRefinementHistorySelection
  /** This conversation's earlier prompts, oldest first, read when ArrowUp recalls one. */
  getPromptHistory?: () => readonly PromptHistoryEntry[]
  showScrollToBottom?: boolean
  onScrollToBottom?: () => void
  /** The chat's context meter, first of the run controls. */
  contextMeter?: React.ReactNode
}

export function ChatInput({
  inputValue,
  attachedImages,
  imageSendProfile,
  attachedContext,
  browserMarks = [],
  onRemoveBrowserMark,
  attachmentError,
  compaction = null,
  compactAvailable = false,
  onCompact,
  visionAvailable,
  visionUnavailableReason,
  isLoading,
  isStopping,
  editingMessageId,
  onCancelEdit,
  editingQueuedId = null,
  onEditQueuedMessage,
  onCancelQueuedEdit,
  researchSelected,
  researchActive,
  researchPhase,
  researchAvailable,
  researchUnavailableReason,
  planSelected,
  planActive,
  planAvailable,
  planUnavailableReason,
  planningModelId,
  planningModels,
  executorModelName,
  goal,
  goalArmed,
  goalAvailable,
  goalUnavailableReason,
  reasoningOptions,
  reasoningLevel,
  isFeaturesMenuOpen,
  isModelMenuOpen,
  selectedModel,
  unavailableModelName,
  modelHasNoTools = false,
  onChooseModel,
  pinnedModels,
  queuedMessages,
  pivotMessage,
  inputRef,
  featuresMenuRef,
  modelMenuRef,
  onInputChange,
  onAddImageFiles,
  onAddFiles,
  onAddContextAttachments,
  onAddPastedText,
  onInsertPastedText,
  onRemoveImage,
  onRemoveContextAttachment,
  onKeyDown,
  onSendMessage,
  onStopGeneration,
  onToggleResearch,
  onTogglePlan,
  onPlanModelChange,
  onToggleGoal,
  onPauseGoal,
  onResumeGoal,
  onClearGoal,
  onReasoningLevelChange,
  onToggleFeaturesMenu,
  onToggleModelMenu,
  onModelChange,
  onOpenModelSearch,
  permissionMode = 'full-access',
  onPermissionModeChange,
  workspaceFolder,
  projectId = null,
  attachesToChatFolder = false,
  toolbarExtra,
  onOpenWorkspace,
  onOpenWorkspaceMemory,
  workspaceMemoryAvailable,
  workspaceMemoryUnavailableReason,
  onRemovePendingMessage,
  onMoveQueuedMessage,
  onSteerQueuedMessage,
  instructionSources = [],
  instructionsTruncated = false,
  instructionError,
  getPromptRefinementHistory,
  getPromptHistory,
  showScrollToBottom = false,
  onScrollToBottom = () => undefined,
  onAddFileMention,
  contextMeter
}: ChatInputProps) {
  const imageInputRef = React.useRef<HTMLInputElement>(null)
  // While dictating, the empty box says it is listening.
  const dictating = useDictating()
  // Ctrl+Shift+V pastes long text into the message itself instead of attaching it.
  const plainPasteRef = React.useRef(false)
  const [commandIndex, setCommandIndex] = React.useState(0)
  const [savedPrompts, setSavedPrompts] = React.useState<SavedPrompt[]>([])
  const [skillChoices, setSkillChoices] = React.useState<{ id: string; description: string }[]>([])
  const [caret, setCaret] = React.useState(inputValue.length)
  const [fileIndex, setFileIndex] = React.useState(0)
  const [mentionResults, setMentionResults] = React.useState<{
    root: string
    query: string
    paths: string[]
    limited: boolean
  } | null>(null)
  // Escape closes the menu for the mention being typed; typing a new `@` opens it again.
  const [dismissedMentionStart, setDismissedMentionStart] = React.useState<number | null>(null)
  const promptHistoryRef = React.useRef<PromptHistoryPosition | null>(null)
  const selectedPinnedModel = selectedModel
    ? pinnedModels.find((m) => m.id === selectedModel)
    : undefined
  const researchPhaseLabel =
    researchPhase === 'queued'
      ? 'Preparing research'
      : researchPhase === 'executing_tool'
        ? 'Checking sources'
        : researchPhase === 'compacting'
          ? 'Organizing evidence'
          : researchPhase === 'stopping'
            ? 'Stopping research'
            : researchPhase === 'awaiting_permission' || researchPhase === 'awaiting_user'
              ? 'Research needs your input'
              : 'Researching'
  const commands = React.useMemo(
    () => [
      {
        id: 'model',
        label: 'Choose model',
        hint: 'Switch or manage models',
        keywords: 'model provider',
        run: onToggleModelMenu
      },
      {
        id: 'plan',
        label: planSelected ? 'Turn off Plan mode' : 'Plan first',
        hint: 'Plan before making changes',
        keywords: 'plan mode',
        disabled: !planAvailable,
        run: onTogglePlan
      },
      {
        id: 'research',
        label: researchSelected ? 'Turn off Research' : 'Research report',
        hint: 'Search and cross-check web sources',
        keywords: 'research web sources',
        disabled: !researchAvailable,
        run: onToggleResearch
      },
      {
        id: 'goal',
        label: goalArmed ? 'Turn off Goal' : 'Ongoing goal',
        hint: 'Keep working toward an objective across messages',
        keywords: 'goal task objective',
        disabled: !goalAvailable && !goalArmed,
        run: onToggleGoal
      },
      ...(onCompact
        ? [
            {
              id: 'compact',
              label: 'Summarize the chat',
              hint: 'Compact the conversation so the next message starts from a summary',
              keywords: 'compact summarize context',
              disabled: !compactAvailable,
              run: onCompact
            }
          ]
        : []),
      {
        id: 'project',
        label: workspaceFolder ? 'Change project folder' : 'Open project folder',
        hint: 'Select the working directory',
        keywords: 'workspace folder project',
        run: onOpenWorkspace
      },
      ...(workspaceFolder
        ? [
            {
              id: 'memory',
              label: 'Shared project notes',
              hint:
                workspaceMemoryUnavailableReason ||
                'Edit SideKick notes shared across this project',
              keywords: 'workspace memory notes shared context',
              disabled: !workspaceMemoryAvailable,
              run: onOpenWorkspaceMemory
            }
          ]
        : []),
      ...(reasoningOptions && reasoningLevel
        ? [
            {
              id: 'thinking',
              label: `Reasoning: ${REASONING_LEVEL_LABELS[reasoningLevel]}`,
              hint: `Switch to ${REASONING_LEVEL_LABELS[nextReasoningLevel(reasoningOptions, reasoningLevel)]}`,
              keywords: 'reasoning thinking effort level',
              run: () =>
                onReasoningLevelChange(nextReasoningLevel(reasoningOptions, reasoningLevel))
            }
          ]
        : [])
    ],
    [
      compactAvailable,
      goalArmed,
      goalAvailable,
      onCompact,
      onToggleGoal,
      onOpenWorkspace,
      onOpenWorkspaceMemory,
      onToggleModelMenu,
      onTogglePlan,
      onToggleResearch,
      onReasoningLevelChange,
      planAvailable,
      planSelected,
      researchAvailable,
      researchSelected,
      reasoningLevel,
      reasoningOptions,
      workspaceFolder,
      workspaceMemoryAvailable,
      workspaceMemoryUnavailableReason
    ]
  )
  const commandMatch = /^\/([^\s]*)$/.exec(inputValue)
  const commandQuery = commandMatch?.[1].toLowerCase() ?? ''
  const commandMenuOpen = Boolean(commandMatch)
  React.useEffect(() => {
    if (!commandMenuOpen) return
    let cancelled = false
    // Read each time the menu opens, so a prompt saved a moment ago is offered.
    void window.api.workspace.listPrompts(workspaceFolder).then((result) => {
      if (!cancelled && result.ok) setSavedPrompts(result.prompts)
    })
    // The skills the agent can load: SideKick's own, and the ones found on disk that are not
    // hidden by another of the same name or switched off in Settings.
    void Promise.all([window.api.skills.list(projectId), window.api.settings.load()])
      .then(([found, settings]) => {
        if (cancelled) return
        const off = new Set((settings?.disabledSkills ?? []).map((id) => id.toLowerCase()))
        setSkillChoices([
          ...ALL_SKILLS.filter((skill) => skill.invocation === 'auto').map(
            ({ id, description }) => ({ id, description })
          ),
          ...found
            .filter((skill) => !skill.hiddenBy && !off.has(skill.id.toLowerCase()))
            .map(({ id, description }) => ({ id, description }))
        ])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [commandMenuOpen, workspaceFolder, projectId])
  // A selection to make once the box shows the text it belongs to; the text arrives a render later.
  const pendingSelectionRef = React.useRef<{ value: string; start: number; end: number } | null>(
    null
  )
  React.useLayoutEffect(() => {
    const pending = pendingSelectionRef.current
    const input = inputRef.current
    if (!pending || !input || input.value !== pending.value) return
    pendingSelectionRef.current = null
    input.focus()
    input.setSelectionRange(pending.start, pending.end)
    setCaret(pending.end)
  }, [inputValue, inputRef])
  const applySavedPrompt = (prompt: SavedPrompt): void => {
    // Typing replaces the arguments placeholder, so the prompt is filled in where it expects.
    const at = prompt.body.indexOf(SAVED_PROMPT_ARGUMENTS)
    pendingSelectionRef.current =
      at >= 0
        ? { value: prompt.body, start: at, end: at + SAVED_PROMPT_ARGUMENTS.length }
        : { value: prompt.body, start: prompt.body.length, end: prompt.body.length }
    onInputChange(prompt.body)
  }
  const allCommands = [
    ...commands,
    ...savedPrompts
      .filter((prompt) => !commands.some((command) => command.id === prompt.name.toLowerCase()))
      .map((prompt) => ({
        id: prompt.name,
        label: prompt.description || 'Saved prompt',
        hint: prompt.location,
        keywords: `saved prompt ${prompt.body.slice(0, 200)}`,
        disabled: false,
        run: () => applySavedPrompt(prompt)
      })),
    // A skill is asked for in words, so the agent still loads it with use_skill, under the
    // permissions that tool has; a command or saved prompt of the same name wins.
    ...skillChoices
      .filter(
        (skill) =>
          !commands.some((command) => command.id === skill.id.toLowerCase()) &&
          !savedPrompts.some((prompt) => prompt.name.toLowerCase() === skill.id.toLowerCase())
      )
      .map((skill) => ({
        id: skill.id,
        label: `Use the ${skill.id} skill`,
        hint:
          skill.description.length > 110
            ? `${skill.description.slice(0, 107)}…`
            : skill.description,
        keywords: `skill ${skill.description.slice(0, 200)}`,
        disabled: false,
        run: () => {
          const request = `Use the ${skill.id} skill to `
          pendingSelectionRef.current = {
            value: request,
            start: request.length,
            end: request.length
          }
          onInputChange(request)
        }
      }))
  ]
  const visibleCommands = commandMatch
    ? allCommands.filter((command) =>
        `${command.id} ${command.label} ${command.keywords}`.toLowerCase().includes(commandQuery)
      )
    : []

  React.useEffect(() => setCommandIndex(0), [commandQuery])

  // The caret also moves without typing, by arrow keys or a click.
  React.useEffect(() => {
    const onSelectionChange = (): void => {
      const input = inputRef.current
      if (input && document.activeElement === input) setCaret(input.selectionStart)
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [inputRef])

  const typedMention =
    !commandMatch && workspaceFolder && onAddFileMention
      ? activeFileMentionAtCursor(inputValue, Math.min(caret, inputValue.length))
      : null
  const fileMention =
    typedMention && typedMention.start !== dismissedMentionStart ? typedMention : null
  // Results count only for the query they were searched for, so Enter never picks from a list
  // that belongs to an earlier mention.
  const currentMentionResults =
    fileMention &&
    mentionResults?.root === workspaceFolder &&
    mentionResults.query === fileMention.query
      ? mentionResults
      : null
  const mentionFiles = currentMentionResults?.paths ?? []
  const mentionQuery = fileMention?.query ?? null
  React.useEffect(() => {
    if (mentionQuery === null || !workspaceFolder) return
    let cancelled = false
    // Searched in the main process as the query changes, so a large project is searched whole and
    // files made since the last mention appear. Every folder of the project is searched; another
    // folder's paths start with its name.
    void window.api.workspace.searchMentions(workspaceFolder, mentionQuery).then((result) => {
      if (!cancelled && result.ok)
        setMentionResults({
          root: workspaceFolder,
          query: mentionQuery,
          paths: result.paths,
          limited: result.limited
        })
    })
    return () => {
      cancelled = true
    }
  }, [mentionQuery, workspaceFolder])
  React.useEffect(() => setFileIndex(0), [fileMention?.query])

  const chooseFile = (index: number): void => {
    const path = mentionFiles[index]
    if (!path || !fileMention || !onAddFileMention) return
    const next = insertFileMention(inputValue, fileMention, caret, path)
    pendingSelectionRef.current = { value: next.value, start: next.caret, end: next.caret }
    onInputChange(next.value)
    // A folder is named in the text for the agent to list; there is no file to attach.
    if (!path.endsWith('/')) onAddFileMention(path)
  }

  const runCommand = (index: number): void => {
    const command = visibleCommands[index]
    if (!command || command.disabled) return
    onInputChange('')
    command.run()
  }

  // Returns whether the key recalled an earlier prompt instead of moving the caret.
  const recallPrompt = (event: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
    if (event.nativeEvent.isComposing || event.keyCode === 229 || !getPromptHistory) return false
    const textarea = event.currentTarget
    const direction = event.key === 'ArrowUp' ? 'backward' : 'forward'
    const position = promptHistoryRef.current
    if (
      !caretAllowsPromptHistoryStep({
        direction,
        value: textarea.value,
        selectionStart: textarea.selectionStart,
        selectionEnd: textarea.selectionEnd,
        browsing: isBrowsingPromptHistory(position, textarea.value)
      })
    ) {
      return false
    }
    const step = stepPromptHistory({
      direction,
      entries: getPromptHistory(),
      position,
      currentPrompt: textarea.value
    })
    if (!step) return false
    event.preventDefault()
    promptHistoryRef.current = step.position
    onInputChange(step.prompt)
    // The caret goes to the end, so another press keeps stepping through
    // single-line prompts and moves through the lines of a longer one first.
    window.requestAnimationFrame(() => {
      const input = inputRef.current
      if (input?.value === step.prompt)
        input.setSelectionRange(step.prompt.length, step.prompt.length)
    })
    return true
  }

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    plainPasteRef.current =
      (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v'
    if (commandMatch && visibleCommands.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCommandIndex((current) => (current + 1) % visibleCommands.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCommandIndex(
          (current) => (current - 1 + visibleCommands.length) % visibleCommands.length
        )
        return
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        runCommand(commandIndex)
        return
      }
    }
    if (fileMention && mentionFiles.length) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setFileIndex((current) => (current + step + mentionFiles.length) % mentionFiles.length)
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault()
        chooseFile(fileIndex)
        return
      }
    }
    if (fileMention && event.key === 'Escape') {
      event.preventDefault()
      setDismissedMentionStart(fileMention.start)
      return
    }
    if (commandMatch && event.key === 'Escape') {
      event.preventDefault()
      onInputChange('')
      return
    }
    if (editingQueuedId && event.key === 'Escape') {
      event.preventDefault()
      onCancelQueuedEdit?.()
      return
    }
    if (editingMessageId && event.key === 'Escape') {
      event.preventDefault()
      onCancelEdit?.()
      return
    }
    // Esc closes whatever is open first; with nothing open it stops the reply, as in a terminal agent.
    if (
      event.key === 'Escape' &&
      isLoading &&
      !isStopping &&
      !isFeaturesMenuOpen &&
      !isModelMenuOpen &&
      !event.defaultPrevented &&
      !event.nativeEvent.isComposing &&
      !(event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault()
      onStopGeneration()
      return
    }
    if (recallPrompt(event)) return
    onKeyDown(event)
  }
  const plusButtonRef = React.useRef<HTMLButtonElement>(null)
  const { menuRef: featuresMenuListRef, onKeyDown: onFeaturesMenuKeyDown } =
    useMenuKeyboard<HTMLDivElement>(isFeaturesMenuOpen, onToggleFeaturesMenu, plusButtonRef)
  const runFeatureAction = (action: () => void): void => {
    action()
    onToggleFeaturesMenu()
  }
  const instructionStatusDescription = instructionError
    ? 'Instruction files could not be loaded'
    : instructionSources.length
      ? `${instructionSources.length} instruction file${instructionSources.length === 1 ? '' : 's'} loaded automatically${instructionsTruncated ? ' · some content truncated' : ''}`
      : 'No AGENTS.md or SideKick rule files loaded'
  const instructionStatusTitle =
    instructionError ||
    (instructionSources.length
      ? `Loaded automatically:\n${instructionSources.join('\n')}${instructionsTruncated ? '\nSome instruction content was truncated' : ''}`
      : 'SideKick automatically loads AGENTS.md, SIDEKICK.md, and scoped project rule files when present.')
  return (
    <ChatComposer
      value={inputValue}
      inputRef={inputRef}
      placeholder={
        dictating
          ? 'Listening…'
          : goalArmed
            ? 'Describe the outcome and how SideKick should prove it works…'
            : goal?.status === 'active'
              ? 'Steer the goal or add a constraint…'
              : planActive
                ? 'Add guidance while the plan is running…'
                : planSelected
                  ? 'What should SideKick plan?'
                  : researchActive
                    ? 'Add a follow-up or steer the research…'
                    : researchSelected
                      ? 'What should SideKick research?'
                      : 'Type a message...'
      }
      contextBar={
        <>
          {unavailableModelName && (
            <div className="composer-editing-bar composer-model-missing-bar" role="status">
              <AlertTriangle size={13} aria-hidden="true" />
              <strong>{unavailableModelName} is no longer available</strong>
              <span>Choose another model to keep going in this chat.</span>
              <button type="button" onClick={onChooseModel}>
                Choose model
              </button>
            </div>
          )}
          {modelHasNoTools && !unavailableModelName && (
            <div className="composer-editing-bar" role="status">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>This model cannot use tools, so it can only answer in text.</span>
            </div>
          )}
          {compaction && (
            <div className="composer-editing-bar" role="status">
              {compaction.busy ? (
                <Loader2 size={13} className="icon-spin" aria-hidden="true" />
              ) : (
                <MessageSquareText size={13} aria-hidden="true" />
              )}
              <strong>{compaction.message}</strong>
            </div>
          )}
          {editingQueuedId ? (
            <ComposerEditingBar queued onCancel={() => onCancelQueuedEdit?.()} />
          ) : (
            editingMessageId && (
              <ComposerEditingBar queued={false} onCancel={() => onCancelEdit?.()} />
            )
          )}
          {goal ? (
            <ConversationGoalBar
              goal={goal}
              isRunning={isLoading}
              onPause={onPauseGoal}
              onResume={onResumeGoal}
              onClear={onClearGoal}
            />
          ) : goalArmed ? (
            <GoalArmedBar onCancel={onToggleGoal} />
          ) : planSelected || planActive ? (
            <div className={`plan-mode-bar ${planActive ? 'is-running' : 'is-selected'}`}>
              <span className="plan-mode-icon" aria-hidden="true">
                {planActive ? (
                  <Loader2 size={14} className="icon-spin" />
                ) : (
                  <ListChecks size={14} />
                )}
              </span>
              <span className="plan-mode-copy">
                <strong>{planActive ? 'Plan in progress' : 'Plan first'}</strong>
                <span>
                  <Select
                    value={planningModelId}
                    disabled={planActive}
                    onChange={(event) => onPlanModelChange(event.target.value)}
                    aria-label="Planning model"
                    title="Choose the planning model"
                  >
                    {planningModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name}
                      </option>
                    ))}
                  </Select>
                  <i aria-hidden="true">→</i>
                  <span title={executorModelName}>{executorModelName || 'Current model'}</span>
                </span>
              </span>
              {planSelected && !planActive && (
                <button
                  type="button"
                  className="research-mode-remove"
                  onClick={(event) => {
                    event.stopPropagation()
                    onTogglePlan()
                  }}
                  title="Use normal conversation mode"
                  aria-label="Remove Plan mode"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ) : researchSelected || researchActive ? (
            <div
              className={`research-mode-bar ${researchActive ? 'is-running' : 'is-selected'}`}
              role="status"
              aria-live="polite"
            >
              <span className="research-mode-icon" aria-hidden="true">
                {researchActive ? (
                  <Loader2 size={14} className="icon-spin" />
                ) : (
                  <Microscope size={14} />
                )}
              </span>
              <span className="research-mode-copy">
                <strong>{researchActive ? researchPhaseLabel : 'Research report'}</strong>
                <span>
                  {researchActive
                    ? 'Searching, verifying, and citing sources'
                    : 'One response · web sources · cross-checked citations'}
                </span>
              </span>
              {researchSelected && !researchActive && (
                <button
                  type="button"
                  className="research-mode-remove"
                  onClick={(event) => {
                    event.stopPropagation()
                    onToggleResearch()
                  }}
                  title="Use normal conversation mode"
                  aria-label="Remove research mode"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ) : undefined}
        </>
      }
      queueTray={
        queuedMessages.length || pivotMessage ? (
          <QueuedMessageTray
            queuedMessages={queuedMessages}
            pivotMessage={pivotMessage}
            onRemove={onRemovePendingMessage}
            onMove={onMoveQueuedMessage}
            onSteer={onSteerQueuedMessage}
            onEdit={onEditQueuedMessage}
            editingId={editingQueuedId}
          />
        ) : undefined
      }
      footer={
        // Holds the pull-request bar's line even when there is none, so the composer stays put
        // between an empty chat, a chat outside a repository and one with a pull request.
        <div className="composer-footer">
          <PullRequestBar workspaceRoot={workspaceFolder} />
        </div>
      }
      promptRefinement={
        selectedPinnedModel
          ? {
              model: promptRefinementModelForPinnedModel(selectedPinnedModel),
              context: {
                surface: workspaceFolder ? 'project' : 'conversation',
                projectName: workspaceFolder?.split(/[\\/]/).filter(Boolean).at(-1),
                activeObjective: goal?.objective
              },
              getHistory: getPromptRefinementHistory
            }
          : undefined
      }
      onChange={(value) => {
        onInputChange(value)
        setCaret(inputRef.current?.selectionStart ?? value.length)
      }}
      onKeyDown={handleComposerKeyDown}
      onPaste={(event) => {
        const plainPaste = plainPasteRef.current
        plainPasteRef.current = false
        const files = Array.from(event.clipboardData.files)
        if (files.length) {
          event.preventDefault()
          onAddFiles(files)
          return
        }
        const text = event.clipboardData.getData('text/plain')
        // Ctrl+Shift+V keeps a paste in the box, unless it is too long to send whole.
        const needsFile = pastedTextNeedsFile(text.length, 0, selectedPinnedModel?.contextLength)
        if (!needsFile && (plainPaste || !shouldAttachPastedText(text))) return
        event.preventDefault()
        onAddPastedText(text)
      }}
      onDropFiles={onAddFiles}
      onSend={onSendMessage}
      popover={
        commandMatch ? (
          <div className="composer-command-menu" id="composer-command-menu" role="listbox">
            <div className="composer-command-header">
              <Command size={12} aria-hidden="true" /> Commands
              <span>↑↓ navigate · Enter select · Esc close</span>
            </div>
            {visibleCommands.map((command, index) => (
              <button
                type="button"
                role="option"
                id={`composer-command-${command.id}`}
                aria-selected={index === commandIndex}
                className={index === commandIndex ? 'active' : ''}
                disabled={command.disabled}
                key={command.id}
                onMouseEnter={() => setCommandIndex(index)}
                onClick={() => runCommand(index)}
              >
                <code>/{command.id}</code>
                <span>
                  <strong>{command.label}</strong>
                  <small>{command.hint}</small>
                </span>
              </button>
            ))}
            {!visibleCommands.length && (
              <div className="composer-command-empty">No matching commands</div>
            )}
          </div>
        ) : fileMention ? (
          <div
            className="composer-command-menu is-files"
            id="composer-file-menu"
            role="listbox"
            aria-label="Project files and folders"
            onMouseDown={(event) => event.preventDefault()}
          >
            <div className="composer-command-header">
              <AtSign size={12} aria-hidden="true" /> Files and folders · files are read first
              <span>↑↓ navigate · Enter attach · Esc close</span>
            </div>
            {mentionFiles.map((path, index) => {
              const folder = path.endsWith('/')
              const shown = folder ? path.slice(0, -1) : path
              const slash = shown.lastIndexOf('/')
              return (
                <button
                  type="button"
                  role="option"
                  id={`composer-file-${index}`}
                  aria-selected={index === fileIndex}
                  className={index === fileIndex ? 'active' : ''}
                  key={path}
                  title={path}
                  onMouseEnter={() => setFileIndex(index)}
                  onClick={() => chooseFile(index)}
                >
                  {folder ? (
                    <Folder size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span>
                    <strong>{shown.slice(slash + 1)}</strong>
                    {slash > 0 && <small>{shown.slice(0, slash)}</small>}
                  </span>
                </button>
              )
            })}
            {!mentionFiles.length && (
              <div className="composer-command-empty">
                {currentMentionResults ? 'No matching files' : 'Searching…'}
              </div>
            )}
            {currentMentionResults?.limited && (
              <div className="composer-command-empty">
                This project is very large, so only part of it was searched.
              </div>
            )}
          </div>
        ) : undefined
      }
      inputAriaControls={
        commandMatch ? 'composer-command-menu' : fileMention ? 'composer-file-menu' : undefined
      }
      inputAriaExpanded={Boolean(commandMatch || fileMention)}
      inputAriaActiveDescendant={
        commandMatch && visibleCommands[commandIndex]
          ? `composer-command-${visibleCommands[commandIndex].id}`
          : fileMention && mentionFiles[fileIndex]
            ? `composer-file-${fileIndex}`
            : undefined
      }
      attachmentTray={
        attachedImages.length ||
        attachedContext.length ||
        browserMarks.length ||
        attachmentError ? (
          <div className="composer-attachments" aria-label="Message attachments">
            {browserMarks.map((mark) => (
              <BrowserMarkChip
                key={mark.id}
                mark={mark}
                className="composer-context-attachment"
                onRemove={onRemoveBrowserMark && (() => onRemoveBrowserMark(mark.id))}
              />
            ))}
            {attachedContext.map((attachment) =>
              isPastedTextAttachment(attachment) ? (
                <PastedTextAttachmentCard
                  key={attachment.id}
                  attachment={attachment}
                  onRemove={() => onRemoveContextAttachment(attachment.id)}
                  onInsert={() => onInsertPastedText(attachment.id)}
                />
              ) : isReviewCommentAttachment(attachment) ? (
                <div
                  className="composer-context-attachment composer-review-comment"
                  key={attachment.id}
                  title={`${attachment.path}:${reviewCommentLineLabel(attachment.startLine, attachment.endLine)}\n${attachment.comment}`}
                >
                  <MessageSquareText size={15} aria-hidden="true" />
                  <span>
                    <strong>{attachment.name}</strong> {attachment.comment}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveContextAttachment(attachment.id)}
                    title={`Remove comment on ${attachment.name}`}
                    aria-label={`Remove comment on ${attachment.name}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : isBrowserAnnotationAttachment(attachment) ? (
                // A message being edited keeps the marks it was sent with.
                <BrowserMarkChip
                  key={attachment.id}
                  mark={attachment}
                  className="composer-context-attachment"
                  onRemove={() => onRemoveContextAttachment(attachment.id)}
                />
              ) : (
                <div
                  className="composer-context-attachment"
                  key={attachment.id}
                  title={attachment.relativePath}
                >
                  {attachment.kind === 'folder' ? (
                    <FolderOpen size={15} aria-hidden="true" />
                  ) : (
                    <FileText size={15} aria-hidden="true" />
                  )}
                  <span>{attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveContextAttachment(attachment.id)}
                    title={`Remove ${attachment.name}`}
                    aria-label={`Remove ${attachment.name}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              )
            )}
            {attachedImages.map((image) => (
              <div className="composer-attachment" key={image.id}>
                <ImageAttachmentPreview
                  image={image}
                  className="composer-image-preview"
                  sendProfile={imageSendProfile}
                />
                <button
                  type="button"
                  className="composer-attachment-remove"
                  onClick={() => onRemoveImage(image.id)}
                  title={`Remove ${image.name}`}
                  aria-label={`Remove ${image.name}`}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {attachmentError && (
              <span className="composer-attachment-error">{attachmentError}</span>
            )}
          </div>
        ) : undefined
      }
      floatingAccessory={
        <ScrollToBottomButton visible={showScrollToBottom} onClick={onScrollToBottom} />
      }
      sendDisabled={
        (!inputValue.trim() &&
          !attachedImages.length &&
          !attachedContext.length &&
          !browserMarks.length) ||
        Boolean(commandMatch) ||
        isStopping
      }
      sendButtonClassName={isStopping ? 'is-stopping' : ''}
      sendTitle={
        unavailableModelName
          ? 'Choose a model for this chat first'
          : isLoading
            ? 'Add message to queue'
            : researchSelected
              ? 'Start research report'
              : planSelected
                ? 'Start Plan mode'
                : 'Send message'
      }
      toolbarLeft={
        <>
          <div
            className="features-menu-container composer-add-menu-container"
            ref={featuresMenuRef}
          >
            <input
              ref={imageInputRef}
              className="composer-image-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const files = Array.from(event.target.files || [])
                event.target.value = ''
                if (files.length) onAddImageFiles(files)
              }}
            />
            <button
              ref={plusButtonRef}
              type="button"
              className={`input-plus-button ${isFeaturesMenuOpen ? 'menu-open' : ''}`}
              onClick={onToggleFeaturesMenu}
              title="Add an attachment, project context, or agent behavior"
              aria-label="Add an attachment, project context, or agent behavior"
              aria-haspopup="menu"
              aria-expanded={isFeaturesMenuOpen}
              aria-controls={isFeaturesMenuOpen ? 'composer-features-menu' : undefined}
            >
              <Plus size={18} strokeWidth={1.8} />
            </button>

            {isFeaturesMenuOpen && (
              <div
                className="features-menu features-menu-organized"
                id="composer-features-menu"
                role="menu"
                aria-label="Add to message"
                ref={featuresMenuListRef}
                onKeyDown={onFeaturesMenuKeyDown}
              >
                <section className="features-menu-section" role="group" aria-label="Add">
                  <div className="features-menu-section-label section-heading">Add</div>
                  <FeatureMenuAction
                    label={attachesToChatFolder ? 'Files' : 'Files and folders'}
                    description={
                      attachesToChatFolder
                        ? 'Attach files from your computer; this chat keeps a copy'
                        : 'Attach files from anywhere, or a folder from this project'
                    }
                    icon={<Paperclip size={16} />}
                    onClick={() => runFeatureAction(onAddContextAttachments)}
                    disabled={!workspaceFolder && !attachesToChatFolder}
                    unavailableReason={
                      !workspaceFolder && !attachesToChatFolder
                        ? 'Open a project before attaching files or folders'
                        : undefined
                    }
                  />
                  <FeatureMenuAction
                    label="Image from computer"
                    description="Attach a PNG, JPEG, WebP, or GIF to this message"
                    icon={<ImagePlus size={16} />}
                    onClick={() =>
                      runFeatureAction(() => {
                        imageInputRef.current?.click()
                      })
                    }
                    disabled={!visionAvailable}
                    unavailableReason={visionUnavailableReason}
                  />
                </section>

                <section
                  className="features-menu-section"
                  role="group"
                  aria-label="Project context"
                >
                  <div className="features-menu-section-label section-heading">Project context</div>
                  <FeatureMenuAction
                    label={workspaceFolder ? 'Change project folder' : 'Open project folder'}
                    description="Choose the files SideKick can read and change"
                    icon={<FolderOpen size={16} />}
                    onClick={() => runFeatureAction(onOpenWorkspace)}
                    trailing={workspaceFolder?.split(/[\\/]/).filter(Boolean).at(-1)}
                  />
                  {workspaceFolder && (
                    <FeatureMenuAction
                      label="Shared project notes"
                      description="Edit SideKick notes included in every chat for this folder"
                      icon={<StickyNote size={16} />}
                      onClick={() => runFeatureAction(onOpenWorkspaceMemory)}
                      disabled={!workspaceMemoryAvailable}
                      unavailableReason={workspaceMemoryUnavailableReason}
                    />
                  )}
                  {workspaceFolder && (
                    <FeatureMenuStatus
                      label="Instruction files (AGENTS.md)"
                      description={instructionStatusDescription}
                      title={instructionStatusTitle}
                      error={Boolean(instructionError)}
                    />
                  )}
                </section>

                <section className="features-menu-section" role="group" aria-label="Agent behavior">
                  <div className="features-menu-section-label section-heading">Agent behavior</div>
                  <FeatureMenuAction
                    label="Ongoing goal"
                    description="Keep SideKick working toward an objective across messages"
                    icon={<Target size={16} />}
                    onClick={() => runFeatureAction(onToggleGoal)}
                    disabled={!goalAvailable && !goalArmed}
                    unavailableReason={goalUnavailableReason}
                    selected={goalArmed}
                    showHint
                  />
                  <FeatureMenuAction
                    label="Plan first"
                    description="Review a plan before SideKick changes project files"
                    icon={<ListChecks size={16} />}
                    onClick={() => runFeatureAction(onTogglePlan)}
                    disabled={!planAvailable}
                    unavailableReason={planUnavailableReason}
                    selected={planSelected}
                    showHint
                  />
                  <FeatureMenuAction
                    label="Research report"
                    description="Search, cross-check, and cite web sources"
                    icon={<Microscope size={16} />}
                    onClick={() => runFeatureAction(onToggleResearch)}
                    disabled={!researchAvailable}
                    unavailableReason={researchUnavailableReason}
                    selected={researchSelected}
                    showHint
                  />
                </section>
              </div>
            )}
          </div>
          {toolbarExtra}
          {/* With the chat's context, not the run controls: it is a standing setting. */}
          {onPermissionModeChange && (
            <PermissionModePicker mode={permissionMode} onChange={onPermissionModeChange} />
          )}
        </>
      }
      toolbarRight={
        <>
          {contextMeter}
          <ChatModelPicker
            selectedModelId={selectedModel}
            models={pinnedModels}
            isOpen={isModelMenuOpen}
            containerRef={modelMenuRef}
            onToggle={onToggleModelMenu}
            onModelChange={onModelChange}
            onManageModels={onOpenModelSearch}
            reasoning={
              reasoningOptions && reasoningLevel
                ? {
                    options: reasoningOptions,
                    level: reasoningLevel,
                    onChange: onReasoningLevelChange
                  }
                : null
            }
          />
          {/* Next to Send, where it is reached for most. */}
          <DictationButton inputRef={inputRef} onInputChange={onInputChange} />
          {isLoading && (
            <button
              className={`stop-button ${isStopping ? 'is-stopping' : ''}`}
              onClick={onStopGeneration}
              disabled={isStopping}
              title={isStopping ? 'Stopping...' : 'Stop generation'}
            >
              <StopGlyph />
            </button>
          )}
        </>
      }
    />
  )
}
