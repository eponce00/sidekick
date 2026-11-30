import type { AgentToolDefinition } from '../../shared/agentToolDefinitions'
import {
  gatingSkillForTool,
  getAgentToolCatalog,
  getAgentToolEntry,
  type AgentToolCatalogOptions
} from '../../shared/agentToolCatalog'
import {
  normalizeToolExecutionResult,
  toolExecutionFailed,
  type AgentToolCall,
  type AgentToolConcurrency,
  type ToolErrorCode,
  type ToolExecutionResult,
  type ToolRecoveryAction
} from '../../shared/agentRuntime'
import { readIncompleteToolInputError } from '../../shared/toolCalls'
import { OutsideProjectError } from '../utils/workspacePaths'
import { credentialRedactor, type CredentialRedactor } from './credentialRedaction'
import { otherHarnessEquivalent } from './otherHarnessTools'
import {
  ToolExecutionPipeline,
  ToolRuntimeTimeoutError,
  type ToolExecutionAfterHook,
  type ToolExecutionAroundHook,
  type ToolExecutionBeforeHook,
  type ToolExecutionGuard
} from './toolExecutionPipeline'

export interface AgentToolExecutionContext {
  runId: string
  /** Set from the prepared call by AgentToolRegistry, never from tool arguments.
   * Absent for direct/internal invocations that have no tool call. */
  toolCallId?: string
  conversationId?: string
  workspaceRoot?: string
  signal: AbortSignal
  onOutput?: (data: { chunk: string; stream: 'stdout' | 'stderr' }) => void
}

export interface ExecuteAgentToolInput {
  catalog: AgentToolCatalogOptions
  call: AgentToolCall
  title: string
  context: AgentToolExecutionContext
}

export type AgentToolExecutor = (
  args: Record<string, unknown>,
  context: AgentToolExecutionContext
) => Promise<unknown>

export class AgentToolExecutionError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly retryable = false,
    readonly recovery?: string,
    readonly recoveryAction?: ToolRecoveryAction
  ) {
    super(message)
    this.name = 'AgentToolExecutionError'
  }
}

export interface AgentToolArgumentIssue {
  path: string
  code:
    | 'required'
    | 'type'
    | 'enum'
    | 'minimum'
    | 'maximum'
    | 'minLength'
    | 'maxLength'
    | 'pattern'
    | 'minItems'
    | 'maxItems'
    | 'schema'
  message: string
}

export interface PreparedAgentToolCall {
  call: AgentToolCall
  repairs: string[]
  argumentSnapshotFailed?: boolean
}

/** Tool arguments are JSON-like data, including optional undefined object fields.
 * Reject accessors, cycles and runtime objects instead
 * of invoking getters or silently changing their meaning during snapshotting. */
function snapshotArguments(args: Record<string, unknown>): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Not JSON data')
  const ancestors = new Set<object>()
  const check = (value: unknown): void => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return
    if (typeof value === 'number' && Number.isFinite(value)) return
    if (!value || typeof value !== 'object' || ancestors.has(value))
      throw new Error('Not JSON data')
    const array = Array.isArray(value)
    const prototype = Object.getPrototypeOf(value)
    if (
      array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
    )
      throw new Error('Not JSON data')
    ancestors.add(value)
    const keys = Reflect.ownKeys(value).filter((key) => !array || key !== 'length')
    if (array && keys.length !== value.length) throw new Error('Not JSON data')
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!
      if (
        typeof key !== 'string' ||
        !descriptor.enumerable ||
        !('value' in descriptor) ||
        (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
      )
        throw new Error('Not JSON data')
      // Internal calls may explicitly provide optional fields as undefined. Keep
      // their ownership/value; the existing schema still rejects required fields.
      if (array || descriptor.value !== undefined) check(descriptor.value)
    }
    ancestors.delete(value)
  }
  check(args)
  return structuredClone(args)
}

function propertyMatchesType(value: unknown, type: string): boolean {
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return Boolean(value && typeof value === 'object' && !Array.isArray(value))
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'string') return typeof value === 'string'
  return true
}

function schemaTypes(schema: Record<string, unknown>): string[] {
  const type = schema.type
  if (Array.isArray(type)) return type.filter((value): value is string => typeof value === 'string')
  return typeof type === 'string' ? [type] : []
}

function childPath(parent: string, child: string): string {
  return parent ? `${parent}.${child}` : child
}

/**
 * How a schema is checked. A schema from outside SideKick's own catalog, such as a web page's, is
 * checked without its patterns, since one regular expression can stall the main process, and only
 * for a bounded number of steps, since nested alternatives multiply.
 */
interface SchemaCheck {
  patterns: boolean
  steps: number
}

class SchemaCheckBudgetSpent extends Error {}

function collectSchemaIssues(
  schema: Record<string, unknown>,
  value: unknown,
  path: string,
  issues: AgentToolArgumentIssue[],
  check: SchemaCheck = { patterns: true, steps: Infinity }
): void {
  if (--check.steps < 0) throw new SchemaCheckBudgetSpent()
  // JSON Schema allows `true` (anything) and `false` (nothing) in place of a schema; anything else
  // that is not an object is a malformed schema, reported rather than read.
  const given: unknown = schema
  if (given === true) return
  if (!given || typeof given !== 'object' || Array.isArray(given)) {
    issues.push({
      path,
      code: 'schema',
      message: `${path || 'arguments'} ${given === false ? 'is not allowed by' : 'has a malformed'} schema`
    })
    return
  }
  const alternatives = [schema.anyOf, schema.oneOf].find(Array.isArray) as
    | Record<string, unknown>[]
    | undefined
  if (alternatives?.length) {
    const candidates = alternatives.map((candidate) => {
      const candidateIssues: AgentToolArgumentIssue[] = []
      collectSchemaIssues(candidate, value, path, candidateIssues, check)
      return candidateIssues
    })
    if (candidates.some((candidate) => candidate.length === 0)) return
    issues.push(...candidates.sort((left, right) => left.length - right.length)[0])
    return
  }

  const types = schemaTypes(schema)
  if (types.length && !types.some((type) => propertyMatchesType(value, type))) {
    issues.push({
      path,
      code: 'type',
      message: `${path || 'arguments'} must be ${types.join(' or ')}`
    })
    return
  }

  const enumValues = Array.isArray(schema.enum) ? schema.enum : undefined
  if (enumValues && !enumValues.some((candidate) => Object.is(candidate, value))) {
    issues.push({
      path,
      code: 'enum',
      message: `${path} must be one of: ${enumValues.map(String).join(', ')}`
    })
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      issues.push({ path, code: 'minimum', message: `${path} must be at least ${schema.minimum}` })
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      issues.push({ path, code: 'maximum', message: `${path} must be at most ${schema.maximum}` })
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      issues.push({
        path,
        code: 'minLength',
        message: `${path} must contain at least ${schema.minLength} character(s)`
      })
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      issues.push({
        path,
        code: 'maxLength',
        message: `${path} must contain at most ${schema.maxLength} character(s)`
      })
    }
    if (check.patterns && typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          issues.push({
            path,
            code: 'pattern',
            message: `${path} must match pattern ${schema.pattern}`
          })
        }
      } catch {
        // A malformed external schema should not make every tool call impossible.
      }
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      issues.push({
        path,
        code: 'minItems',
        message: `${path} must contain at least ${schema.minItems} item(s)`
      })
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      issues.push({
        path,
        code: 'maxItems',
        message: `${path} must contain at most ${schema.maxItems} item(s)`
      })
    }
    const itemSchema = schema.items
    if (itemSchema && typeof itemSchema === 'object' && !Array.isArray(itemSchema)) {
      value.forEach((item, index) =>
        collectSchemaIssues(
          itemSchema as Record<string, unknown>,
          item,
          `${path}[${index}]`,
          issues,
          check
        )
      )
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    const properties =
      schema.properties && typeof schema.properties === 'object'
        ? (schema.properties as Record<string, Record<string, unknown>>)
        : {}
    const required = Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : []
    for (const requiredName of required) {
      if (
        !Object.hasOwn(record, requiredName) ||
        record[requiredName] === undefined ||
        record[requiredName] === null
      ) {
        const requiredPath = childPath(path, requiredName)
        issues.push({
          path: requiredPath,
          code: 'required',
          message: `${requiredPath} is required`
        })
      }
    }
    for (const [name, propertyValue] of Object.entries(record)) {
      const property = Object.hasOwn(properties, name) ? properties[name] : undefined
      if (!property || propertyValue === undefined || propertyValue === null) continue
      collectSchemaIssues(property, propertyValue, childPath(path, name), issues, check)
    }
  }
}

function conditionalIssues(
  toolName: string,
  args: Record<string, unknown>
): AgentToolArgumentIssue[] {
  const required = (path: string): AgentToolArgumentIssue => ({
    path,
    code: 'required',
    message: `${path} is required when ${
      toolName === 'manage_todo_list' ? 'operation is write' : `status is ${String(args.status)}`
    }`
  })
  if (
    toolName === 'manage_todo_list' &&
    args.operation === 'write' &&
    !Array.isArray(args.todoList)
  ) {
    return [required('todoList')]
  }
  if (
    toolName === 'update_goal' &&
    args.status === 'complete' &&
    !String(args.verification || '').trim()
  ) {
    return [required('verification')]
  }
  if (
    toolName === 'update_goal' &&
    args.status === 'blocked' &&
    !String(args.blocker_key || '').trim()
  ) {
    return [required('blocker_key')]
  }
  return []
}

function canonicalArgumentKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
}

function parseArrayString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed : value
  } catch {
    return value
  }
}

/**
 * A list item given as text where the schema asks for an object with one required text field
 * becomes that field, as `ask_user` options written as plain labels: refused, the question was a
 * round lost. Walks only the schema's own properties and items.
 */
function wrapTextItems(schema: unknown, value: unknown, path: string, repairs: string[]): unknown {
  if (!schema || typeof schema !== 'object') return value
  const { type, items, properties } = schema as Record<string, unknown>
  if (type === 'array' && Array.isArray(value)) {
    const item = items && typeof items === 'object' ? (items as Record<string, unknown>) : {}
    const required = Array.isArray(item.required) ? item.required : []
    const itemProperties = (item.properties ?? {}) as Record<string, { type?: unknown }>
    const field =
      item.type === 'object' &&
      required.length === 1 &&
      itemProperties[String(required[0])]?.type === 'string'
        ? String(required[0])
        : undefined
    let changed = false
    const next = value.map((entry, index) => {
      const entryPath = `${path}[${index}]`
      let wrapped: unknown
      if (field && typeof entry === 'string') {
        repairs.push(`${entryPath}: text → ${field}`)
        wrapped = { [field]: entry }
      } else {
        wrapped = wrapTextItems(items, entry, entryPath, repairs)
      }
      if (wrapped !== entry) changed = true
      return wrapped
    })
    return changed ? next : value
  }
  if (!properties || typeof properties !== 'object') return value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  let next: Record<string, unknown> | undefined
  for (const [name, property] of Object.entries(properties)) {
    const current = (value as Record<string, unknown>)[name]
    if (current === undefined) continue
    const wrapped = wrapTextItems(property, current, path ? `${path}.${name}` : name, repairs)
    if (wrapped !== current) (next ??= { ...(value as Record<string, unknown>) })[name] = wrapped
  }
  return next ?? value
}

/**
 * Argument names models bring from other agent harnesses, by the SideKick argument that means the
 * same thing, compared like canonicalArgumentKey: Claude Code's and Gemini CLI's file_path and
 * absolute_path, OpenCode's filePath, Cursor's target_file, Codex's workdir and Claude Code's
 * run_in_background.
 */
const ARGUMENT_ALIASES: Record<string, readonly string[]> = {
  path: ['filepath', 'absolutepath', 'targetfile', 'dirpath'],
  file_path: ['path', 'absolutepath', 'targetfile'],
  old_string: ['oldtext'],
  new_string: ['newtext'],
  cwd: ['workdir', 'workingdirectory', 'directory'],
  background: ['runinbackground']
}

function positiveNumber(value: unknown, minimum: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum
    ? Math.trunc(value)
    : undefined
}

/**
 * Normalize unambiguous syntax differences and argument names learned from other harnesses;
 * never invent semantic arguments.
 */
export function normalizeAgentToolArguments(
  tool: AgentToolDefinition,
  args: Record<string, unknown>
): { arguments: Record<string, unknown>; repairs: string[] } {
  const properties = tool.function.parameters.properties ?? {}
  const normalized = { ...args }
  const repairs: string[] = []
  const expectedByCanonical = new Map<string, string[]>()
  for (const name of Object.keys(properties)) {
    const key = canonicalArgumentKey(name)
    expectedByCanonical.set(key, [...(expectedByCanonical.get(key) ?? []), name])
  }
  for (const [targetName, aliases] of Object.entries(ARGUMENT_ALIASES)) {
    if (!(targetName in properties) || normalized[targetName] !== undefined) continue
    const sources = Object.keys(normalized).filter(
      (name) =>
        !(name in properties) &&
        normalized[name] !== undefined &&
        aliases.includes(canonicalArgumentKey(name))
    )
    // Two spellings of one argument are ambiguous; the invalid-argument error lists both.
    if (sources.length !== 1) continue
    normalized[targetName] = normalized[sources[0]]
    delete normalized[sources[0]]
    repairs.push(`${sources[0]} → ${targetName}`)
  }
  // Claude Code, Codex, OpenCode and Gemini CLI read a file from a line offset for a number of
  // lines. Most count offsets from 1; a 0-based one starts a line early, and the reply's line
  // numbers show where it starts.
  if (
    'start_line' in properties &&
    'end_line' in properties &&
    !('offset' in properties) &&
    !('limit' in properties) &&
    normalized.start_line === undefined &&
    normalized.end_line === undefined
  ) {
    const offset = positiveNumber(normalized.offset, 0)
    const limit = positiveNumber(normalized.limit, 1)
    const startLine = Math.max(1, offset ?? 1)
    if (offset !== undefined) {
      normalized.start_line = startLine
      delete normalized.offset
      repairs.push('offset → start_line')
    }
    if (limit !== undefined) {
      normalized.end_line = startLine + limit - 1
      delete normalized.limit
      repairs.push('limit → end_line')
    }
  }
  for (const sourceName of Object.keys(normalized)) {
    if (sourceName in properties) continue
    const matches = expectedByCanonical.get(canonicalArgumentKey(sourceName)) ?? []
    if (matches.length !== 1 || matches[0] in normalized) continue
    const targetName = matches[0]
    normalized[targetName] = normalized[sourceName]
    delete normalized[sourceName]
    repairs.push(`${sourceName} → ${targetName}`)
  }
  for (const [name, property] of Object.entries(properties)) {
    if (
      property.type === 'boolean' &&
      typeof normalized[name] === 'string' &&
      /^(?:true|false)$/i.test(normalized[name] as string)
    ) {
      normalized[name] = String(normalized[name]).toLowerCase() === 'true'
      repairs.push(`${name}: parsed boolean`)
    }
    if (
      (property.type === 'number' || property.type === 'integer') &&
      typeof normalized[name] === 'string' &&
      /^\s*-?\d+(?:\.\d+)?\s*$/.test(normalized[name] as string)
    ) {
      normalized[name] = Number(normalized[name])
      repairs.push(`${name}: parsed number`)
    }
    if (property.type !== 'array' || !(name in normalized)) continue
    const parsed = parseArrayString(normalized[name])
    if (parsed !== normalized[name]) {
      normalized[name] = parsed
      repairs.push(`${name}: parsed JSON array`)
    }
  }
  return {
    arguments: wrapTextItems(tool.function.parameters, normalized, '', repairs) as Record<
      string,
      unknown
    >,
    repairs
  }
}

export function prepareAgentToolCall(
  catalog: AgentToolCatalogOptions,
  call: AgentToolCall
): PreparedAgentToolCall {
  let argumentSnapshot: Record<string, unknown>
  try {
    argumentSnapshot = snapshotArguments(call.arguments)
  } catch {
    // Never retain or echo the rejected object or native clone/getter error.
    return { call: { ...call, arguments: {} }, repairs: [], argumentSnapshotFailed: true }
  }
  const entries = getAgentToolCatalog(catalog)
  const exact = entries.find(({ definition }) => definition.function.name === call.name)
  const caseMatches = exact
    ? []
    : entries.filter(
        ({ definition }) => definition.function.name.toLowerCase() === call.name.toLowerCase()
      )
  const entry = exact ?? (caseMatches.length === 1 ? caseMatches[0] : undefined)
  if (!entry) return { call: { ...call, arguments: argumentSnapshot }, repairs: [] }
  const repairs =
    entry.definition.function.name === call.name
      ? []
      : [`${call.name} → ${entry.definition.function.name}`]
  const normalized = normalizeAgentToolArguments(entry.definition, argumentSnapshot)
  return {
    call: { ...call, name: entry.definition.function.name, arguments: normalized.arguments },
    repairs: [...repairs, ...normalized.repairs]
  }
}

/**
 * Issues with input against a schema SideKick does not control, such as a web page's tool; null
 * when the schema is too intricate to check within budget, which leaves checking to its owner.
 */
export function externalSchemaIssues(
  schema: Record<string, unknown>,
  value: unknown,
  steps = 5_000
): AgentToolArgumentIssue[] | null {
  const issues: AgentToolArgumentIssue[] = []
  try {
    collectSchemaIssues(schema, value, '', issues, { patterns: false, steps })
  } catch (error) {
    if (error instanceof SchemaCheckBudgetSpent || error instanceof RangeError) return null
    throw error
  }
  return issues
}

export function validateAgentToolArguments(
  tool: AgentToolDefinition,
  args: Record<string, unknown>
): AgentToolArgumentIssue[] {
  const issues: AgentToolArgumentIssue[] = []
  collectSchemaIssues(tool.function.parameters, args, '', issues)
  issues.push(...conditionalIssues(tool.function.name, args))
  return issues
}

function invalidArgumentMessage(
  toolName: string,
  args: Record<string, unknown>,
  issues: AgentToolArgumentIssue[]
): string {
  const missing = issues.filter(({ code }) => code === 'required').map(({ path }) => path)
  const invalid = issues.filter(({ code }) => code !== 'required').map(({ message }) => message)
  const parts = [`${toolName} received invalid arguments.`]
  if (missing.length) parts.push(`Missing required fields: ${missing.join(', ')}.`)
  if (invalid.length) parts.push(`Invalid fields: ${invalid.join('; ')}.`)
  parts.push(`Received fields: ${Object.keys(args).sort().join(', ') || '(none)'}.`)
  return parts.join(' ')
}

export function validatePreparedAgentToolCall(
  catalog: AgentToolCatalogOptions,
  call: AgentToolCall,
  title: string,
  startedAt = Date.now(),
  repairs: readonly string[] = [],
  argumentSnapshotFailed = false
): ToolExecutionResult | null {
  const catalogEntry = getAgentToolEntry(catalog, call.name)
  const gatingSkill = catalogEntry ? undefined : gatingSkillForTool(call.name)
  if (gatingSkill && !catalog.activeSkillIds?.includes(gatingSkill)) {
    // A later run sees the tool in history but not in its list until the skill loads again.
    return toolExecutionFailed({
      title,
      code: 'unknown_tool',
      message: `${call.name} arrives with the ${gatingSkill} skill, which is not loaded in this run.`,
      recoveryAction: 'change_strategy',
      recovery: `Call use_skill with skill_id "${gatingSkill}", then call ${call.name} again.`,
      startedAt
    })
  }
  const connectorTool =
    !catalogEntry &&
    catalog.mcpDirectory?.length &&
    (call.name.startsWith('mcp__') ||
      catalog.mcpDirectory.some((entry) => entry.tools.includes(call.name)))
  if (connectorTool) {
    // Each run starts with no connector tools enabled, though an earlier run's calls are in history.
    return toolExecutionFailed({
      title,
      code: 'unknown_tool',
      message: `${call.name} is a connector tool that is not enabled in this run.`,
      recoveryAction: 'change_strategy',
      recovery: 'Call search_tools with the tool name, then call the tool it returns.',
      startedAt
    })
  }
  if (!catalogEntry) {
    const equivalent = otherHarnessEquivalent(call.name, toolNames(catalog))
    const required = equivalent
      ? (getAgentToolEntry(catalog, equivalent.tool)?.definition.function.parameters.required ?? [])
      : []
    return toolExecutionFailed({
      title,
      code: 'unknown_tool',
      message: equivalent
        ? `Tool is not available in this run: ${call.name}. SideKick's equivalent is ${equivalent.tool}.`
        : `Tool is not available in this run: ${call.name}`,
      recoveryAction: 'change_strategy',
      recovery: equivalent
        ? `Call ${equivalent.tool}${equivalent.how ? ` ${equivalent.how}` : ''}, with its own arguments${required.length ? ` (required: ${required.join(', ')})` : ''}.`
        : 'Choose a tool from the current tool catalog.',
      startedAt
    })
  }
  if (argumentSnapshotFailed) {
    return toolExecutionFailed({
      title,
      code: 'invalid_arguments',
      message: 'Tool arguments must be safely copyable JSON data.',
      retryable: true,
      recoveryAction: 'correct_input',
      startedAt
    })
  }
  const incomplete = readIncompleteToolInputError(call.arguments)
  const invalid = incomplete
    ? [{ path: 'arguments', code: 'type' as const, message: incomplete }]
    : validateAgentToolArguments(catalogEntry.definition, call.arguments)
  if (!invalid.length) return null
  const message = incomplete
    ? `${call.name} received incomplete JSON arguments. ${incomplete}`
    : invalidArgumentMessage(call.name, call.arguments, invalid)
  return toolExecutionFailed({
    title,
    code: 'invalid_arguments',
    message,
    retryable: true,
    recoveryAction: 'correct_input',
    recovery:
      `Submit one corrected ${call.name} call with every required field. ` +
      `Do not repeat the unchanged arguments.${repairs.length ? ` SideKick normalized: ${repairs.join(', ')}.` : ''}`,
    data: {
      ok: false,
      success: false,
      error: message,
      code: 'invalid_arguments',
      retryable: true,
      recoveryAction: 'correct_input',
      issues: invalid,
      receivedFields: Object.keys(call.arguments).sort()
    },
    startedAt
  })
}

function toolNames(catalog: AgentToolCatalogOptions): Set<string> {
  return new Set(getAgentToolCatalog(catalog).map((entry) => entry.definition.function.name))
}

/** How this run creates a file, named with the editing tool the model actually has. */
function newFileHint(catalog: AgentToolCatalogOptions): string {
  const names = toolNames(catalog)
  if (names.has('apply_patch')) return 'use apply_patch Add File'
  const write = ['Write', 'write'].find((name) => names.has(name))
  return write
    ? `use ${write} with the complete content`
    : 'ask the user, since this run cannot create files'
}

/**
 * What a path outside the project means for the agent: the folder is not granted to this chat.
 * The ways forward are the user's: a chat in that folder's project, which this chat can start
 * and the user grants on the start card, or copying the files in. Never a way around the check.
 */
function outsideProjectRecovery(catalog: AgentToolCatalogOptions): string {
  return (
    "That folder is not granted to this chat: SideKick's file and command tools reach only this chat's project folder. " +
    'If you meant a file in this project, use its path relative to the project root. ' +
    'Do not try to reach the folder another way, such as a path with .., a link, the shell or another tool. ' +
    (toolNames(catalog).has('start_session')
      ? 'If the task needs it and the folder is a SideKick project, start a chat there with start_session and that project; the user grants it on the start card. Otherwise tell the user they can add the folder as a project in SideKick, or copy the files they want into this project.'
      : 'If the task needs it, tell the user: they can add the folder as a project in SideKick and work on it in a chat there, or copy the files they want into this project.')
  )
}

function executionError(
  title: string,
  error: unknown,
  startedAt: number,
  signal: AbortSignal,
  catalog: AgentToolCatalogOptions
): ToolExecutionResult {
  if (error instanceof ToolRuntimeTimeoutError) {
    return toolExecutionFailed({
      title,
      code: 'timeout',
      message: error.message,
      retryable: true,
      recoveryAction: 'refresh_state',
      recovery:
        'The operation timed out, but side effects may already have occurred. Inspect current state or command status before retrying. Never blindly replay a mutation or external submission. Reduce scope where possible.',
      startedAt
    })
  }
  if (error instanceof AgentToolExecutionError) {
    return toolExecutionFailed({
      title,
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      recovery: error.recovery,
      recoveryAction: error.recoveryAction,
      status:
        error.code === 'cancelled'
          ? 'cancelled'
          : error.code === 'permission_denied'
            ? 'denied'
            : 'error',
      startedAt
    })
  }
  if (error instanceof OutsideProjectError) {
    return toolExecutionFailed({
      title,
      code: 'workspace_scope',
      message: error.message,
      retryable: false,
      recoveryAction: 'change_strategy',
      recovery: outsideProjectRecovery(catalog),
      startedAt
    })
  }
  const message = error instanceof Error ? error.message : String(error)
  const cancelled = signal.aborted || (error instanceof Error && error.name === 'AbortError')
  if (!cancelled && error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    return toolExecutionFailed({
      title,
      code: 'not_found',
      message,
      retryable: true,
      recoveryAction: 'correct_input',
      recovery: `The requested file or executable was not found. Verify the path or dependency. If the task explicitly requires a new file, ${newFileHint(catalog)}; do not retry reading the unchanged missing path.`,
      startedAt
    })
  }
  return toolExecutionFailed({
    title,
    code: cancelled ? 'cancelled' : 'internal',
    message: cancelled ? 'Tool execution was cancelled' : message,
    retryable: false,
    status: cancelled ? 'cancelled' : 'error',
    startedAt
  })
}

/**
 * The only entry point for main-process agent tool execution.
 *
 * The registry rejects tools outside the run profile, validates the shared
 * schema before side effects, catches every executor failure, and always
 * returns the canonical result envelope.
 */
export class AgentToolRegistry {
  private readonly pipeline = new ToolExecutionPipeline()
  private readonly scheduler = new Map<
    string,
    { exclusive: Promise<void>; readers: Set<Promise<unknown>> }
  >()

  constructor(private readonly redactor: CredentialRedactor = credentialRedactor) {}

  registerGuard(guard: ToolExecutionGuard): () => void {
    return this.pipeline.registerGuard(guard)
  }

  registerBeforeExecute(hook: ToolExecutionBeforeHook): () => void {
    return this.pipeline.registerBefore(hook)
  }

  registerAroundExecute(hook: ToolExecutionAroundHook): () => void {
    return this.pipeline.registerAround(hook)
  }

  registerAfterExecute<T>(hook: ToolExecutionAfterHook<T>): () => void {
    return this.pipeline.registerAfter(hook)
  }

  private schedule<T>(
    runId: string,
    concurrency: AgentToolConcurrency,
    body: () => Promise<T>
  ): Promise<T> {
    let state = this.scheduler.get(runId)
    if (!state) {
      state = { exclusive: Promise.resolve(), readers: new Set() }
      this.scheduler.set(runId, state)
    }
    // An approved call was authorized before it ran, so it runs beside its siblings.
    if (concurrency === 'parallel' || concurrency === 'approved-parallel') {
      const work = state.exclusive.then(body)
      state.readers.add(work)
      void work.then(
        () => state!.readers.delete(work),
        () => state!.readers.delete(work)
      )
      return work
    }
    const predecessors = Promise.allSettled([state.exclusive, ...state.readers])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    state.exclusive = gate
    return predecessors.then(body).finally(release)
  }

  /**
   * Every result, failures included, leaves with stored credential values redacted, before the
   * run journal, the renderer or the model sees it. Tools that write output while they run redact
   * it at its source as well.
   */
  async execute(
    input: ExecuteAgentToolInput,
    executor: AgentToolExecutor
  ): Promise<ToolExecutionResult> {
    return this.redactor.redactDeep(await this.executeUnredacted(input, executor))
  }

  private async executeUnredacted(
    input: ExecuteAgentToolInput,
    executor: AgentToolExecutor
  ): Promise<ToolExecutionResult> {
    const startedAt = Date.now()
    const prepared = prepareAgentToolCall(input.catalog, input.call)
    const invalid = validatePreparedAgentToolCall(
      input.catalog,
      prepared.call,
      input.title,
      startedAt,
      prepared.repairs,
      prepared.argumentSnapshotFailed
    )
    if (invalid) return invalid
    // Snapshot correlation before queueing; a reused caller context must not relabel
    // a delayed execution. The prepared call overrides any caller-supplied call ID.
    const executionContext = { ...input.context, toolCallId: prepared.call.id }
    if (executionContext.signal.aborted) {
      return toolExecutionFailed({
        title: input.title,
        code: 'cancelled',
        message: 'Tool execution was cancelled before it started',
        status: 'cancelled',
        startedAt
      })
    }
    try {
      const entry = getAgentToolEntry(input.catalog, prepared.call.name)
      const requestedShellTimeout =
        prepared.call.name === 'shell' && prepared.call.arguments.background !== true
          ? Math.max(1, Math.min(86_400, Number(prepared.call.arguments.timeout) || 30)) * 1_000 +
            5_000
          : undefined
      const value = await this.schedule(
        executionContext.runId,
        entry?.concurrency ?? 'exclusive',
        () =>
          this.pipeline.execute({
            name: prepared.call.name,
            arguments: prepared.call.arguments,
            signal: executionContext.signal,
            timeoutMs: requestedShellTimeout ?? entry?.timeoutMs,
            body: (signal) => executor(prepared.call.arguments, { ...executionContext, signal })
          })
      )
      return normalizeToolExecutionResult(input.title, value, startedAt, Date.now())
    } catch (error) {
      return executionError(input.title, error, startedAt, executionContext.signal, input.catalog)
    }
  }
}
