import type { HistoryRestoreTarget } from './workspaceHistory'

export type PermissionMode = 'full-access' | 'sensitive-only' | 'always-ask'
export type RequestedAccess = 'auto' | 'confirm'
export type PermissionOperationKind = 'command' | 'workspace' | 'mcp' | 'checkpoint' | 'browser'

export interface PermissionOperation {
  kind: PermissionOperationKind
  title: string
  requestedAccess: RequestedAccess
  details: Record<string, unknown>
}

export interface PermissionAuthorization {
  approved: boolean
  token?: string
  effectiveAccess: RequestedAccess
  reason?: string
  auditId?: string
}

/** How the user answered an agent's approval request. */
export const AGENT_PERMISSION_DECISIONS = ['allow_once', 'allow_chat', 'deny', 'deny_stop'] as const

export type AgentPermissionDecision = (typeof AGENT_PERMISSION_DECISIONS)[number]

/**
 * The decision an approval response carries. Responses from before decisions
 * existed only said whether the action was approved.
 */
export function agentPermissionDecision(
  response: Record<string, unknown> | undefined
): AgentPermissionDecision {
  const decision = response?.decision
  if (AGENT_PERMISSION_DECISIONS.includes(decision as AgentPermissionDecision)) {
    return decision as AgentPermissionDecision
  }
  return response?.approved === true ? 'allow_once' : 'deny'
}

export interface PermissionAuditRecord {
  id: string
  timestamp: number
  event: 'authorization' | 'consumption'
  operationKind: PermissionOperationKind
  title: string
  requestedAccess: RequestedAccess
  effectiveAccess: RequestedAccess
  mode: PermissionMode
  fingerprint: string
  outcome: 'auto-approved' | 'user-approved' | 'denied' | 'consumed' | 'rejected'
  /** The user's answer to an agent request, or `chat_grant` when an earlier "for this chat" covered it. */
  decision?: AgentPermissionDecision | 'chat_grant'
  reason?: string
}

export function commandPermissionOperation(request: {
  id: string
  title: string
  command: string
  cwd?: string
  timeoutSecs: number
  background: boolean
  requestedAccess: RequestedAccess
}): PermissionOperation {
  return {
    kind: 'command',
    title: request.title,
    requestedAccess: request.requestedAccess,
    details: {
      id: request.id,
      command: request.command,
      cwd: request.cwd ?? '',
      timeoutSecs: request.timeoutSecs,
      background: request.background
    }
  }
}

export function workspacePermissionOperation(
  action: 'write' | 'edit' | 'delete',
  filePath: string,
  payload: string | undefined,
  requestedAccess: RequestedAccess
): PermissionOperation {
  return {
    kind: 'workspace',
    title: `${action[0].toUpperCase()}${action.slice(1)} workspace file: ${filePath}`,
    requestedAccess,
    details: { action, filePath, payload: payload ?? '' }
  }
}

/** Putting project folders' files back to History points, as one approval for all of them. */
export function historyRestorePermissionOperation(
  targets: readonly HistoryRestoreTarget[],
  requestedAccess: RequestedAccess = 'confirm'
): PermissionOperation {
  return {
    kind: 'checkpoint',
    title: `Rewind workspace history: ${targets
      .map(({ hashes }) => hashes[0]?.slice(0, 12))
      .join(', ')}`,
    requestedAccess,
    details: {
      points: targets
        .map(({ workspaceRoot, hashes }) => `before ${hashes.join(', ')} in ${workspaceRoot}`)
        .join('\n')
    }
  }
}

export interface PermissionDecision {
  effectiveAccess: RequestedAccess
  source: PermissionMode
  reason: string
}

export function normalizePermissionMode(value: unknown): PermissionMode {
  if (value === 'always-ask' || value === 'sensitive-only' || value === 'full-access') return value
  // Migrate the two historical values without preserving them in the runtime contract.
  if (value === 'agent-decides') return 'sensitive-only'
  if (value === 'bypass') return 'full-access'
  return 'full-access'
}

/** Loosest first: each mode asks for at least what the one before it asks for. */
const PERMISSION_MODES_BY_STRICTNESS: readonly PermissionMode[] = [
  'full-access',
  'sensitive-only',
  'always-ask'
]

export const PERMISSION_MODE_LABELS: Record<PermissionMode, string> = {
  'full-access': 'Full access',
  'sensitive-only': 'Ask for sensitive actions',
  'always-ask': 'Ask before every change or command'
}

/** One line for each mode, shown beside its name in the composer menu. */
export const PERMISSION_MODE_DESCRIPTIONS: Record<PermissionMode, string> = {
  'full-access': 'Runs in-scope work without asking; changes to SideKick itself still ask.',
  'sensitive-only':
    'Runs read-only work and ordinary project edits; asks before other commands and external or destructive actions.',
  'always-ask': 'Asks before every change or command; read-only inspection runs unasked.'
}

export function isPermissionMode(value: unknown): value is PermissionMode {
  return PERMISSION_MODES_BY_STRICTNESS.includes(value as PermissionMode)
}

/** True when `mode` asks for at least everything `limit` asks for. */
export function permissionModeWithin(mode: PermissionMode, limit: PermissionMode): boolean {
  return (
    PERMISSION_MODES_BY_STRICTNESS.indexOf(mode) >= PERMISSION_MODES_BY_STRICTNESS.indexOf(limit)
  )
}

/**
 * The mode a run uses: the user's setting, made stricter by a chat's stored ceiling when it has
 * one. A ceiling can only take permissions away, never add them.
 */
export function effectivePermissionMode(setting: unknown, ceiling: unknown): PermissionMode {
  const mode = normalizePermissionMode(setting)
  return isPermissionMode(ceiling) && !permissionModeWithin(mode, ceiling) ? ceiling : mode
}

/**
 * Resolve the user's global approval mode against the access level classified by the host.
 * This policy is authoritative for every sensitive operation.
 */
export function resolvePermissionPolicy(
  mode: PermissionMode,
  requestedAccess: RequestedAccess
): PermissionDecision {
  if (mode === 'always-ask') {
    return {
      effectiveAccess: 'confirm',
      source: mode,
      reason: 'Always ask mode requires approval for every sensitive operation.'
    }
  }

  if (mode === 'full-access') {
    return {
      effectiveAccess: 'auto',
      source: mode,
      reason: 'Full access runs in-scope operations without approval prompts.'
    }
  }

  return {
    effectiveAccess: requestedAccess,
    source: mode,
    reason:
      requestedAccess === 'confirm'
        ? 'SideKick classified this operation as requiring approval.'
        : 'SideKick classified this operation as safe to run automatically.'
  }
}

export function browserPermissionOperation(
  action: 'navigate' | 'download' | 'clipboard' | 'camera' | 'microphone',
  target: string,
  requestedAccess: RequestedAccess
): PermissionOperation {
  return {
    kind: 'browser',
    title: `Browser ${action}: ${target}`,
    requestedAccess,
    details: { action, target }
  }
}

export function getPermissionPrompt(mode: PermissionMode): string {
  switch (mode) {
    case 'always-ask':
      return 'The app is in Always ask mode. SideKick asks before every host-classified sensitive operation.'
    case 'full-access':
      return 'The app is in Full access mode. In-scope tools and commands run without approval prompts. Continue autonomously while respecting the user request and destructive-action safeguards.'
    default:
      return 'The app is in Sensitive actions mode. Safe inspection, ordinary workspace edits, and non-destructive validation run automatically; destructive operations and external side effects require approval.'
  }
}
