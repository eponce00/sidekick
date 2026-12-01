// Renderer-facing application types. Cross-process settings live in shared.

export type { ProviderSettings } from '../../../shared/settings'
export type { Project } from '../../../shared/projects'

export {
  DEFAULT_TOOL_CALL_LIMIT,
  MIN_TOOL_CALL_LIMIT,
  MAX_TOOL_CALL_LIMIT,
  TOOL_CALL_LIMIT_POLICY_VERSION
} from '../../../shared/agentLimits'

export interface Conversation {
  id: string
  title: string
  created_at: number
  updated_at: number
  project_id: string | null
  is_pinned?: number
  title_source?: import('../../../shared/conversationTitles').ConversationTitleSource
  title_version?: number
  sidebar_order: number
  project_context_version: number
  home_workspace_root: string | null
  home_project_name: string | null
  /** The chat's own worktree of its project, and that worktree's folder, where it works. */
  worktree_id?: string | null
  worktree_folder?: string | null
  unread_completion_at?: number | null
  notifications_muted?: number
  forked_from_conversation_id?: string | null
  forked_from_message_id?: string | null
  schedule_id?: string | null
  schedule_run_number?: number | null
  started_by_kind?: import('../../../shared/sessions').SessionStarterKind
  started_by_conversation_id?: string | null
  report_to_conversation_id?: string | null
  session_handle?: string | null
  work_in?: import('../../../shared/sessions').SessionWorkIn | null
  archived_at?: number | null
  /** The model this chat runs with; see `conversationModelChoice`. */
  model_id?: string | null
}
