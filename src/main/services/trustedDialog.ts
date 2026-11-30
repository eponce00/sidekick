import { createHash } from 'crypto'
import { BrowserWindow, dialog, type MessageBoxOptions, type MessageBoxReturnValue } from 'electron'
import { appState } from '../ipc/state'
import { showAttentionToast } from './attentionToast'
import { isBrowserParkingWindow } from './browserViewHost'
import { whileWaitingForUser } from './toolExecutionPipeline'
import { escapeHtml, trustedLook, trustedLookCss, type TrustedLook } from './trustedLook'

const DIALOG_WIDTH = 460
const RESPONSE_SCHEME = 'sidekick-dialog:'

/** What a dialog may add to a message box: facts to compare, and a quiet last word below them. */
export interface TrustedDialogOptions extends MessageBoxOptions {
  facts?: Array<{ label: string; value: string; code?: boolean }>
  footnote?: string
  /** A PNG data URL made by SideKick itself, shown in place of the warning sign. */
  iconDataUrl?: string
  /** Buttons to show as a list of who or what to pick, by their place in `buttons`. */
  choices?: TrustedDialogChoice[]
}

export interface TrustedDialogChoice {
  /** Its place in `buttons`. Without one it is shown but can't be picked. */
  index?: number
  label: string
  detail?: string
  /** A PNG data URL made by SideKick itself. */
  pictureDataUrl?: string
  /** For a circle with a letter, when there is no picture. */
  color?: string
}

/** The system dialog has only its text, so what SideKick's own lays out goes into it. */
function systemDialogOptions({
  facts,
  footnote,
  iconDataUrl: _iconDataUrl,
  choices: _choices,
  ...options
}: TrustedDialogOptions): MessageBoxOptions {
  const lines = facts?.map(({ label, value }) => `${label}: ${value}`).join('\n')
  const detail = [options.detail, lines, footnote].filter(Boolean).join('\n\n')
  return detail ? { ...options, detail } : options
}

/** The dialog's page: SideKick's look, and a script that reports the choice by navigating. */
export function trustedDialogPage(options: TrustedDialogOptions, look: TrustedLook): string {
  const buttons = options.buttons?.length ? options.buttons : ['OK']
  const cancelId = options.cancelId ?? 0
  const defaultId = options.defaultId ?? buttons.length - 1
  const warning = options.type === 'warning' || options.type === 'error'
  // The main action is the default unless the default is Cancel; then it is the last other button.
  const listed = new Set(options.choices?.map((choice) => choice.index))
  const others = buttons
    .map((_, index) => index)
    .filter((index) => index !== cancelId && !listed.has(index))
  const primaryId = defaultId !== cancelId ? defaultId : (others.at(-1) ?? -1)
  // Cancel sits on the left, as in SideKick's own dialogs.
  const order = buttons.length > 1 ? [cancelId, ...others] : [0]
  const buttonHtml = order
    .map((index) => {
      const label = buttons[index]
      return `<button type="button" data-index="${index}" class="${
        index === primaryId ? 'primary' : ''
      }"${index === defaultId ? ' autofocus' : ''}>${escapeHtml(label)}</button>`
    })
    .join('')
  const choices = options.choices?.length
    ? `<div class="choices">${options.choices
        .map((choice) => {
          const picture = choice.pictureDataUrl?.startsWith('data:image/png;base64,')
            ? `<img class="avatar" alt="" src="${escapeHtml(choice.pictureDataUrl)}">`
            : `<span class="avatar" style="background:${
                /^#[0-9a-f]{6}$/i.test(choice.color ?? '') ? choice.color : 'var(--accent)'
              }">${escapeHtml([...choice.label.trim()][0]?.toUpperCase() ?? '?')}</span>`
          return `<button type="button" class="choice"${
            choice.index === undefined ? ' disabled' : ` data-index="${choice.index}"`
          }>${picture}<span class="who"><span class="name">${escapeHtml(choice.label)}</span>${
            choice.detail ? `<span class="sub">${escapeHtml(choice.detail)}</span>` : ''
          }</span>${
            choice.index === undefined
              ? ''
              : '<svg class="go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>'
          }</button>`
        })
        .join('')}</div>`
    : ''
  const checkbox = options.checkboxLabel
    ? `<label class="check"><input type="checkbox" id="check"${
        options.checkboxChecked ? ' checked' : ''
      }> ${escapeHtml(options.checkboxLabel)}</label>`
    : ''
  const facts = options.facts?.length
    ? `<dl class="facts">${options.facts
        .map(
          ({ label, value, code }) =>
            `<div${code ? ' class="code"' : ''}><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
        )
        .join('')}</dl>`
    : ''
  const script = `
const respond = (index) => {
  const box = document.getElementById('check')
  location.href = '${RESPONSE_SCHEME}respond/' + index + '/' + (box && box.checked ? 1 : 0)
}
for (const button of document.querySelectorAll('button')) {
  button.addEventListener('click', () => respond(button.dataset.index))
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') respond(${cancelId})
})
const report = () => {
  location.href = '${RESPONSE_SCHEME}size/' + Math.ceil(document.querySelector('.card').getBoundingClientRect().height)
}
// Once the page has loaded: reporting by navigation before then would cancel the load of its icon.
if (document.readyState === 'complete') requestAnimationFrame(report)
else addEventListener('load', () => requestAnimationFrame(report))
`
  const scriptHash = createHash('sha256').update(script).digest('base64')
  return `<!doctype html>
<html data-theme="${look.theme}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'">
<title>${escapeHtml(options.title || 'SideKick')}</title>
<style>
${trustedLookCss(look)}
.card {
  padding: 20px 20px 16px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: 0 12px 32px var(--shadow);
  animation: rise 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes rise { from { opacity: 0; transform: translateY(6px) scale(0.985); } }
.head { display: flex; gap: 12px; align-items: flex-start; }
.icon {
  display: grid; flex-shrink: 0; width: 32px; height: 32px; place-items: center;
  border-radius: 9px; background: var(--surface-2); color: ${warning ? 'var(--warning)' : 'var(--accent)'};
}
h1 { margin: 4px 0 0; font-size: 15px; font-weight: 600; }
.detail {
  max-height: 320px; margin: 10px 0 0 44px; overflow-y: auto;
  color: var(--text-2); font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere;
  -webkit-user-select: text; user-select: text;
}
.facts {
  display: grid; gap: 6px; margin: 12px 0 0 44px; padding: 10px 12px;
  border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); font-size: 12px;
}
.facts div { display: grid; grid-template-columns: 64px 1fr; gap: 8px; }
.facts div.code { grid-template-columns: 1fr; gap: 2px; }
.facts dt { color: var(--text-2); }
.facts dd {
  margin: 0; overflow-wrap: anywhere; white-space: pre-wrap;
  -webkit-user-select: text; user-select: text;
}
.facts .code dd { font: 11px/1.45 'SF Mono', Consolas, Monaco, monospace; }
.footnote { margin: 10px 0 0 44px; color: var(--text-2); font-size: 12px; }
.check { display: flex; gap: 8px; align-items: center; margin: 12px 0 0 44px; color: var(--text-2); font-size: 13px; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
button {
  height: 32px; padding: 0 14px; border: 1px solid var(--border); border-radius: 8px;
  color: var(--text); background: var(--surface-2); font: inherit; font-size: 13px; cursor: pointer;
}
button:hover { background: var(--surface-3); }
button.primary { border-color: transparent; color: var(--on-accent); background: var(--accent); font-weight: 600; }
button.primary:hover { filter: brightness(1.08); }
button:focus-visible { outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent); }
.choices { display: grid; gap: 6px; margin-top: 14px; }
button.choice {
  display: flex; gap: 12px; align-items: center; width: 100%; height: auto; padding: 8px 10px 8px 8px;
  border-radius: 10px; background: var(--surface); text-align: left;
}
button.choice:hover:not(:disabled) { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); background: var(--surface-2); }
button.choice:disabled { cursor: default; opacity: 0.55; }
button.choice:disabled:hover { background: var(--surface); }
.avatar {
  display: grid; flex-shrink: 0; width: 36px; height: 36px; place-items: center; border-radius: 50%;
  color: #ffffff; font-size: 15px; font-weight: 600; object-fit: cover;
}
.who { display: grid; flex: 1; gap: 1px; min-width: 0; }
.name { overflow: hidden; font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.sub { overflow: hidden; color: var(--text-2); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.go { flex-shrink: 0; color: var(--text-2); }
</style>
</head>
<body>
<div class="card" role="${warning ? 'alertdialog' : 'dialog'}" aria-labelledby="message">
  <div class="head">
    <div class="icon" aria-hidden="true">
      ${
        options.iconDataUrl?.startsWith('data:image/png;base64,')
          ? `<img width="26" height="26" alt="" src="${escapeHtml(options.iconDataUrl)}">`
          : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${
              warning
                ? '<path d="M12 3 2 21h20L12 3z"/><path d="M12 10v4"/><path d="M12 17.5v.5"/>'
                : '<circle cx="12" cy="12" r="9"/><path d="M12 8v.5"/><path d="M12 11v5"/>'
            }</svg>`
      }
    </div>
    <h1 id="message">${escapeHtml(options.message)}</h1>
  </div>
  ${options.detail ? `<div class="detail">${escapeHtml(options.detail)}</div>` : ''}
  ${facts}
  ${options.footnote ? `<div class="footnote">${escapeHtml(options.footnote)}</div>` : ''}
  ${checkbox}
  ${choices}
  <div class="actions">${buttonHtml}</div>
</div>
<script>${script}</script>
</body>
</html>`
}

export interface TrustedDialogRequest {
  /** Stops asking, answering Cancel, when whatever is waiting gives up, such as a stopped run. */
  signal?: AbortSignal
  /**
   * Brings the window up to ask, for a question the user has just set off themselves, such as
   * quitting from the tray. Otherwise a question waits, with a notification, until they bring
   * SideKick back.
   */
  reveal?: boolean
}

function onScreen(window: BrowserWindow): boolean {
  return window.isVisible() && !window.isMinimized()
}

/** Resolves true once the window is up where the user can answer, or false if it closes or the wait ends. */
function untilShown(owner: BrowserWindow, signal: AbortSignal | undefined): Promise<boolean> {
  if (onScreen(owner)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (shown: boolean): void => {
      owner.off('show', check)
      owner.off('restore', check)
      owner.off('closed', closed)
      signal?.removeEventListener('abort', aborted)
      resolve(shown)
    }
    const check = (): void => {
      if (onScreen(owner)) done(true)
    }
    const closed = (): void => done(false)
    const aborted = (): void => done(false)
    owner.on('show', check)
    owner.on('restore', check)
    owner.once('closed', closed)
    signal?.addEventListener('abort', aborted, { once: true })
  })
}

/**
 * The window a question belongs over. A browser page's window is parked off screen, so a dialog
 * centred on it would be open where nobody can see it; the app's own window stands in for it.
 */
function dialogOwner(parent: BrowserWindow | null): BrowserWindow | null {
  if (!parent || parent.isDestroyed()) return null
  if (!isBrowserParkingWindow(parent)) return parent
  const main = appState.mainWindowRef
  return main && !main.isDestroyed() ? main : null
}

/**
 * Makes sure a question is noticed when SideKick is not in front: the taskbar entry flashes and a
 * notice in SideKick's own look says what is being asked; clicking it brings the window up.
 * Returns a function that takes both back once the question is answered.
 */
function callAttention(
  owner: BrowserWindow,
  options: MessageBoxOptions,
  look: TrustedLook
): () => void {
  if (owner.isFocused() && onScreen(owner)) return () => undefined
  owner.flashFrame(true)
  const closeNotice = showAttentionToast({
    title: options.title || 'SideKick needs your answer',
    message: options.message,
    warning: options.type === 'warning' || options.type === 'error',
    look,
    onOpen: () => {
      if (owner.isDestroyed()) return
      if (owner.isMinimized()) owner.restore()
      owner.show()
      owner.focus()
    }
  })
  return () => {
    if (!owner.isDestroyed()) owner.flashFrame(false)
    closeNotice()
  }
}

/**
 * Asks the user something the main process must hear from them directly, in SideKick's style.
 * Like a system dialog, it is its own window that only the main process controls: the app's
 * window cannot read, click or cover it, so it can approve security-sensitive changes. When
 * SideKick is not in front it calls for attention. With its window minimized or in the tray, the
 * question waits until the user brings it back, or brings it up at once when they set it off
 * (`reveal`). Only with no window at all does it ask with the system dialog. A tool waiting on
 * the answer does not spend its time limit meanwhile.
 */
export function showTrustedDialog(
  parent: BrowserWindow | null,
  options: TrustedDialogOptions,
  request: TrustedDialogRequest = {}
): Promise<MessageBoxReturnValue> {
  return whileWaitingForUser(() => askTrusted(parent, options, request))
}

async function askTrusted(
  parent: BrowserWindow | null,
  options: TrustedDialogOptions,
  { signal, reveal }: TrustedDialogRequest
): Promise<MessageBoxReturnValue> {
  const buttons = options.buttons?.length ? options.buttons : ['OK']
  const cancelId = options.cancelId ?? 0
  const cancelled: MessageBoxReturnValue = { response: cancelId, checkboxChecked: false }
  if (signal?.aborted) return cancelled
  const owner = dialogOwner(parent)
  // With no SideKick window at all, only the system dialog can ask.
  if (!owner) {
    const system = systemDialogOptions(options)
    return dialog.showMessageBox(signal ? { ...system, signal } : system)
  }
  const look = await trustedLook(owner)
  const release = callAttention(owner, options, look)
  try {
    if (reveal && !onScreen(owner)) {
      if (owner.isMinimized()) owner.restore()
      owner.show()
      owner.focus()
    }
    if (!(await untilShown(owner, signal)) || owner.isDestroyed()) return cancelled
    return await presentTrusted(owner, options, buttons, cancelId, look, signal)
  } finally {
    release()
  }
}

async function presentTrusted(
  parent: BrowserWindow,
  options: TrustedDialogOptions,
  buttons: string[],
  cancelId: number,
  look: TrustedLook,
  signal: AbortSignal | undefined
): Promise<MessageBoxReturnValue> {
  const window = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    width: DIALOG_WIDTH,
    height: 220,
    title: options.title || 'SideKick',
    backgroundColor: '#00000000',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      spellcheck: false,
      javascript: true
    }
  })

  return new Promise<MessageBoxReturnValue>((resolve) => {
    let settled = false
    let reported = false
    const finish = (response: number, checkboxChecked = false): void => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', abandon)
      resolve({ response, checkboxChecked })
      if (!window.isDestroyed()) window.destroy()
    }
    // Whatever was waiting gave up, so the question no longer stands.
    const abandon = (): void => finish(cancelId, false)
    signal?.addEventListener('abort', abandon, { once: true })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      if (!url.startsWith(RESPONSE_SCHEME)) return
      const [kind, first, second] = url.slice(RESPONSE_SCHEME.length).split('/')
      if (kind === 'size') {
        reported = true
        // A page event can arrive after this window, or the app window, was closed.
        if (window.isDestroyed() || parent.isDestroyed()) return
        // Fit the window to the card, centred over the app a little above the middle.
        const height = Math.min(Math.max(Number(first) || 200, 120) + 20, 640)
        const bounds = parent.getBounds()
        window.setBounds({
          x: Math.round(bounds.x + (bounds.width - DIALOG_WIDTH) / 2),
          y: Math.round(bounds.y + Math.max(40, (bounds.height - height) / 3)),
          width: DIALOG_WIDTH,
          height
        })
        if (!window.isVisible()) window.show()
        return
      }
      const index = Number(first)
      if (kind === 'respond' && Number.isInteger(index) && index >= 0 && index < buttons.length)
        finish(index, second === '1')
    })
    // Closing it any other way, or a crash, is the same as Cancel.
    window.on('closed', () => finish(cancelId, false))
    window.webContents.on('render-process-gone', () => finish(cancelId, false))
    void window
      .loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(trustedDialogPage(options, look))}`
      )
      // The page reports its size by a navigation that is refused; when that comes before the
      // load has finished, the load counts as failed although the dialog is up and waiting. Only
      // a page that never reported in has failed, and that is the same as Cancel.
      .catch(() => {
        if (!reported) finish(cancelId, false)
      })
  })
}
