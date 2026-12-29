import { recordApplication } from './subprocessDiagnostics'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { createInterface } from 'readline'
import { windowsHelperEnvironment, windowsHelperPath, windowsDiscovery } from './windowsHelpers'
import { parseComputerApps, type ComputerApp } from './computerUseApps'
import type { ComputerExpandState, ComputerWindowBounds } from './computerUseDriver'

const HELPER_IDLE_MS = 3 * 60_000
const REQUEST_TIMEOUT_MS = 10_000

const VIRTUAL_KEYS: Readonly<Record<string, number>> = {
  backspace: 0x08,
  tab: 0x09,
  return: 0x0d,
  enter: 0x0d,
  escape: 0x1b,
  esc: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  insert: 0x2d,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  delete: 0x2e
}

/** The Windows key code for a key's name, or null for one this path can't send. */
export function computerVirtualKey(name: string): number | null {
  const key = name.trim().toLowerCase()
  if (/^[a-z0-9]$/.test(key)) return key.toUpperCase().charCodeAt(0)
  const fn = /^f([1-9]|1[0-2])$/.exec(key)
  if (fn) return 0x6f + Number(fn[1])
  return VIRTUAL_KEYS[key] ?? null
}

const HOLDABLE_MODIFIERS: Readonly<Record<string, number>> = {
  shift: 0x10,
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12
}

/** The key code for a key that can be held down, which also covers shift, ctrl and alt. */
export function computerHoldableKey(name: string): number | null {
  return HOLDABLE_MODIFIERS[name.trim().toLowerCase()] ?? computerVirtualKey(name)
}

export interface ComputerClipboardInfo {
  /** Changes whenever anything is put on the clipboard. */
  sequence: number
  /** The process that put it there, or 0 when Windows won't say. */
  owner: number
  hasText: boolean
  /** Marked by what copied it, as password managers do, to stay out of anything watching. */
  markedPrivate: boolean
}

/** A picture of one display, in which what must stay hidden is already blanked. */
export interface ComputerScreen {
  display: number
  displays: number
  /** Where the display is, in physical pixels. */
  bounds: ComputerWindowBounds
  width: number
  height: number
  data: string
  /** Each app's window on it, front first, in physical pixels. */
  windows: Array<{ path: string; bounds: ComputerWindowBounds; hidden: boolean }>
}

/** The helper's answer about the screen, or null for no picture. */
export function parseComputerScreen(answer: string): ComputerScreen | null {
  const found =
    /^(\d+),(\d+),(-?\d+),(-?\d+),(\d+),(\d+),(\d+),(\d+);([A-Za-z0-9+/=]*);([A-Za-z0-9+/=]+)$/.exec(
      answer
    )
  if (!found) return null
  const [display, displays, x, y, width, height, pictureWidth, pictureHeight] = found
    .slice(1, 9)
    .map(Number)
  const windows = Buffer.from(found[9], 'base64')
    .toString('utf8')
    .split('?')
    .flatMap((row) => {
      const parts = row.split('|')
      if (parts.length !== 6) return []
      const [left, top, right, bottom] = parts.slice(1, 5).map(Number)
      return [
        {
          path: parts[0],
          bounds: { x: left, y: top, width: right - left, height: bottom - top },
          hidden: parts[5] === '1'
        }
      ]
    })
  return {
    display,
    displays,
    bounds: { x, y, width, height },
    width: pictureWidth,
    height: pictureHeight,
    data: found[10],
    windows
  }
}

/** A menu or dropdown open over a window, in physical pixels. */
export interface ComputerPopup {
  x: number
  y: number
  width: number
  height: number
  data: string
}

export interface ComputerAppWindow {
  id: number
  /** The process that owns the window, when that isn't the app, as a Store app's host does. */
  owner?: number
  title: string
  /** In physical pixels, as Windows reports them; null when it reports nothing to outline. */
  bounds: ComputerWindowBounds | null
}

/** The helper's answer, largest window first: an app's first one can be a small helper of its own. */
export function parseComputerWindows(answer: string, app: number): ComputerAppWindow[] {
  const area = (window: ComputerAppWindow): number =>
    (window.bounds?.width ?? 0) * (window.bounds?.height ?? 0)
  return answer
    .split('\u0001')
    .flatMap((row) => {
      const found = /^(\d+),(\d+),(-?\d+),(-?\d+),(\d+),(\d+),(.+)$/s.exec(row)
      if (!found) return []
      const [x, y, width, height] = found.slice(3, 7).map(Number)
      const owner = Number(found[2])
      return [
        {
          id: Number(found[1]),
          ...(owner !== app ? { owner } : {}),
          title: found[7],
          bounds: width > 0 && height > 0 ? { x, y, width, height } : null
        }
      ]
    })
    .sort((a, b) => area(b) - area(a))
}

/**
 * One long-lived automation helper keeps state across steps. It only ever acts on
 * window handles the service got from the driver for an app the user approved, and goes away when idle.
 */
export class ComputerUseWindows {
  private child: ChildProcessWithoutNullStreams | null = null
  private waiting: Array<(answer: string) => void> = []
  private idle: ReturnType<typeof setTimeout> | null = null
  /** It holds what the user had copied, which going away would lose. */
  private holdingClipboard = false

  private start(): ChildProcessWithoutNullStreams {
    const child = spawn(windowsHelperPath('Automation'), [], {
      env: windowsHelperEnvironment(),
      windowsHide: true,
      stdio: 'pipe'
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child === child) this.waiting.shift()?.(line.trim())
    })
    child.stderr.resume()
    const gone = (): void => {
      if (this.child === child) this.close()
    }
    child.on('error', gone)
    child.on('close', gone)
    child.stdin.on('error', () => undefined)
    return child
  }

  private ask(request: Record<string, unknown>): Promise<string> {
    this.child ??= this.start()
    this.waitToClose()
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // Answers come back in order, so one that never came means the helper is stuck.
        this.close()
        resolve('no')
      }, REQUEST_TIMEOUT_MS)
      this.waiting.push((answer) => {
        clearTimeout(timer)
        resolve(answer)
      })
      this.child!.stdin.write(`${JSON.stringify(request)}\n`)
    })
  }

  private waitToClose(): void {
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      if (this.holdingClipboard) this.waitToClose()
      else this.close()
    }, HELPER_IDLE_MS)
  }

  private async confirm(request: Record<string, unknown>): Promise<boolean> {
    return (await this.ask(request)) === 'yes'
  }

  text(window: number, text: string): Promise<boolean> {
    return this.confirm({ op: 'text', window, text })
  }

  key(window: number, vk: number): Promise<boolean> {
    return this.confirm({ op: 'key', window, vk })
  }

  wheel(
    window: number,
    direction: 'up' | 'down',
    ticks: number,
    point: { x: number; y: number }
  ): Promise<boolean> {
    return this.confirm({ op: 'wheel', window, down: direction === 'down', ticks, ...point })
  }

  /**
   * The apps with a window open. Window titles stay out: one can hold a document's name or an email's
   * subject, and the agent has not been given those apps. An elevated app reports no path, so it is
   * left out; Windows would refuse its input anyway.
   */
  async apps(): Promise<ComputerApp[]> {
    return parseComputerApps(await windowsDiscovery('running'))
  }

  async windowsOf(pid: number): Promise<ComputerAppWindow[]> {
    return parseComputerWindows(await this.ask({ op: 'windows', pid }), pid)
  }

  /** Dialogs a window owns, each with the process it belongs to as its `owner`. */
  async ownedBy(window: number): Promise<ComputerAppWindow[]> {
    return parseComputerWindows(await this.ask({ op: 'ownedBy', window }), 0)
  }

  /** Asks a window to close, as its close button would. Only for one SideKick itself opened. */
  closeWindow(window: number): Promise<boolean> {
    return this.confirm({ op: 'close', window })
  }

  async popups(window: number): Promise<ComputerPopup[]> {
    return (await this.ask({ op: 'popups', window })).split(';').flatMap((row) => {
      const found = /^(-?\d+),(-?\d+),(\d+),(\d+),([A-Za-z0-9+/=]+)$/.exec(row)
      if (!found) return []
      const [x, y, width, height] = found.slice(1, 5).map(Number)
      return [{ x, y, width, height, data: found[5] }]
    })
  }

  /** A process's executable, or '' if Windows won't say. */
  async pathOf(pid: number): Promise<string> {
    const answer = await this.ask({ op: 'path', pid })
    return answer === 'no' ? '' : answer
  }

  /** Brings an app's minimized window back behind everything else. Its id, or 0 if it has none. */
  async restoreBehind(pid: number): Promise<number> {
    return Number(await this.ask({ op: 'restoreBehind', pid })) || 0
  }

  minimizeAgain(window: number): Promise<boolean> {
    return this.confirm({ op: 'minimizeAgain', window })
  }

  /** Where the real pointer is, or null if Windows won't say. */
  async pointer(): Promise<{ x: number; y: number } | null> {
    const found = /^(-?\d+),(-?\d+)$/.exec(await this.ask({ op: 'pointer' }))
    return found ? { x: Number(found[1]), y: Number(found[2]) } : null
  }

  /** Moves the real pointer. Only for real input, once the user has stepped away. */
  pointerTo(point: { x: number; y: number }): Promise<boolean> {
    return this.confirm({ op: 'pointerTo', ...point })
  }

  /** Presses or lets go of a real mouse button where the pointer is. Only once the user has stepped away. */
  mouseButton(button: string, down: boolean): Promise<boolean> {
    return this.confirm({ op: 'mouseButton', button, down })
  }

  /** Presses or lets go of a real key. Only once the user has stepped away. */
  keyState(vk: number, down: boolean): Promise<boolean> {
    return this.confirm({ op: 'keyState', vk, down })
  }

  async clipboardInfo(): Promise<ComputerClipboardInfo | null> {
    const found = /^(\d+),(\d+),([01]),([01])$/.exec(await this.ask({ op: 'clipboardInfo' }))
    if (!found) return null
    return {
      sequence: Number(found[1]),
      owner: Number(found[2]),
      hasText: found[3] === '1',
      markedPrivate: found[4] === '1'
    }
  }

  /** The clipboard's text and its sequence number, or null if it holds none it may give. */
  async clipboardText(evenPrivate: boolean): Promise<{ sequence: number; text: string } | null> {
    const found = /^(\d+),([A-Za-z0-9+/=]*)$/.exec(
      await this.ask({ op: 'clipboardText', evenPrivate })
    )
    return found
      ? { sequence: Number(found[1]), text: Buffer.from(found[2], 'base64').toString('utf8') }
      : null
  }

  /** Puts text on the clipboard. The sequence number it then has, or 0 if Windows refused. */
  async clipboardWrite(text: string, notForHistory: boolean): Promise<number> {
    const base64 = Buffer.from(text, 'utf8').toString('base64')
    return Number(await this.ask({ op: 'clipboardWrite', text: base64, notForHistory })) || 0
  }

  /** Keeps what is on the clipboard inside the helper, to put back later. False if it is too much. */
  async clipboardSave(): Promise<boolean> {
    const saved = await this.confirm({ op: 'clipboardSave' })
    if (saved) this.holdingClipboard = true
    return saved
  }

  /** Puts back what was kept, unless anything has been copied since the given sequence number. */
  clipboardRestore(sequence: number): Promise<boolean> {
    this.holdingClipboard = false
    return this.confirm({ op: 'clipboardRestore', sequence })
  }

  clipboardForget(): Promise<boolean> {
    this.holdingClipboard = false
    return this.confirm({ op: 'clipboardForget' })
  }

  /** A picture of one display with the named executables blanked out, or null if there is none. */
  async screen(
    display: number,
    maxWidth: number,
    hidden: readonly string[]
  ): Promise<ComputerScreen | null> {
    return parseComputerScreen(
      await this.ask({ op: 'screen', display, maxWidth, hidden: hidden.join(',') })
    )
  }

  restore(window: number): Promise<boolean> {
    return this.confirm({ op: 'restore', window })
  }

  visible(window: number): Promise<boolean> {
    return this.confirm({ op: 'visible', window })
  }

  /**
   * The control at a screen point, as "Button Delete", or '' when it can't be told. Windows can only
   * say what is on top there, so an app that is covered gets no answer.
   */
  async controlAt(pid: number, point: { x: number; y: number }): Promise<string> {
    const answer = await this.ask({ op: 'at', pid, ...point })
    return answer === 'no' || answer === '-' ? '' : answer
  }

  /**
   * Starts an app through the Windows shell, with no arguments: an executable, or a Store app's
   * `shell:AppsFolder` entry. Started directly, it would inherit SideKick's open handles: an Excel
   * started that way kept SideKick's debugging port open after SideKick had closed, so the next start
   * couldn't have it.
   */
  async launch(path: string, args: readonly string[] = []): Promise<boolean> {
    const result = await this.ask({ op: 'start', path, args: args.join(' ') })
    if (result === 'yes') return true
    const pid = Number(result)
    if (!Number.isSafeInteger(pid) || pid <= 0) return false
    if (this.child?.pid) recordApplication(pid, this.child.pid)
    return true
  }

  ignoresPostedClicks(window: number): Promise<boolean> {
    return this.confirm({ op: 'ignoresClicks', window })
  }

  isWebBased(window: number): Promise<boolean> {
    return this.confirm({ op: 'webBased', window })
  }

  /** Presses a row's control through UI Automation. False if it isn't there to press. */
  pressControl(
    window: number,
    control: { label: string; frame: ComputerWindowBounds; actions: readonly string[] }
  ): Promise<boolean> {
    return this.confirm({
      op: 'press',
      window,
      label: control.label,
      ...control.frame,
      actions: control.actions.join(',')
    })
  }

  /** The state of a window's controls that can open and close, if it answers in time. */
  async expandStates(window: number): Promise<ComputerExpandState[]> {
    return (await this.ask({ op: 'expandStates', window })).split('\u0001').flatMap((row) => {
      const found = /^(-?\d+),(-?\d+),(\d+),(\d+),([ec]),(.*)$/s.exec(row)
      if (!found) return []
      const [x, y, width, height] = found.slice(1, 5).map(Number)
      return [{ x, y, width, height, expanded: found[5] === 'e', label: found[6] }]
    })
  }

  /** Whether another app's window would take a real click at a screen point. */
  otherAppAt(window: number, point: { x: number; y: number }): Promise<boolean> {
    return this.confirm({ op: 'otherAppAt', window, ...point })
  }

  /** The window in front, or 0 when that can't be told. */
  async front(): Promise<number> {
    return Number(await this.ask({ op: 'front' })) || 0
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    const child = this.child
    this.child = null
    this.holdingClipboard = false
    for (const answer of this.waiting.splice(0)) answer('no')
    child?.stdin.end()
  }
}
