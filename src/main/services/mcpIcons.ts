/**
 * Icons MCP servers advertise (spec 2025-11-25) are untrusted. Only a `data:` image or an HTTPS
 * image on the connector's own site is accepted, fetched without credentials or redirects, capped
 * in size, and typed by its bytes rather than its label. The renderer only ever gets a data URL.
 */
import type { McpIcon } from '../../shared/types'

const MAX_ICON_BYTES = 48 * 1024
const MAX_CANDIDATES = 16
const FETCH_TIMEOUT_MS = 5_000
/** Icons show at up to 24 CSS pixels; 64 covers high-density screens. */
const TARGET_PX = 64

interface Candidate {
  src: string
  mimeType?: string
  sizes?: string[]
  theme?: 'light' | 'dark'
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>

export function sniffIconType(bytes: Uint8Array): string | undefined {
  const at = (index: number, ...values: number[]): boolean =>
    values.every((value, offset) => bytes[index + offset] === value)
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  // An SVG shows only as an image, where scripts and outside resources never run.
  return startsWithSvg(new TextDecoder().decode(bytes.subarray(0, 1024)))
    ? 'image/svg+xml'
    : undefined
}

/** Skips an XML declaration, comments and a doctype, without a regular expression to backtrack. */
function startsWithSvg(text: string): boolean {
  let rest = text.replace(/^\uFEFF/, '').trimStart()
  for (;;) {
    const close = rest.startsWith('<?')
      ? ['?>', rest.indexOf('?>')]
      : rest.startsWith('<!--')
        ? ['-->', rest.indexOf('-->', 4)]
        : rest.startsWith('<!')
          ? ['>', rest.indexOf('>')]
          : undefined
    if (!close) break
    const [token, at] = close as [string, number]
    if (at < 0) return false
    rest = rest.slice(at + token.length).trimStart()
  }
  return /^<svg[\s>]/i.test(rest)
}

function normalizedType(value: string | undefined): string | undefined {
  const type = value?.split(';')[0].trim().toLowerCase()
  return type === 'image/jpg' ? 'image/jpeg' : type || undefined
}

/** The registrable part of a host name, approximated without a public suffix list. */
function siteOf(host: string): string {
  const labels = host.toLowerCase().split('.')
  if (labels.length <= 2 || /^\d+$/.test(labels.at(-1) ?? '')) return labels.join('.')
  // Two-letter country domains often register one level lower, as in example.co.uk.
  const keep = labels.at(-1)!.length === 2 && labels.at(-2)!.length <= 3 ? 3 : 2
  return labels.slice(-keep).join('.')
}

/** Where an icon may come from: inline data, or HTTPS on the remote connector's own site. */
export function allowedIconSource(src: string, serverUrl?: string): URL | 'data' | undefined {
  if (/^data:/i.test(src)) return 'data'
  if (!serverUrl || !URL.canParse(src) || !URL.canParse(serverUrl)) return undefined
  const icon = new URL(src)
  const server = new URL(serverUrl)
  if (icon.protocol !== 'https:' || icon.username || icon.password) return undefined
  return siteOf(icon.hostname) === siteOf(server.hostname) ? icon : undefined
}

async function readCapped(response: Response): Promise<Uint8Array | undefined> {
  const declared = Number(response.headers.get('content-length'))
  if (declared > MAX_ICON_BYTES || !response.body) {
    void response.body?.cancel().catch(() => undefined)
    return undefined
  }
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_ICON_BYTES) {
      void reader.cancel().catch(() => undefined)
      return undefined
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

function decodeData(src: string): { bytes: Uint8Array; type?: string } | undefined {
  const match = /^data:([^,]*?)(;base64)?,(.*)$/is.exec(src)
  if (!match || src.length > MAX_ICON_BYTES * 2) return undefined
  const bytes = match[2]
    ? Buffer.from(match[3], 'base64')
    : Buffer.from(decodeURIComponent(match[3]), 'utf8')
  return { bytes, type: normalizedType(match[1]) }
}

async function load(
  candidate: Candidate,
  serverUrl: string | undefined,
  fetcher: Fetcher
): Promise<string | undefined> {
  const source = allowedIconSource(candidate.src, serverUrl)
  if (!source) return undefined
  let bytes: Uint8Array | undefined
  let labelled = normalizedType(candidate.mimeType)
  if (source === 'data') {
    const decoded = decodeData(candidate.src)
    bytes = decoded?.bytes
    labelled ??= decoded?.type
  } else {
    // No cookies, no Authorization, and no redirect that could change the origin.
    const response = await fetcher(source.href, {
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'image/png,image/jpeg,image/webp,image/svg+xml' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined)
      return undefined
    }
    bytes = await readCapped(response)
  }
  if (!bytes?.byteLength || bytes.byteLength > MAX_ICON_BYTES) return undefined
  const type = sniffIconType(bytes)
  if (!type || (labelled && labelled !== type)) return undefined
  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
}

function candidates(value: unknown): Candidate[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (item): item is Candidate =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Candidate).src === 'string' &&
        (item as Candidate).src.length <= MAX_ICON_BYTES * 2
    )
    .slice(0, MAX_CANDIDATES)
}

/** Smaller is better: a scalable icon, then the smallest at least TARGET_PX, then the largest. */
function sizeRank(candidate: Candidate): number {
  const sizes = Array.isArray(candidate.sizes) ? candidate.sizes : []
  if (!sizes.length || sizes.includes('any')) return 0
  const widths = sizes.map((size) => Number(/^(\d+)x\d+$/.exec(String(size))?.[1])).filter(Boolean)
  if (!widths.length) return 0
  const fitting = widths.filter((width) => width >= TARGET_PX)
  return fitting.length ? Math.min(...fitting) : 100_000 - Math.max(...widths)
}

async function first(
  list: Candidate[],
  serverUrl: string | undefined,
  fetcher: Fetcher
): Promise<string | undefined> {
  for (const candidate of [...list].sort((a, b) => sizeRank(a) - sizeRank(b)).slice(0, 3)) {
    const loaded = await load(candidate, serverUrl, fetcher).catch(() => undefined)
    if (loaded) return loaded
  }
  return undefined
}

/**
 * Picks and loads one icon for each theme. `theme: 'dark'` marks an icon made for a dark
 * background; one without a theme suits both.
 */
export async function resolveMcpIcon(
  icons: unknown,
  serverUrl?: string,
  fetcher: Fetcher = fetch
): Promise<McpIcon | undefined> {
  const list = candidates(icons)
  if (!list.length) return undefined
  const neutral = list.filter((item) => item.theme !== 'light' && item.theme !== 'dark')
  let shared: Promise<string | undefined> | undefined
  const forTheme = async (theme: 'light' | 'dark'): Promise<string | undefined> =>
    (await first(
      list.filter((item) => item.theme === theme),
      serverUrl,
      fetcher
    )) ?? (await (shared ??= first(neutral, serverUrl, fetcher)))
  const light = await forTheme('light')
  const dark = await forTheme('dark')
  if (!light && !dark) return undefined
  return { light: light ?? dark!, dark: dark ?? light! }
}
