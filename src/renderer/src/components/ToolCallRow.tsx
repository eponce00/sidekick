import {
  Ban,
  Bot,
  Check,
  CircleAlert,
  ChevronRight,
  Clock,
  Code,
  FileEdit,
  FilePlus,
  FileText,
  Files,
  FolderSearch,
  Globe,
  Photos,
  Compact,
  TodoList,
  Spinner,
  Plug,
  Search,
  Wand,
  Terminal,
  Trash,
  Wrench,
  X
} from '../icons'
import { useState } from 'react'
import type { ToolExecution } from '../types/chat.types'
import { prefersReducedMotion } from '../utils/messageMotion'
import { useConnectorIcon } from '../utils/connectorIcons'
import { ConnectorIcon } from './ConnectorIcon'
import {
  getCompactToolTitle,
  getToolApprovalLabel,
  getToolKind,
  getToolStatusLabel,
  type ToolKind
} from '../utils/toolPresentation'

const ICON_SIZE = 14

function ToolKindIcon({ kind }: { kind: ToolKind }): React.JSX.Element {
  switch (kind) {
    case 'artifact':
      return <Code size={ICON_SIZE} />
    case 'terminal':
      return <Terminal size={ICON_SIZE} />
    case 'search':
      return <Search size={ICON_SIZE} />
    case 'image-search':
      return <Photos size={ICON_SIZE} />
    case 'browser':
      return <Globe size={ICON_SIZE} />
    case 'files':
      return <Files size={ICON_SIZE} />
    case 'file-read':
      return <FileText size={ICON_SIZE} />
    case 'file-write':
      return <FilePlus size={ICON_SIZE} />
    case 'file-edit':
      return <FileEdit size={ICON_SIZE} />
    case 'file-delete':
      return <Trash size={ICON_SIZE} />
    case 'file-search':
      return <FolderSearch size={ICON_SIZE} />
    case 'subagent':
      return <Bot size={ICON_SIZE} />
    case 'compaction':
      return <Compact size={ICON_SIZE} />
    case 'skill':
      return <Wand size={ICON_SIZE} />
    case 'task':
      return <TodoList size={ICON_SIZE} />
    case 'wait':
      return <Clock size={ICON_SIZE} />
    case 'mcp':
      return <Plug size={ICON_SIZE} />
    case 'generic':
      return <Wrench size={ICON_SIZE} />
  }
}

function ToolStatusIcon({ status }: { status: ToolExecution['status'] }): React.JSX.Element {
  switch (status) {
    case 'running':
      return <Spinner size={ICON_SIZE} className="icon-spin" />
    case 'success':
      return <Check size={ICON_SIZE} />
    case 'partial':
      return <CircleAlert size={ICON_SIZE} />
    case 'error':
      return <X size={ICON_SIZE} />
    case 'denied':
      return <Ban size={ICON_SIZE} />
    case 'pending':
      return <Clock size={ICON_SIZE} />
  }
}

/** The failed step's mark, for a folded work block's header to show that a step inside failed. */
export function FailureMark(): React.JSX.Element {
  return (
    <span className="tool-call-state is-failed">
      <ToolStatusIcon status="error" />
    </span>
  )
}

interface ToolCallRowProps {
  tool: ToolExecution
  onSelect?: () => void
  expandable?: boolean
  expanded?: boolean
}

export default function ToolCallRow({
  tool,
  onSelect,
  expandable = false,
  expanded = false
}: ToolCallRowProps): React.JSX.Element {
  const kind = getToolKind(tool)
  const connectorIcon = useConnectorIcon(kind === 'mcp' ? tool.presentation?.connector : undefined)
  const compactTitle = getCompactToolTitle(tool)
  const statusLabel = getToolStatusLabel(tool.status)
  const approvalLabel = getToolApprovalLabel(tool)
  const interactive = Boolean(onSelect)
  // A success mark is shown only to confirm a step that finishes while it is on screen, then it
  // leaves, so a done step's chevron sits right after its label. Set while rendering, so the mark
  // is there on the very frame the status turns to success.
  const [seenStatus, setSeenStatus] = useState(tool.status)
  const [confirming, setConfirming] = useState(false)
  if (seenStatus !== tool.status) {
    setSeenStatus(tool.status)
    setConfirming(tool.status === 'success' && !prefersReducedMotion())
  }
  const showState = tool.status !== 'success' || confirming
  const hoverDetail = [
    compactTitle !== tool.title ? tool.title : '',
    tool.error ?? '',
    tool.hint ?? ''
  ]
    .filter(Boolean)
    .join(' — ')
  const hoverTitle = [hoverDetail || compactTitle, approvalLabel ?? statusLabel]
    .filter(Boolean)
    .join(' — ')

  return (
    <button
      type="button"
      className={`tool-call-row tool-call-row-${tool.status} ${interactive ? 'tool-call-row-interactive' : ''}`}
      onClick={onSelect}
      aria-label={`${compactTitle}. ${approvalLabel ?? statusLabel}`}
      aria-disabled={!interactive}
      aria-expanded={expandable ? expanded : undefined}
      tabIndex={interactive ? 0 : -1}
      title={hoverTitle}
    >
      <span className={`tool-call-kind tool-call-kind-${kind}`} aria-hidden="true">
        {connectorIcon ? (
          <ConnectorIcon icon={connectorIcon} size={ICON_SIZE} />
        ) : (
          <ToolKindIcon kind={kind} />
        )}
      </span>
      <span className="tool-call-copy">
        <span className="tool-call-title">{compactTitle}</span>
      </span>
      {approvalLabel && (
        <span className={`tool-call-approval tool-call-approval-${tool.approvalStatus}`}>
          {approvalLabel}
        </span>
      )}
      <span className="work-row-marks" aria-hidden="true">
        {showState && (
          <span
            className="tool-call-state"
            title={statusLabel}
            onAnimationEnd={(event) => {
              if (event.animationName === 'tool-call-success-confirm') setConfirming(false)
            }}
          >
            <ToolStatusIcon status={tool.status} />
          </span>
        )}
        {expandable && (
          <ChevronRight size={12} className={`work-row-chevron${expanded ? ' is-expanded' : ''}`} />
        )}
      </span>
    </button>
  )
}
