import {
  Children,
  memo,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import { MarkdownTable, MarkdownTableHeader } from './MarkdownTable'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import { rehypeTwemoji } from 'rehype-twemoji'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileCode,
  FileText,
  Image as ImageIcon,
  ImageOff,
  MapPin,
  Maximize2,
  X
} from 'lucide-react'
import { parseMessageWithArtifacts } from '../utils/artifactParser'
import { parseMapLink, type MapLinkLocation } from '../utils/mapLinks'
import { splitMarkdownRenderBlocks } from '../utils/markdownStreaming'
import { escapeCurrencyDollars } from '../utils/markdownCurrency'
import { requestWorkspaceFileView } from '../utils/workspaceFileViewer'
import Artifact from './artifacts/Artifact'
import { MessageMapCard } from './MessageMapCard'
import { SiteIcon } from './SiteIcon'
import { copyText } from '../utils/clipboard'
import { useImageSource } from './chatSurface'
import { SurfaceImage } from './SurfaceImage'
import './MessageMarkdown.css'

interface MarkdownNode {
  type?: string
  tagName?: string
  value?: string
  url?: string
  properties?: Record<string, unknown>
  children?: MarkdownNode[]
}

interface GalleryImage {
  src: string
  alt: string
  /** On the tile, where `alt` is too long to fit; the enlarged view still shows `alt`. */
  caption?: string
  title?: string
  sourceHref?: string
}

interface MessageMarkdownProps {
  content: string
  richMedia?: boolean
  isStreaming?: boolean
  workspaceRoot?: string | null
  onArtifactResult?: (
    title: string,
    result: { success: boolean; error?: string; code?: string }
  ) => void
}

const FILE_REFERENCE_PATTERN =
  /(?:[A-Za-z]:[\\/][^\s`"'<>]+|(?:\.{1,2}[\\/])?[A-Za-z0-9_.@+-]+(?:[\\/][A-Za-z0-9_.@+ -]+)+\.[A-Za-z0-9]{1,12}|\b[A-Za-z0-9_.@+-]+\.(?:[cm]?[jt]sx?|md|json|ya?ml|toml|css|scss|html|py|go|rs|java|kt|swift|cpp|hpp|cs|sh|ps1|sql))(?::\d+)?/g

function fileReferencePath(value: string): string | null {
  const trimmed = value.trim()
  const match = trimmed.match(new RegExp(`^(?:${FILE_REFERENCE_PATTERN.source})$`))
  // The :line suffix stays on; the open hook splits it off and scrolls to it.
  return match ? trimmed : null
}

function remarkFileReferences(): (tree: MarkdownNode) => void {
  return (tree) => {
    const visit = (node: MarkdownNode): void => {
      if (
        !node.children ||
        node.type === 'link' ||
        node.type === 'code' ||
        node.type === 'inlineCode'
      )
        return
      const next: MarkdownNode[] = []
      for (const child of node.children) {
        if (child.type !== 'text' || !child.value) {
          visit(child)
          next.push(child)
          continue
        }
        let cursor = 0
        for (const match of child.value.matchAll(FILE_REFERENCE_PATTERN)) {
          const index = match.index ?? 0
          if (index > cursor) next.push({ type: 'text', value: child.value.slice(cursor, index) })
          const label = match[0]
          next.push({
            type: 'link',
            url: `#sidekick-file=${encodeURIComponent(label)}`,
            children: [{ type: 'text', value: label }]
          })
          cursor = index + label.length
        }
        if (cursor < child.value.length)
          next.push({ type: 'text', value: child.value.slice(cursor) })
      }
      node.children = next
    }
    visit(tree)
  }
}

const TRAILING_PUNCTUATION = /^[.,;:!?)]/
const OPENING_MARK = /[([{“‘"']$/

function addClassName(node: MarkdownNode, className: string): void {
  const properties = (node.properties ??= {})
  const existing = properties.className
  properties.className = [
    ...(Array.isArray(existing) ? existing : existing ? [String(existing)] : []),
    className
  ]
}

/**
 * Marks inline code and links that a full stop, comma or closing bracket follows, or an opening
 * bracket or quote precedes, so their chip's padding on that side can shrink and the mark sits as
 * close as it does beside plain text.
 */
function rehypeTrailingPunctuation(): (tree: MarkdownNode) => void {
  return (tree) => {
    const visit = (node: MarkdownNode): void => {
      const children = node.children
      if (!children || node.tagName === 'pre') return
      children.forEach((child, index) => {
        if (child.type !== 'element') return
        visit(child)
        if (child.tagName !== 'code' && child.tagName !== 'a') return
        const previous = children[index - 1]
        if (previous?.type === 'text' && OPENING_MARK.test(previous.value ?? ''))
          addClassName(child, 'is-after-opening')
        const next = children[index + 1]
        if (next?.type === 'text' && TRAILING_PUNCTUATION.test(next.value ?? ''))
          addClassName(child, 'is-before-punctuation')
      })
    }
    visit(tree)
  }
}

function nodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return nodeText((node as { props?: { children?: ReactNode } }).props?.children)
  }
  return ''
}

function MarkdownCodeBlock({
  children,
  className
}: {
  children: ReactNode
  className?: string
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const content = nodeText(children).replace(/\n$/, '')
  const language = className?.match(/(?:^|\s)language-([\w+-]+)/)?.[1]
  return (
    <div className="markdown-code-block">
      <div className="markdown-code-header">
        <span className="markdown-code-language">{language || 'Code'}</span>
        <button
          type="button"
          onClick={() => {
            void copyText(content).then((written) => {
              if (!written) return
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1_200)
            })
          }}
          aria-label={copied ? 'Code copied' : 'Copy code'}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code className={className}>{children}</code>
      </pre>
    </div>
  )
}

interface ImageHints {
  alt: string
  position?: 'left' | 'right'
  size?: 'small' | 'medium' | 'half' | 'large'
}

function stringProperty(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  return undefined
}

function safeImageSource(value: unknown): string | undefined {
  const source = stringProperty(value)
  if (!source) return undefined
  if (/^data:image\/(?:png|jpeg|gif|webp|svg\+xml);/i.test(source)) return source
  try {
    const protocol = new URL(source).protocol
    return protocol === 'https:' || protocol === 'http:' ? source : undefined
  } catch {
    return undefined
  }
}

function parseImageHints(value?: string): ImageHints {
  const [rawAlt = '', ...rawHints] = (value || '').split('|')
  const hints = rawHints.map((hint) => hint.trim().toLowerCase())
  const position = hints.find((hint) => hint === 'left' || hint === 'right') as
    | ImageHints['position']
    | undefined
  const size = hints.find((hint) => ['small', 'medium', 'half', 'large'].includes(hint)) as
    | ImageHints['size']
    | undefined
  return { alt: rawAlt.trim() || 'Shared image', position, size }
}

function meaningfulChildren(node: MarkdownNode): MarkdownNode[] {
  return (node.children || []).filter(
    (child) => child.type !== 'text' || Boolean(child.value?.trim())
  )
}

function imageFromNode(node: MarkdownNode): GalleryImage | null {
  if (node.type === 'element' && node.tagName === 'img') {
    const properties = node.properties || {}
    if ('dataTwemoji' in properties || 'data-twemoji' in properties) return null
    const src = safeImageSource(properties.src)
    if (!src) return null
    const hints = parseImageHints(stringProperty(properties.alt))
    return {
      src,
      alt: hints.alt,
      title: stringProperty(properties.title)
    }
  }

  if (node.type === 'element' && node.tagName === 'a') {
    const children = meaningfulChildren(node)
    if (children.length !== 1) return null
    const image = imageFromNode(children[0])
    if (!image) return null
    return {
      ...image,
      sourceHref: isExternalHref(stringProperty(node.properties?.href))
        ? stringProperty(node.properties?.href)
        : image.src
    }
  }

  return null
}

function galleryImagesFromParagraph(node?: MarkdownNode): GalleryImage[] | null {
  if (!node) return null
  const children = meaningfulChildren(node)
  if (children.length === 0) return null
  const images = children.map(imageFromNode)
  if (images.some((image) => !image)) return null
  return images as GalleryImage[]
}

function textFromNode(node: MarkdownNode): string {
  if (node.type === 'text') return node.value || ''
  return (node.children || []).map(textFromNode).join('')
}

function isLocationPin(node: MarkdownNode): boolean {
  if (node.type !== 'element' || node.tagName !== 'img') return false
  const properties = node.properties || {}
  if (!('dataTwemoji' in properties || 'data-twemoji' in properties)) return false
  const alt = stringProperty(properties.alt)
  return alt === '📍' || alt === '🗺️' || alt === '🗺'
}

function mapLocationFromParagraph(node?: MarkdownNode): MapLinkLocation | null {
  if (!node) return null
  const children = meaningfulChildren(node)
  const links = children.filter((child) => child.type === 'element' && child.tagName === 'a')
  if (links.length !== 1 || children.some((child) => child !== links[0] && !isLocationPin(child))) {
    return null
  }
  const href = stringProperty(links[0].properties?.href)
  return href ? parseMapLink(href, textFromNode(links[0]).trim()) : null
}

function isExternalHref(href?: string): boolean {
  if (!href) return false
  try {
    const protocol = new URL(href).protocol
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

function sourceLabel(src: string): string {
  try {
    return new URL(src).hostname.replace(/^www\./, '')
  } catch {
    return 'Original image'
  }
}

function GalleryTile({
  image,
  index,
  total,
  hiddenCount,
  onOpen
}: {
  image: GalleryImage
  index: number
  total: number
  hiddenCount: number
  onOpen: (index: number, trigger: HTMLButtonElement) => void
}): React.JSX.Element {
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setFailed] = useState(false)
  const source = useImageSource(image.src)
  const failed = loadFailed || source.failed

  return (
    <button
      type="button"
      className={`message-image-tile ${loaded ? 'is-loaded' : ''} ${failed ? 'is-failed' : ''}`}
      aria-label={`Open image ${index + 1} of ${total}: ${image.alt}`}
      onClick={(event) => onOpen(index, event.currentTarget)}
    >
      {!loaded && !failed && <span className="message-image-skeleton" aria-hidden="true" />}
      {failed ? (
        <span className="message-image-error">
          <ImageOff size={17} aria-hidden="true" />
          <span>Image unavailable</span>
        </span>
      ) : (
        source.src && (
          <img
            src={source.src}
            alt={image.alt}
            title={image.title}
            loading="lazy"
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )
      )}
      <span className="message-image-caption">{image.caption ?? image.alt}</span>
      <span className="message-image-expand" aria-hidden="true">
        <Maximize2 size={13} />
      </span>
      {hiddenCount > 0 && (
        <span className="message-image-more" aria-hidden="true">
          +{hiddenCount}
        </span>
      )}
    </button>
  )
}

/** `localImages` are the app's own copies: they have no web source to name or open. */
export function MessageImageGallery({
  images,
  localImages = false
}: {
  images: GalleryImage[]
  localImages?: boolean
}): React.JSX.Element {
  const galleryId = useId()
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const lightboxRef = useRef<HTMLDivElement | null>(null)
  const visibleImages = images.slice(0, 4)
  const lightboxOpen = activeIndex !== null

  const close = useCallback((): void => setActiveIndex(null), [])
  const move = useCallback(
    (direction: -1 | 1): void => {
      setActiveIndex((current) => {
        if (current === null) return null
        return (current + direction + images.length) % images.length
      })
    },
    [images.length]
  )

  useEffect(() => {
    if (!lightboxOpen) return undefined
    closeRef.current?.focus({ preventScroll: true })
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
      if (event.key === 'ArrowLeft') move(-1)
      if (event.key === 'ArrowRight') move(1)
      if (event.key === 'Tab') {
        const focusable = Array.from(
          lightboxRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ||
            []
        )
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      triggerRef.current?.focus({ preventScroll: true })
    }
  }, [close, lightboxOpen, move])

  const activeImage = activeIndex === null ? null : images[activeIndex]

  return (
    <>
      <div
        className={`message-image-gallery message-image-gallery-${Math.min(images.length, 4)}`}
        data-count={images.length}
        aria-label={`${images.length} shared ${images.length === 1 ? 'image' : 'images'}`}
      >
        {visibleImages.map((image, index) => (
          <GalleryTile
            key={`${galleryId}-${index}-${image.src}`}
            image={image}
            index={index}
            total={images.length}
            hiddenCount={index === 3 ? images.length - visibleImages.length : 0}
            onOpen={(nextIndex, trigger) => {
              triggerRef.current = trigger
              setActiveIndex(nextIndex)
            }}
          />
        ))}
      </div>
      {activeImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={lightboxRef}
            className="message-image-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={`Image preview: ${activeImage.alt}`}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) close()
            }}
          >
            <div className="message-image-lightbox-toolbar">
              <div className="message-image-lightbox-copy">
                <strong>{activeImage.alt}</strong>
                <span>
                  {(activeIndex || 0) + 1} of {images.length}
                  {!localImages && ` · ${sourceLabel(activeImage.src)}`}
                </span>
              </div>
              {!localImages && (
                <a
                  href={activeImage.sourceHref || activeImage.src}
                  target="_blank"
                  rel="noreferrer"
                  className="message-image-lightbox-source"
                >
                  <span>Open original</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
              <button
                ref={closeRef}
                type="button"
                className="message-image-lightbox-close"
                onClick={close}
                aria-label="Close image preview"
              >
                <X size={17} />
              </button>
            </div>
            <div className="message-image-lightbox-stage">
              {images.length > 1 && (
                <button
                  type="button"
                  className="message-image-lightbox-nav previous"
                  onClick={() => move(-1)}
                  aria-label="Previous image"
                >
                  <ChevronLeft size={21} />
                </button>
              )}
              <SurfaceImage
                src={activeImage.src}
                alt={activeImage.alt}
                draggable={false}
                fallback={
                  <span className="message-image-error">
                    <ImageOff size={17} aria-hidden="true" />
                    <span>Image unavailable</span>
                  </span>
                }
              />
              {images.length > 1 && (
                <button
                  type="button"
                  className="message-image-lightbox-nav next"
                  onClick={() => move(1)}
                  aria-label="Next image"
                >
                  <ChevronRight size={21} />
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

function MarkdownImage({
  node: _node,
  alt,
  className,
  ...props
}: ComponentPropsWithoutRef<'img'> & { node?: unknown }): React.JSX.Element {
  const hints = parseImageHints(alt)
  const hintClasses = [
    hints.position ? `doc-img--${hints.position}` : '',
    hints.size ? `doc-img--${hints.size}` : ''
  ]
    .filter(Boolean)
    .join(' ')
  const isTwemoji = Boolean(props['data-twemoji'])
  return (
    <SurfaceImage
      {...props}
      alt={hints.alt}
      className={[className, isTwemoji ? '' : 'doc-img', hintClasses].filter(Boolean).join(' ')}
      {...(isTwemoji
        ? {}
        : { loading: 'lazy' as const, decoding: 'async' as const, referrerPolicy: 'no-referrer' })}
      // Where the image cannot load, an emoji is its own character and a picture its name.
      fallback={
        props['data-twemoji'] !== undefined ? (
          hints.alt
        ) : (
          <span className="markdown-image-unavailable">
            <ImageOff size={13} aria-hidden="true" />
            {hints.alt || 'Image'}
          </span>
        )
      }
    />
  )
}

const resolvedReferenceCache = new Map<string, Promise<string[]>>()
const MISSED_REFERENCE_TTL_MS = 2000

/** Which project files a mention refers to; cached per workspace + reference. */
function resolveFileReference(fileReference: string, workspaceRoot: string): Promise<string[]> {
  const key = `${workspaceRoot}\u0000${fileReference}`
  let pending = resolvedReferenceCache.get(key)
  if (!pending) {
    const lookup: Promise<string[]> = window.api.workspace
      .resolveFileReference(fileReference, workspaceRoot)
      .then((result) => (result.ok ? result.matches : []))
      .catch(() => [])
      .then((matches) => {
        // A miss is only remembered briefly: the agent may create the file a moment later.
        if (!matches.length) {
          window.setTimeout(() => {
            if (resolvedReferenceCache.get(key) === lookup) resolvedReferenceCache.delete(key)
          }, MISSED_REFERENCE_TTL_MS)
        }
        return matches
      })
    pending = lookup
    resolvedReferenceCache.set(key, pending)
  }
  return pending
}

/**
 * A file mention only becomes a chip once it is known to exist in the project,
 * so a path the model merely imagined stays plain text instead of a dead link.
 * Opening shows the file in the side panel; the external app is one right-click away.
 */
function useWorkspaceFileOpen(
  fileReference?: string | null,
  workspaceRoot?: string | null
): { resolved: string[] | null; error: string; open: () => Promise<void> } {
  const [resolved, setResolved] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const resetTimer = useRef<number | null>(null)
  const line = fileReference?.match(/:(\d+)$/)?.[1]
  const bareReference = fileReference?.replace(/:(\d+)$/, '') ?? null

  useEffect(() => {
    if (!bareReference || !workspaceRoot) return
    let cancelled = false
    void resolveFileReference(bareReference, workspaceRoot).then((matches) => {
      if (!cancelled) setResolved(matches)
    })
    return () => {
      cancelled = true
    }
  }, [bareReference, workspaceRoot])

  useEffect(
    () => () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current)
    },
    []
  )

  const open = useCallback(async (): Promise<void> => {
    if (!bareReference || !workspaceRoot) return
    const matches = resolved ?? (await resolveFileReference(bareReference, workspaceRoot))
    if (matches.length === 1) {
      const shown = requestWorkspaceFileView({
        workspaceRoot,
        filePath: matches[0],
        ...(line ? { line: Number(line) } : {})
      })
      if (shown) return
    }
    // Several candidates, or no viewer mounted: the main process offers a
    // chooser menu / opens externally, exactly as before.
    const result = await window.api.workspace.openFileReference(bareReference, workspaceRoot)
    if (result.ok) {
      setError('')
      return
    }
    setError(result.error || 'File not found in this project')
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => setError(''), 3_000)
  }, [bareReference, line, resolved, workspaceRoot])

  return { resolved, error, open }
}

/**
 * A chip's or link's icon kept on one line with the first word of its label, so a line never
 * ends on an orphaned icon. A path's first word runs to its first slash.
 */
function IconWithLabel({
  icon,
  children,
  labelClassName
}: {
  icon: React.ReactNode
  children: React.ReactNode
  labelClassName?: string
}): React.JSX.Element {
  const parts = Children.toArray(children)
  const first = parts[0]
  if (typeof first === 'string') {
    const match = /^(\S*?\/|\S+)([\s\S]*)$/.exec(first)
    const lead = match?.[1] ?? first
    const rest = match?.[2] ?? ''
    return (
      <>
        <span className="markdown-icon-lead">
          {icon}
          {lead}
        </span>
        {(rest || parts.length > 1) && (
          <span className={labelClassName}>
            {rest}
            {parts.slice(1)}
          </span>
        )}
      </>
    )
  }
  return (
    <>
      {icon}
      <span className={labelClassName}>{children}</span>
    </>
  )
}

function FileChipIcon({ path }: { path: string }): React.JSX.Element {
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(extension))
    return <ImageIcon size={12} aria-hidden="true" />
  if (['md', 'markdown', 'mdx', 'txt', 'rst', 'pdf', 'doc', 'docx'].includes(extension))
    return <FileText size={12} aria-hidden="true" />
  return <FileCode size={12} aria-hidden="true" />
}

function InlineWorkspaceFile({
  fileReference,
  workspaceRoot,
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<'code'> & {
  fileReference: string
  workspaceRoot: string
}): React.JSX.Element {
  const fileOpen = useWorkspaceFileOpen(fileReference, workspaceRoot)
  if (!fileOpen.resolved?.length) {
    return (
      <code {...props} className={className}>
        {children}
      </code>
    )
  }
  return (
    <code
      {...props}
      className={[className, 'markdown-inline-file', fileOpen.error ? 'is-open-error' : '']
        .filter(Boolean)
        .join(' ')}
      role="link"
      tabIndex={0}
      title={fileOpen.error || `Open ${fileOpen.resolved[0]}`}
      aria-label={fileOpen.error || `Open ${fileReference}`}
      onClick={() => void fileOpen.open()}
      onContextMenu={(event) => {
        event.preventDefault()
        void window.api.workspace.showPathMenu(
          fileOpen.resolved?.[0] ?? fileReference,
          workspaceRoot
        )
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          void fileOpen.open()
        }
      }}
    >
      <IconWithLabel icon={<FileChipIcon path={fileOpen.resolved[0]} />}>{children}</IconWithLabel>
    </code>
  )
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

function MarkdownLink({
  node: _node,
  href,
  children,
  className,
  workspaceRoot,
  ...props
}: ComponentPropsWithoutRef<'a'> & {
  node?: unknown
  workspaceRoot?: string | null
}): React.JSX.Element {
  const isFileLink = Boolean(href?.startsWith('#sidekick-file='))
  // A link the model wrote itself can carry a malformed escape; that stays plain text.
  const localPath = isFileLink
    ? safeDecodeURIComponent(href!.slice('#sidekick-file='.length))
    : null
  const fileOpen = useWorkspaceFileOpen(localPath, workspaceRoot)
  if (isFileLink && localPath === null) return <>{children}</>
  if (localPath && workspaceRoot) {
    // Unresolved mentions stay as the plain text the model wrote.
    if (!fileOpen.resolved?.length) return <>{children}</>
    return (
      <a
        {...props}
        href={href}
        className={[className, 'markdown-file-reference', fileOpen.error ? 'is-open-error' : '']
          .filter(Boolean)
          .join(' ')}
        onClick={(event) => {
          event.preventDefault()
          void fileOpen.open()
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          void window.api.workspace.showPathMenu(fileOpen.resolved?.[0] ?? localPath, workspaceRoot)
        }}
        title={fileOpen.error || `Open ${fileOpen.resolved[0]}`}
      >
        <IconWithLabel icon={<FileChipIcon path={fileOpen.resolved[0]} />}>
          {children}
        </IconWithLabel>
      </a>
    )
  }
  const mapLink = Boolean(href && parseMapLink(href, ''))
  const external = isExternalHref(href)
  return (
    <a
      {...props}
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
      className={[className, 'markdown-link', mapLink ? 'markdown-map-link' : '']
        .filter(Boolean)
        .join(' ')}
    >
      {mapLink ? (
        <>
          <MapPin size={13} aria-hidden="true" />
          <span>{children}</span>
        </>
      ) : external && href ? (
        <IconWithLabel icon={<SiteIcon url={href} size={14} />}>{children}</IconWithLabel>
      ) : (
        <span>{children}</span>
      )}
    </a>
  )
}

function MarkdownParagraph({
  node,
  children,
  richMedia,
  ...props
}: ComponentPropsWithoutRef<'p'> & {
  node?: MarkdownNode
  richMedia: boolean
}): React.JSX.Element {
  const location = richMedia ? mapLocationFromParagraph(node) : null
  if (location) return <MessageMapCard location={location} />
  const images = richMedia ? galleryImagesFromParagraph(node) : null
  if (images) return <MessageImageGallery images={images} />
  return <p {...props}>{children}</p>
}

function RichMarkdownParagraph(
  props: ComponentPropsWithoutRef<'p'> & { node?: unknown }
): React.JSX.Element {
  const { node, children, ...paragraphProps } = props
  return (
    <MarkdownParagraph node={node as MarkdownNode} richMedia {...paragraphProps}>
      {children}
    </MarkdownParagraph>
  )
}

function PlainMarkdownParagraph(
  props: ComponentPropsWithoutRef<'p'> & { node?: unknown }
): React.JSX.Element {
  const { node, children, ...paragraphProps } = props
  return (
    <MarkdownParagraph node={node as MarkdownNode} richMedia={false} {...paragraphProps}>
      {children}
    </MarkdownParagraph>
  )
}

function withoutStreamingImages(content: string): string {
  return content.replace(/!\[[^\]]*\]\((?:https?:\/\/|data:image\/)[^)\n]+\)/giu, '')
}

// rehype-highlight builds a highlighter and registers every common language
// each time a markdown processor is created, and react-markdown creates one per
// render. Built once here, the same stateless transform serves every render;
// per render it was the largest source of work and garbage in long chats.
const highlightTransform = rehypeHighlight()
function rehypeSharedHighlight(): typeof highlightTransform {
  return highlightTransform
}

interface MarkdownFragmentProps extends MessageMarkdownProps {
  allowRichMedia: boolean
}

const MarkdownFragment = memo(function MarkdownFragment({
  content,
  allowRichMedia,
  workspaceRoot,
  isStreaming,
  onArtifactResult
}: MarkdownFragmentProps): React.JSX.Element {
  const renderCode = ({
    node: _node,
    inline: _inline,
    children,
    className,
    ...props
  }: ComponentPropsWithoutRef<'code'> & { node?: unknown; inline?: boolean }): ReactNode => {
    const raw = nodeText(children)
    if (onArtifactResult) {
      const parsedResult = parseMessageWithArtifacts(raw)
      const artifactSegments = parsedResult.segments.filter(
        (segment) => segment.type === 'artifact' && segment.artifact
      )
      if (artifactSegments.length > 0) {
        return artifactSegments.map((segment, index) => (
          <Artifact
            key={`${segment.artifact!.title}-${index}`}
            // An artifact left unclosed when the reply ended runs as it is, and says if it fails.
            artifact={
              isStreaming ? segment.artifact! : { ...segment.artifact!, isStreaming: false }
            }
            onResult={(result) => onArtifactResult(segment.artifact!.title, result)}
          />
        ))
      }
    }
    const block = Boolean(className?.includes('language-') || raw.includes('\n'))
    if (block)
      return (
        <code {...props} className={className}>
          {children}
        </code>
      )
    const localPath = workspaceRoot && !block ? fileReferencePath(raw) : null
    const localWorkspaceRoot = workspaceRoot || undefined
    if (localPath && localWorkspaceRoot) {
      return (
        <InlineWorkspaceFile
          {...props}
          className={className}
          fileReference={localPath}
          workspaceRoot={localWorkspaceRoot}
        >
          {children}
        </InlineWorkspaceFile>
      )
    }
    return (
      <code {...props} className={className}>
        {children}
      </code>
    )
  }

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath, remarkFileReferences]}
      rehypePlugins={[rehypeTrailingPunctuation, rehypeSharedHighlight, rehypeKatex, rehypeTwemoji]}
      components={{
        code: renderCode,
        pre: ({ children }) => {
          const raw = nodeText(children).replace(/\n$/, '')
          if (!raw) return <>{children}</>
          const className = isValidElement<{ className?: string }>(children)
            ? children.props.className
            : undefined
          return <MarkdownCodeBlock className={className}>{raw}</MarkdownCodeBlock>
        },
        img: MarkdownImage,
        a: (props) => <MarkdownLink {...props} workspaceRoot={workspaceRoot} />,
        // A table sits in a rounded card that scrolls sideways when it is wider than the chat; its
        // columns size to their content and resize from their header's edge.
        table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
        th: ({ node: _node, ...props }) => <MarkdownTableHeader {...props} />,
        // A checklist's boxes as the app draws its own, not the browser's disabled checkboxes.
        input: ({ type, checked }) =>
          type === 'checkbox' ? (
            <span
              className={`markdown-task-box${checked ? ' is-done' : ''}`}
              role="img"
              aria-label={checked ? 'Done' : 'Not done'}
            >
              {checked && <Check size={11} strokeWidth={3} aria-hidden="true" />}
            </span>
          ) : null,
        p: allowRichMedia ? RichMarkdownParagraph : PlainMarkdownParagraph
      }}
    >
      {escapeCurrencyDollars(content)}
    </ReactMarkdown>
  )
})

export function MessageMarkdown({
  content,
  richMedia = true,
  isStreaming = false,
  workspaceRoot,
  onArtifactResult
}: MessageMarkdownProps): React.JSX.Element {
  const blocks = useMemo(
    () => (isStreaming ? splitMarkdownRenderBlocks(withoutStreamingImages(content)) : []),
    [content, isStreaming]
  )
  if (!isStreaming) {
    return (
      <MarkdownFragment
        content={content}
        richMedia={richMedia}
        isStreaming={false}
        allowRichMedia={richMedia}
        workspaceRoot={workspaceRoot}
        onArtifactResult={onArtifactResult}
      />
    )
  }

  const stableCount = Math.max(0, blocks.length - 2)
  const stable = blocks.slice(0, stableCount)
  const tail = blocks.slice(stableCount).join('')
  return (
    <>
      {stable.map((block, index) => (
        <MarkdownFragment
          key={`${index}:${block.length}:${block.slice(0, 48)}`}
          content={block}
          richMedia={richMedia}
          isStreaming
          allowRichMedia={richMedia}
          workspaceRoot={workspaceRoot}
          onArtifactResult={onArtifactResult}
        />
      ))}
      {tail && (
        <MarkdownFragment
          content={tail}
          richMedia={richMedia}
          isStreaming
          allowRichMedia={false}
          workspaceRoot={workspaceRoot}
          onArtifactResult={onArtifactResult}
        />
      )}
    </>
  )
}
