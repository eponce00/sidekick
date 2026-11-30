import { useRef, useState } from 'react'
import { Check, ChevronDown, ShieldCheck, ShieldOff, ShieldQuestion } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PERMISSION_MODE_LABELS, type PermissionMode } from '../../../shared/permissions'
import { useMenuKeyboard } from '../hooks/useMenuKeyboard'
import { useOutsideClick } from '../hooks/useOutsideClick'

const MODES: ReadonlyArray<{
  mode: PermissionMode
  chip: string
  icon: LucideIcon
  description: string
}> = [
  {
    mode: 'full-access',
    chip: 'Full access',
    icon: ShieldOff,
    description: 'Never asks.'
  },
  {
    mode: 'sensitive-only',
    chip: 'Ask first',
    icon: ShieldCheck,
    description: 'Asks before changes and commands.'
  },
  {
    mode: 'always-ask',
    chip: 'Always ask',
    icon: ShieldQuestion,
    description: 'Asks before everything.'
  }
]

/**
 * The permission mode, beside the model in the composer. It is the one setting Settings shows
 * too, for every chat; a change applies from the next reply.
 */
export function PermissionModePicker({
  mode,
  onChange
}: {
  mode: PermissionMode
  onChange: (mode: PermissionMode) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const chipRef = useRef<HTMLButtonElement>(null)
  const close = (): void => setOpen(false)
  useOutsideClick([containerRef], close, open)
  // The menu opens on the mode in use, ready for the arrow keys.
  const { menuRef, onKeyDown } = useMenuKeyboard<HTMLDivElement>(open, close, chipRef)
  const current = MODES.find((entry) => entry.mode === mode) ?? MODES[0]
  const Icon = current.icon

  return (
    <div className="permission-menu-container" ref={containerRef}>
      <button
        ref={chipRef}
        type="button"
        className={`permission-selector-inline is-${current.mode}`}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(!open)
        }}
        title={`Permissions: ${PERMISSION_MODE_LABELS[current.mode]}`}
        aria-label={`Permissions: ${PERMISSION_MODE_LABELS[current.mode]}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon size={13} aria-hidden="true" />
        <span className="permission-selector-inline-label">{current.chip}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="features-menu permission-menu"
          role="menu"
          aria-label="Permissions"
          onClick={(event) => event.stopPropagation()}
          ref={menuRef}
          onKeyDown={onKeyDown}
        >
          {MODES.map((entry) => {
            const EntryIcon = entry.icon
            const selected = entry.mode === mode
            return (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                key={entry.mode}
                className={`permission-menu-option is-${entry.mode} ${selected ? 'is-selected' : ''}`}
                onClick={() => {
                  close()
                  if (!selected) onChange(entry.mode)
                }}
              >
                <span className="permission-menu-option-icon">
                  <EntryIcon size={14} aria-hidden="true" />
                </span>
                <span className="permission-menu-option-text">
                  <strong>{entry.chip}</strong>
                  <small>{entry.description}</small>
                </span>
                {selected && <Check size={14} className="permission-menu-option-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
