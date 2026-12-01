import { X } from 'lucide-react'
import { useId } from 'react'
import {
  conversationJumpRangeLabel,
  KEYBOARD_SHORTCUTS,
  SHORTCUT_SCOPE_LABELS,
  shortcutLabel,
  type ShortcutScope
} from '../../../shared/keyboardShortcuts'
import type { DesktopPlatform } from '../../../shared/platform'
import { useModalDialog } from '../hooks/useModalDialog'
import { focusComposer } from '../utils/composerControls'
import './ConfirmDialog.css'
import './ShortcutsDialog.css'

interface ShortcutsDialogProps {
  isOpen: boolean
  platform: DesktopPlatform
  onClose: () => void
}

const SCOPES = Object.keys(SHORTCUT_SCOPE_LABELS) as ShortcutScope[]

/** Every shortcut in the table, as this platform writes it, in ConfirmDialog's frame. */
export function ShortcutsDialog({
  isOpen,
  platform,
  onClose
}: ShortcutsDialogProps): React.JSX.Element | null {
  const close = (): void => {
    onClose()
    // The sheet hands focus back to what had it; opened from the palette with nothing focused,
    // that was the page body, so the message box takes it.
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) focusComposer()
    })
  }
  const dialogRef = useModalDialog<HTMLDivElement>(isOpen, close)
  const titleId = useId()
  if (!isOpen) return null

  return (
    <div className="confirm-overlay" role="presentation" onClick={close}>
      <div
        ref={dialogRef}
        className="confirm-dialog shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shortcuts-dialog-header">
          <h2 id={titleId} className="confirm-title">
            Keyboard shortcuts
          </h2>
          <button type="button" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="shortcuts-dialog-body">
          {SCOPES.map((scope) => (
            <section key={scope}>
              <h3>{SHORTCUT_SCOPE_LABELS[scope]}</h3>
              <dl>
                {KEYBOARD_SHORTCUTS.filter(
                  (shortcut) =>
                    shortcut.scope === scope && !/^jump-to-conversation-[2-9]$/.test(shortcut.id)
                ).map((shortcut) => {
                  // The nine jump shortcuts share one row.
                  const isJump = shortcut.id === 'jump-to-conversation-1'
                  return (
                    <div key={shortcut.id}>
                      <dt>
                        {isJump ? 'Go to conversation 1 to 9 in the sidebar' : shortcut.description}
                      </dt>
                      <dd>
                        <kbd>
                          {isJump
                            ? conversationJumpRangeLabel(platform)
                            : shortcutLabel(shortcut.id, platform)}
                        </kbd>
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
