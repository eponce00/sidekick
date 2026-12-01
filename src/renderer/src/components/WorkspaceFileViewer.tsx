import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ExternalLink,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Loader2
} from 'lucide-react'
import { MessageMarkdown } from './MessageMarkdown'
import type { WorkspaceFileViewRequest } from '../utils/workspaceFileViewer'
import { extensionOf, highlightLines, languageFor } from '../utils/codeHighlight'
import './WorkspaceFileViewer.css'

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'])
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx'])

type ViewerState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'image'; dataUrl: string }
  | { kind: 'markdown'; content: string; totalLines: number }
  | { kind: 'code'; content: string; language: string | null; totalLines: number }

/** The same file as before keeps its state object, so a refresh does not redo highlighting or scroll. */
function sameView(a: ViewerState, b: ViewerState): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'image' && b.kind === 'image') return a.dataUrl === b.dataUrl
  if (a.kind === 'error' && b.kind === 'error') return a.message === b.message
  return (
    (a.kind === 'code' || a.kind === 'markdown') &&
    (b.kind === 'code' || b.kind === 'markdown') &&
    a.content === b.content &&
    a.totalLines === b.totalLines
  )
}

export function WorkspaceFileViewer({
  request,
  refreshKey = 0,
  onBack
}: {
  request: WorkspaceFileViewRequest
  /** Changes when files on disk changed; the open file is read again and shown in place. */
  refreshKey?: number
  onBack: () => void
}): React.JSX.Element {
  const [state, setViewState] = useState<ViewerState>({ kind: 'loading' })
  const setState = (next: ViewerState): void =>
    setViewState((previous) => (sameView(previous, next) ? previous : next))
  const targetLineRef = useRef<HTMLElement | null>(null)
  const extension = extensionOf(request.filePath)
  const fileName = request.filePath.split(/[\\/]/).pop() ?? request.filePath
  const directory = request.filePath.slice(0, request.filePath.length - fileName.length)

  useEffect(() => {
    // ActivityPanel keys the viewer by file, so each file starts from the loading state.
    let cancelled = false
    const load = async (): Promise<void> => {
      if (IMAGE_EXTENSIONS.has(extension)) {
        const result = await window.api.workspace.readImage(request.workspaceRoot, request.filePath)
        if (cancelled) return
        setState(
          result.ok && result.dataUrl
            ? { kind: 'image', dataUrl: result.dataUrl }
            : { kind: 'error', message: result.error || 'Could not read this image' }
        )
        return
      }
      const result = await window.api.workspace.readFile(request.workspaceRoot, request.filePath)
      if (cancelled) return
      if (!result.ok || result.content === null) {
        setState({ kind: 'error', message: result.error || 'Could not read this file' })
        return
      }
      const totalLines = result.totalLines ?? result.content.split('\n').length
      setState(
        MARKDOWN_EXTENSIONS.has(extension)
          ? { kind: 'markdown', content: result.content, totalLines }
          : { kind: 'code', content: result.content, language: languageFor(extension), totalLines }
      )
    }
    void load().catch((error: unknown) => {
      if (!cancelled) setState({ kind: 'error', message: String(error) })
    })
    return () => {
      cancelled = true
    }
  }, [extension, refreshKey, request.filePath, request.workspaceRoot])

  // Highlight once per content change; the result is an escaped HTML string
  // produced by highlight.js, so it is safe to inject.
  const highlighted = useMemo(() => {
    if (state.kind !== 'code') return null
    return highlightLines(state.content, state.language)
  }, [state])

  // Only the first showing of a reference scrolls to its line; a refresh keeps where the reader is.
  const scrolledTo = useRef<string | null>(null)
  useEffect(() => {
    const target = targetLineRef.current
    const key = `${request.filePath}:${request.line ?? ''}`
    if (!target || scrolledTo.current === key) return
    scrolledTo.current = key
    target.scrollIntoView({ block: 'center' })
  }, [highlighted, request.filePath, request.line])

  const shownLines =
    state.kind === 'code' || state.kind === 'markdown'
      ? state.content.replace(/\n$/, '').split('\n').length
      : 0
  const truncated =
    (state.kind === 'code' || state.kind === 'markdown') && state.totalLines > shownLines

  const Icon = IMAGE_EXTENSIONS.has(extension)
    ? ImageIcon
    : MARKDOWN_EXTENSIONS.has(extension)
      ? FileText
      : FileCode2

  return (
    <div className="workspace-file-viewer">
      <div className="workspace-file-viewer-header">
        <button
          type="button"
          className="workspace-file-viewer-back"
          onClick={onBack}
          aria-label="Back to file tree"
          title="Back to files"
        >
          <ArrowLeft size={14} />
        </button>
        <Icon className="workspace-file-viewer-icon" size={14} aria-hidden="true" />
        <span className="workspace-file-viewer-name" title={request.filePath}>
          {directory && <span className="workspace-file-viewer-dir">{directory}</span>}
          {fileName}
        </span>
        <button
          type="button"
          className="workspace-file-viewer-action"
          onClick={() =>
            void window.api.workspace.openFileReference(request.filePath, request.workspaceRoot)
          }
          onContextMenu={(event) => {
            event.preventDefault()
            void window.api.workspace.showPathMenu(request.filePath, request.workspaceRoot)
          }}
          aria-label="Open in external app"
          title="Open in external app · right-click for more"
        >
          <ExternalLink size={13} />
        </button>
      </div>

      <div className="workspace-file-viewer-body">
        {state.kind === 'loading' && (
          <div className="activity-empty">
            <Loader2 size={16} className="icon-spin" />
            <p>Loading…</p>
          </div>
        )}
        {state.kind === 'error' && (
          <div className="activity-empty">
            <p>{state.message}</p>
          </div>
        )}
        {state.kind === 'image' && (
          <div className="workspace-file-viewer-image">
            <img src={state.dataUrl} alt={fileName} />
          </div>
        )}
        {state.kind === 'markdown' && (
          <div className="workspace-file-viewer-markdown message-content">
            <MessageMarkdown content={state.content} workspaceRoot={request.workspaceRoot} />
          </div>
        )}
        {state.kind === 'code' && highlighted && (
          <pre className="workspace-file-viewer-code">
            <code className="hljs">
              {highlighted.map((lineHtml, index) => {
                const lineNumber = index + 1
                const isTarget = request.line === lineNumber
                return (
                  <span
                    key={lineNumber}
                    ref={isTarget ? targetLineRef : undefined}
                    className={`workspace-file-viewer-line${isTarget ? ' is-target' : ''}`}
                  >
                    <span className="workspace-file-viewer-gutter" aria-hidden="true">
                      {lineNumber}
                    </span>
                    <span dangerouslySetInnerHTML={{ __html: lineHtml || ' ' }} />
                  </span>
                )
              })}
            </code>
          </pre>
        )}
        {truncated && (
          <div className="workspace-file-viewer-truncated">
            Showing the first {shownLines.toLocaleString()} of {state.totalLines.toLocaleString()}{' '}
            lines — open externally for the full file.
          </div>
        )}
      </div>
    </div>
  )
}
