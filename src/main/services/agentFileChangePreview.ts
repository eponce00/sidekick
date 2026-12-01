import { lstat, readFile } from 'node:fs/promises'
import type { AgentApprovalPreview } from '../../shared/agentRuntime'
import {
  workspaceMutationRequestFromTool,
  workspaceMutationTargetPaths,
  type WorkspaceFileChangeAction,
  type WorkspaceMutationRequest
} from '../../shared/workspaceMutations'
import { projectRelativePath, resolveSecureWorkspacePath } from '../utils/workspacePaths'
import { decodeWorkspaceText } from '../utils/workspaceText'
import { credentialRedactor } from './credentialRedaction'
import { previewWorkspaceMutation } from './workspaceMutationService'

/** Longest diff put on an approval card; the full change is still reviewable after it runs. */
export const MAX_APPROVAL_DIFF_CHARACTERS = 48_000

/** Largest existing file a diff is worked out for; bigger ones show only their path and size. */
const MAX_DIFFED_FILE_BYTES = 2 * 1024 * 1024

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

/** A target file that is too large or not text, which the card describes without a diff. */
async function undiffableTarget(
  workspaceRoot: string,
  request: WorkspaceMutationRequest
): Promise<AgentApprovalPreview | undefined> {
  for (const target of workspaceMutationTargetPaths(request)) {
    const relativePath = projectRelativePath(workspaceRoot, target)
    const absolutePath = await resolveSecureWorkspacePath(workspaceRoot, relativePath, {
      rejectLinks: true
    })
    const info = await lstat(absolutePath).catch(() => undefined)
    if (!info?.isFile()) continue
    const tooLarge = info.size > MAX_DIFFED_FILE_BYTES
    if (!tooLarge && decodeWorkspaceText(await readFile(absolutePath))) continue
    return {
      summary: 'The agent asks to change this file.',
      changes: [],
      facts: [
        { label: 'File', value: relativePath.replaceAll('\\', '/') },
        { label: 'Size', value: size(info.size) },
        { label: 'Note', value: tooLarge ? 'Too large to show a diff' : 'Replaces a binary file' }
      ]
    }
  }
  return undefined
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
      const relativePath = projectRelativePath(workspaceRoot, request.filePath)
      const info = await lstat(
        await resolveSecureWorkspacePath(workspaceRoot, relativePath, { rejectLinks: true })
      )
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
    const withoutDiff = await undiffableTarget(workspaceRoot, request)
    if (withoutDiff) return withoutDiff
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
