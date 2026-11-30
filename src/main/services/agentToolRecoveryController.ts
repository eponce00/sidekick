import { createHash, type Hash } from 'crypto'
import type { ToolExecutionResult } from '../../shared/agentRuntime'

export interface ToolRecoveryGuardrails {
  exactFailureWarning: number
  exactFailureLimit: number
  sameToolFailureWarning: number
  sameToolFailureLimit: number
  failedTurnWarning: number
  failedTurnLimit: number
  repeatCallThresholds: readonly number[]
  stateRevisitThresholds: readonly number[]
}

export const DEFAULT_TOOL_RECOVERY_GUARDRAILS: ToolRecoveryGuardrails = {
  exactFailureWarning: 2,
  exactFailureLimit: 5,
  sameToolFailureWarning: 3,
  sameToolFailureLimit: 8,
  failedTurnWarning: 3,
  failedTurnLimit: 6,
  repeatCallThresholds: [3, 5, 8],
  stateRevisitThresholds: [2, 3, 5]
}

export interface ToolRecoveryObservation {
  warning?: string
  stopReason?: string
  reason?: 'exact_failure' | 'same_tool_failure' | 'repeat_call' | 'failed_turn' | 'state_revisit'
  count?: number
}

function updateCanonicalHash(hash: Hash, value: unknown, seen = new WeakSet<object>()): void {
  if (value === null) {
    hash.update('null;')
    return
  }
  if (typeof value !== 'object') {
    hash.update(`${typeof value}:`)
    hash.update(
      typeof value === 'number' && !Number.isFinite(value)
        ? String(value)
        : (JSON.stringify(value) ?? String(value))
    )
    hash.update(';')
    return
  }
  if (seen.has(value)) {
    hash.update('circular;')
    return
  }
  seen.add(value)
  if (Array.isArray(value)) {
    hash.update('array[')
    for (const item of value) updateCanonicalHash(hash, item, seen)
    hash.update('];')
    return
  }
  hash.update('object{')
  for (const [key, item] of Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => left.localeCompare(right)
  )) {
    hash.update(JSON.stringify(key))
    hash.update(':')
    updateCanonicalHash(hash, item, seen)
  }
  hash.update('};')
}

export function canonicalToolFingerprint(name: string, value: unknown): string {
  const hash = createHash('sha256')
  updateCanonicalHash(hash, name.toLowerCase())
  updateCanonicalHash(hash, value)
  return hash.digest('hex')
}

function warning(reason: string, count: number, instruction: string): string {
  return `<sidekick_tool_guard trust="app-policy" reason="${reason}" count="${count}">\n${instruction}\n</sidekick_tool_guard>`
}

function madeMaterialProgress(result: ToolExecutionResult): boolean {
  if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) return false
  const fields = (result.data as Record<string, unknown>).fields
  return (
    Array.isArray(fields) &&
    fields.some(
      (field) =>
        Boolean(field) &&
        typeof field === 'object' &&
        !Array.isArray(field) &&
        (field as Record<string, unknown>).status === 'filled'
    )
  )
}

/**
 * Run-scoped, tool-agnostic guardrails. Recoverability describes how a model may
 * correct an error; this controller independently decides when repetition is no
 * longer making progress.
 */
export class AgentToolRecoveryController {
  private readonly exactFailures = new Map<string, number>()
  private readonly exactFailuresByTool = new Map<string, Set<string>>()
  private readonly failuresByTool = new Map<string, number>()
  private readonly failureDetails = new Map<
    string,
    { toolName: string; message: string; count: number }
  >()
  private repeatCallChain?: { fingerprint: string; count: number }
  private readonly seenHashesByPath = new Map<string, Set<string>>()
  private readonly revisitsByPath = new Map<string, number>()
  private consecutiveFailedTurns = 0

  constructor(private readonly limits = DEFAULT_TOOL_RECOVERY_GUARDRAILS) {}

  observeCall(input: {
    name: string
    arguments: Record<string, unknown>
    result: ToolExecutionResult
    readOnly: boolean
  }): ToolRecoveryObservation {
    const toolName = input.name.toLowerCase()
    const repeatedCall = this.observeRepeatedCall(toolName, input.arguments)
    // A to-do update says nothing about whether the work is progressing, so it must not reset the
    // failure counts.
    if (toolName === 'manage_todo_list' && input.result.status === 'success') return repeatedCall
    if (input.result.status === 'success') {
      if (input.readOnly) this.clearToolFailures(toolName)
      else this.clearFailures()
      if (input.readOnly) return repeatedCall
      const stateRevisit = this.observeSuccessfulMutation(input.result)
      return stateRevisit.warning ? stateRevisit : repeatedCall
    }

    // A call that was refused or denied and is sent again unchanged is a loop like any failure.
    if (input.result.status !== 'error' && input.result.status !== 'denied') return repeatedCall
    if (madeMaterialProgress(input.result)) {
      this.clearFailures()
      return repeatedCall
    }
    const errorCode =
      input.result.error?.code ??
      (input.result.status === 'denied' ? 'permission_denied' : 'internal')
    const exact = canonicalToolFingerprint(toolName, {
      arguments: input.arguments,
      errorCode
    })
    const exactCount = (this.exactFailures.get(exact) ?? 0) + 1
    this.exactFailures.set(exact, exactCount)
    const signatures = this.exactFailuresByTool.get(toolName) ?? new Set<string>()
    signatures.add(exact)
    this.exactFailuresByTool.set(toolName, signatures)
    const toolCount = (this.failuresByTool.get(toolName) ?? 0) + 1
    this.failuresByTool.set(toolName, toolCount)
    const message = input.result.error?.message ?? 'Unknown tool failure'
    const detailKey = canonicalToolFingerprint(toolName, { errorCode, message })
    const detail = this.failureDetails.get(detailKey)
    this.failureDetails.set(detailKey, {
      toolName: input.name,
      message,
      count: (detail?.count ?? 0) + 1
    })

    if (exactCount >= this.limits.exactFailureLimit) {
      return {
        reason: 'exact_failure',
        count: exactCount,
        stopReason: `${input.name} was stopped after ${exactCount} identical failed calls. The arguments and error code did not change.${this.failureSummary(toolName)}`
      }
    }
    if (toolCount >= this.limits.sameToolFailureLimit) {
      return {
        reason: 'same_tool_failure',
        count: toolCount,
        stopReason: `${input.name} was stopped after ${toolCount} consecutive failures, including attempts with changed arguments.${this.failureSummary(toolName)}`
      }
    }
    if (exactCount >= this.limits.exactFailureWarning) {
      return {
        reason: 'exact_failure',
        count: exactCount,
        warning: warning(
          'exact_failure',
          exactCount,
          `${input.name} failed with the same arguments and error code ${exactCount} times. Do not submit this call unchanged. Follow the recovery action or choose a different strategy.`
        )
      }
    }
    if (toolCount >= this.limits.sameToolFailureWarning) {
      return {
        reason: 'same_tool_failure',
        count: toolCount,
        warning: warning(
          'same_tool_failure',
          toolCount,
          `${input.name} has failed ${toolCount} consecutive times. Re-read the error and change strategy instead of making another minor argument variation.`
        )
      }
    }
    return repeatedCall
  }

  private observeRepeatedCall(
    toolName: string,
    args: Record<string, unknown>
  ): ToolRecoveryObservation {
    // Bookkeeping calls are transparent: they neither trigger reminders nor
    // launder an otherwise consecutive repeated work call.
    if (toolName === 'manage_todo_list') return {}
    const fingerprint = canonicalToolFingerprint(toolName, args)
    const count =
      this.repeatCallChain?.fingerprint === fingerprint ? this.repeatCallChain.count + 1 : 1
    this.repeatCallChain = { fingerprint, count }
    if (!this.limits.repeatCallThresholds.includes(count)) return {}
    const firstThreshold = this.limits.repeatCallThresholds[0]
    return {
      reason: 'repeat_call',
      count,
      warning: warning(
        'repeat_call',
        count,
        count === firstThreshold
          ? `${toolName} has been called ${count} consecutive times with identical arguments. Review the prior result before repeating it again.`
          : `${toolName} has been called ${count} consecutive times with identical arguments. Reuse the existing result, wait only when external state is expected to change, or choose a materially different action.`
      )
    }
  }

  private observeSuccessfulMutation(result: ToolExecutionResult): ToolRecoveryObservation {
    const targets = (result.changes ?? []).map((change) => ({
      path: change.path,
      afterHash: change.afterHash
    }))
    let strongest: ToolRecoveryObservation = {}

    for (const target of targets) {
      const path = target.path.replaceAll('\\', '/')
      if (target.afterHash) {
        const seen = this.seenHashesByPath.get(path) ?? new Set<string>()
        if (seen.has(target.afterHash)) {
          const revisitCount = (this.revisitsByPath.get(path) ?? 0) + 1
          this.revisitsByPath.set(path, revisitCount)
          if (this.limits.stateRevisitThresholds.includes(revisitCount)) {
            strongest = {
              reason: 'state_revisit',
              count: revisitCount,
              warning: warning(
                'state_revisit',
                revisitCount,
                `${path} has returned to a previously produced state ${revisitCount} times. Compare against explicit acceptance criteria and stop toggling between prior versions.`
              )
            }
          }
        }
        seen.add(target.afterHash)
        this.seenHashesByPath.set(path, seen)
      }
    }
    return strongest
  }

  observeTurn(successCount: number, failureCount: number): ToolRecoveryObservation {
    if (successCount > 0 || failureCount === 0) {
      this.consecutiveFailedTurns = 0
      return {}
    }
    this.consecutiveFailedTurns++
    if (this.consecutiveFailedTurns >= this.limits.failedTurnLimit) {
      return {
        reason: 'failed_turn',
        count: this.consecutiveFailedTurns,
        stopReason: `The run was stopped after ${this.consecutiveFailedTurns} consecutive tool turns in which every call failed.${this.failureSummary()}`
      }
    }
    if (this.consecutiveFailedTurns >= this.limits.failedTurnWarning) {
      return {
        reason: 'failed_turn',
        count: this.consecutiveFailedTurns,
        warning: warning(
          'failed_turn',
          this.consecutiveFailedTurns,
          `Every tool call failed in ${this.consecutiveFailedTurns} consecutive turns. Stop repeating the current approach: inspect the structured recovery actions, select another tool, or explain the blocker.`
        )
      }
    }
    return {}
  }

  private clearToolFailures(toolName: string): void {
    this.failuresByTool.delete(toolName)
    for (const signature of this.exactFailuresByTool.get(toolName) ?? []) {
      this.exactFailures.delete(signature)
    }
    this.exactFailuresByTool.delete(toolName)
    for (const [key, detail] of this.failureDetails) {
      if (detail.toolName.toLowerCase() === toolName) this.failureDetails.delete(key)
    }
  }

  private clearFailures(): void {
    this.exactFailures.clear()
    this.exactFailuresByTool.clear()
    this.failuresByTool.clear()
    this.failureDetails.clear()
  }

  private failureSummary(toolName?: string): string {
    const details = [...this.failureDetails.values()]
      .filter((detail) => !toolName || detail.toolName.toLowerCase() === toolName)
      .sort(
        (left, right) => right.count - left.count || left.toolName.localeCompare(right.toolName)
      )
      .slice(0, 4)
      .map(({ toolName, message, count }) => {
        const missing = /Missing required fields:\s*([^.]*)\./i.exec(message)?.[1]?.trim()
        const issue = missing
          ? `omitted required ${missing.includes(',') ? 'fields' : 'field'}: ${missing}`
          : `failed with ${message.replace(/\s+/g, ' ').slice(0, 180)}`
        return `${toolName} ${issue} (${count} ${count === 1 ? 'call' : 'calls'})`
      })
    return details.length ? ` Recent failures: ${details.join('; ')}.` : ''
  }
}
