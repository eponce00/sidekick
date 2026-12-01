export type WorkspaceInstructionSourceKind = 'global' | 'project'

export interface WorkspaceInstructionSource {
  /** Absolute canonical path used for deduplication. */
  path: string
  /** Compact user-facing path, relative to the project or home directory. */
  displayPath: string
  kind: WorkspaceInstructionSourceKind
  /** Project-relative directory whose descendants this instruction file governs. */
  scope: string
  truncated: boolean
}

/** The user-wide instructions the Settings box edits: the file the agent loads for every chat. */
export interface GlobalInstructions {
  text: string
  /** Where the text lives, such as `~/.sidekick/AGENTS.md`. */
  displayPath: string
  /** Longer text would be cut when the agent loads it. */
  maxChars: number
}

export interface WorkspaceRulesResult {
  content: string
  sources: string[]
  sourceDetails: WorkspaceInstructionSource[]
  truncated: boolean
}

export interface WorkspaceInstructionResolution extends WorkspaceRulesResult {
  /** A mutation must be retried after the model has reviewed newly loaded scoped rules. */
  retryRequired: boolean
}
