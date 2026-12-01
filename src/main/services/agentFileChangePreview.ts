import { stat } from 'node:fs/promises'
import type { AgentApprovalPreview } from '../../shared/agentRuntime'
import {
  workspaceMutationRequestFromTool,
  type WorkspaceFileChangeAction
} from '../../shared/workspaceMutations'
import { resolveSecureWorkspacePath } from '../utils/workspacePaths'
import { credentialRedactor } from './credentialRedaction'
import { previewWorkspaceMutation } from './workspaceMutationService'

/** Longest diff put on an approval card; the full change is still reviewable after it runs. */
export const MAX_APPROVAL_DIFF_CHARACTERS = 48_000

const VERBS: Record<WorkspaceFileChangeAction, string> = {
  add: 'Creates',
  update: 'Edits',
  delete: 'Deletes',
  move: 'Moves'
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * What an edit, write, delete or patch would change, worked out in the main process from the
 * file as it is now, through the same planner that applies the change. Returns nothing when the
 * change cannot be planned (the call itself then reports why), so the card shows the raw
 * arguments alone.
 */
export async function fileChangeApprovalPreview(
  workspaceRoot: string,
  name: string,
  args: Record<string, unknown>
): Promise<AgentApprovalPreview | undefined> {
  try {
    const request = workspaceMutationRequestFromTool(name, args)
    if (request.kind === 'delete') {
      // The file's contents are not needed to approve removing it, so none are read.
      const info = await stat(await resolveSecureWorkspacePath(workspaceRoot, request.filePath))
      if (!info.isFile()) return undefined
      return {
        summary: 'The agent asks to delete this file.',
        changes: [],
        facts: [
          { label: 'File', value: request.filePath },
          { label: 'Size', value: size(info.size) }
        ]
      }
    }
    const result = await previewWorkspaceMutation(workspaceRoot, request)
    if (!result.ok || !result.changed) return undefined
    const [first] = result.files
    const redacted = credentialRedactor.redact(result.diff)
    const truncated = redacted.length > MAX_APPROVAL_DIFF_CHARACTERS
    return {
      summary:
        result.files.length === 1
          ? `${VERBS[first.action]} ${first.movePath ? `${first.path} as ${first.movePath}` : first.path}.`
          : `Changes ${result.files.length} files.`,
      changes: [],
      diff: truncated
        ? `${redacted.slice(0, MAX_APPROVAL_DIFF_CHARACTERS)}\n... diff truncated ...`
        : redacted
    }
  } catch {
    return undefined
  }
}
