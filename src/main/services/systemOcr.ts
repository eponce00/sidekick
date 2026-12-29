import { execFile } from 'child_process'
import { windowsOcr } from './windowsHelpers'

export type SystemOcrResult =
  { ok: true; texts: string[] } | { ok: false; reason: 'unavailable' | 'failed' | 'cancelled' }

// Apple's Vision framework, reached from JavaScript for Automation; both ship with macOS.
const MAC_SCRIPT = `
ObjC.import('Foundation')
ObjC.import('Vision')
function run(argv) {
  const texts = []
  for (const path of argv) {
    const request = $.VNRecognizeTextRequest.alloc.init
    request.setRecognitionLevel(0)
    request.setUsesLanguageCorrection(true)
    const handler = $.VNImageRequestHandler.alloc.initWithURLOptions(
      $.NSURL.fileURLWithPath(path),
      $.NSDictionary.dictionary
    )
    if (!handler.performRequestsError($.NSArray.arrayWithObject(request), null)) {
      throw new Error('Text recognition failed')
    }
    const results = request.results
    const lines = []
    for (let index = 0; index < results.count; index++) {
      lines.push(results.objectAtIndex(index).topCandidates(1).objectAtIndex(0).string.js)
    }
    texts.push(lines.join('\\n'))
  }
  return JSON.stringify({ texts })
}
`

function run(
  file: string,
  args: string[],
  options: { timeoutMs: number; signal?: AbortSignal }
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: options.timeoutMs,
        signal: options.signal,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        encoding: 'utf8'
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
  })
}

function parsed(stdout: string, count: number): SystemOcrResult {
  const value = JSON.parse(stdout.trim()) as { texts?: unknown; unavailable?: boolean }
  if (value.unavailable) return { ok: false, reason: 'unavailable' }
  const texts = Array.isArray(value.texts) ? value.texts.map((text) => String(text ?? '')) : []
  return texts.length === count ? { ok: true, texts } : { ok: false, reason: 'failed' }
}

/**
 * Recognize the text in images with the operating system's own OCR: nothing to download, and the
 * images never leave the computer. Linux has none built in, so Tesseract is used when installed.
 */
export async function recognizeTextInImages(
  imagePaths: readonly string[],
  signal?: AbortSignal
): Promise<SystemOcrResult> {
  if (!imagePaths.length) return { ok: true, texts: [] }
  const timeoutMs = 30_000 + imagePaths.length * 10_000
  try {
    if (process.platform === 'win32') {
      const stdout = await windowsOcr(imagePaths, timeoutMs, signal)
      return parsed(stdout, imagePaths.length)
    }
    if (process.platform === 'darwin') {
      const stdout = await run(
        '/usr/bin/osascript',
        ['-l', 'JavaScript', '-e', MAC_SCRIPT, ...imagePaths],
        { timeoutMs, signal }
      )
      return parsed(stdout, imagePaths.length)
    }
    const texts: string[] = []
    for (const path of imagePaths) {
      texts.push((await run('tesseract', [path, 'stdout'], { timeoutMs, signal })).trim())
    }
    return { ok: true, texts }
  } catch (error) {
    if (signal?.aborted) return { ok: false, reason: 'cancelled' }
    return {
      ok: false,
      reason: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'unavailable' : 'failed'
    }
  }
}
