import React from 'react'
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X
} from 'lucide-react'
import {
  REASONING_LEVEL_LABELS,
  type ReasoningLevel,
  type ReasoningOptions
} from '../../../shared/reasoning'
import type { PinnedModel } from '../types/models.types'
import { describeProviderAvailability } from '../../../shared/providerHealth'
import { modelNameFromId } from '../../../shared/conversationModels'
import {
  compactModelLabel,
  getModelDisplayInfo,
  uniqueModelMetadata
} from '../../../shared/modelDisplay'
import { filterModelsByQuery } from '../utils/modelSearch'
import { shouldOfferModelSearch } from '../utils/modelPickerDensity'
import { providerIconKindForModel } from '../utils/providerIconKinds'
import { EffortSlider } from './EffortSlider'
import { ProviderIcon } from './ProviderIcon'

/** What the chip says for the level: short, since it sits in the composer toolbar. */
const SHORT_LEVEL: Partial<Record<ReasoningLevel, string>> = {
  xhigh: 'X-High'
}

function shortReasoningLabel(level: ReasoningLevel): string {
  return SHORT_LEVEL[level] ?? REASONING_LEVEL_LABELS[level]
}

interface ChatModelPickerProps {
  selectedModelId?: string
  models: PinnedModel[]
  isOpen: boolean
  containerRef?: React.RefObject<HTMLDivElement | null>
  labelOverride?: string
  titleOverride?: string
  disabled?: boolean
  onToggle: () => void
  onModelChange: (modelId: string) => void | Promise<void>
  onManageModels: () => void
  /** The selected model's reasoning: the card opens on its effort, with the model a tap away. */
  reasoning?: {
    options: ReasoningOptions
    level: ReasoningLevel
    onChange: (level: ReasoningLevel) => void
  } | null
}

/** Compact pinned-model control shared by every chat composer. */
export function ChatModelPicker({
  selectedModelId,
  models,
  isOpen,
  containerRef,
  labelOverride,
  titleOverride,
  disabled = false,
  onToggle,
  onModelChange,
  onManageModels,
  reasoning = null
}: ChatModelPickerProps): React.JSX.Element {
  const [query, setQuery] = React.useState('')
  const [searchOpen, setSearchOpen] = React.useState(false)
  // With reasoning to set, the card opens on the effort; the model list is one step in.
  const [view, setView] = React.useState<'effort' | 'models'>('effort')
  React.useEffect(() => {
    if (!isOpen) {
      setQuery('')
      setSearchOpen(false)
      setView('effort')
    }
  }, [isOpen])
  const showEffort = Boolean(reasoning) && view === 'effort'
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const optionButtons = (): HTMLElement[] =>
    Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
  // Opening the model list puts focus on the current model, so the arrow keys have somewhere to start.
  React.useEffect(() => {
    if (!isOpen || showEffort) return
    const options = optionButtons()
    ;(
      options.find((option) => option.getAttribute('aria-selected') === 'true') ?? options[0]
    )?.focus()
  }, [isOpen, showEffort])

  const selected = selectedModelId
    ? models.find((model) => model.id === selectedModelId)
    : undefined
  const provider = selected ? providerIconKindForModel(selected) : null
  const display = selected ? getModelDisplayInfo(selected) : undefined
  // A model the chat kept that is no longer set up stays named, so the chat asks for another.
  const unavailableName = selectedModelId && !selected ? modelNameFromId(selectedModelId) : null
  const selectedAvailability = selected?.providerHealth
    ? describeProviderAvailability(selected.providerHealth)
    : undefined
  const filteredModels = React.useMemo(() => filterModelsByQuery(models, query), [models, query])
  const offersSearch = shouldOfferModelSearch(models.length)
  React.useEffect(() => {
    if (!offersSearch) {
      setQuery('')
      setSearchOpen(false)
    }
  }, [offersSearch])
  const choose = async (modelId: string): Promise<void> => {
    await onModelChange(modelId)
    onToggle()
  }

  return (
    <div className="model-menu-container" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`model-selector-inline${unavailableName ? ' is-unavailable' : ''}`}
        onClick={onToggle}
        disabled={disabled}
        title={
          disabled
            ? titleOverride || 'Model is busy'
            : unavailableName
              ? `${unavailableName} is no longer available. Choose another model.`
              : reasoning && selected
                ? `${compactModelLabel(selected)} · Reasoning: ${REASONING_LEVEL_LABELS[reasoning.level]}`
                : undefined
        }
        aria-label={
          titleOverride ||
          (display
            ? `Model: ${display.fullName}${reasoning ? `, reasoning ${REASONING_LEVEL_LABELS[reasoning.level]}` : ''}. Change model`
            : unavailableName
              ? `${unavailableName} is no longer available. Choose another model`
              : disabled
                ? 'Model is busy'
                : 'Change model')
        }
        aria-expanded={isOpen}
      >
        {unavailableName ? (
          <AlertTriangle size={14} aria-hidden="true" />
        ) : (
          provider && <ProviderIcon provider={provider} size={14} />
        )}
        {selectedAvailability && (
          <i
            className={`selected-provider-health selected-provider-health-${selectedAvailability.state}`}
            title={selectedAvailability.detail}
          />
        )}
        <span className="model-selector-inline-label">
          {labelOverride ||
            (selected
              ? compactModelLabel(selected, 24)
              : unavailableName
                ? `Unavailable: ${unavailableName}`
                : 'Select model')}
        </span>
        {reasoning && selected && (
          <span className="model-selector-inline-effort">
            {shortReasoningLabel(reasoning.level)}
          </span>
        )}
        <ChevronDown size={13} />
      </button>

      {isOpen && showEffort && reasoning && (
        <div
          className="features-menu model-menu effort-card"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="effort-card-head">
            <Brain size={17} className="effort-card-icon" aria-hidden="true" />
            <strong className="effort-card-level">{REASONING_LEVEL_LABELS[reasoning.level]}</strong>
            <button
              type="button"
              className="effort-card-reset"
              onClick={() => reasoning.onChange(reasoning.options.initial)}
              disabled={reasoning.level === reasoning.options.initial}
              title={`Back to ${REASONING_LEVEL_LABELS[reasoning.options.initial]}, the model's starting level`}
              aria-label="Back to the starting level"
            >
              <RotateCcw size={16} />
            </button>
          </div>
          <button type="button" className="effort-card-model" onClick={() => setView('models')}>
            <span>{selected ? compactModelLabel(selected) : 'Choose a model'}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <EffortSlider
            levels={reasoning.options.levels}
            level={reasoning.level}
            onChange={reasoning.onChange}
          />
        </div>
      )}

      {isOpen && !showEffort && (
        <div className="features-menu model-menu" onClick={(event) => event.stopPropagation()}>
          {reasoning && (
            <button type="button" className="effort-card-back" onClick={() => setView('effort')}>
              <ChevronLeft size={14} aria-hidden="true" />
              <span>Reasoning: {REASONING_LEVEL_LABELS[reasoning.level]}</span>
            </button>
          )}
          {models.length > 0 && (
            <>
              {offersSearch && (
                <div className={`model-menu-header ${searchOpen ? 'is-searching' : ''}`}>
                  {searchOpen ? (
                    <div className="model-menu-search field-shell">
                      <Search size={13} aria-hidden="true" />
                      <input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                          event.stopPropagation()
                          if (event.key === 'Enter' && filteredModels[0]) {
                            event.preventDefault()
                            void choose(filteredModels[0].id)
                          } else if (event.key === 'ArrowDown') {
                            event.preventDefault()
                            optionButtons()[0]?.focus()
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            setQuery('')
                            setSearchOpen(false)
                          }
                        }}
                        placeholder="Find a model"
                        aria-label="Search available chat models"
                        autoComplete="off"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('')
                          setSearchOpen(false)
                        }}
                        title="Close search"
                        aria-label="Close model search"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span>
                        Pinned models <small>{models.length}</small>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSearchOpen(true)}
                        title="Search pinned models"
                        aria-label="Search pinned models"
                      >
                        <Search size={13} />
                      </button>
                    </>
                  )}
                </div>
              )}
              <div
                className={`model-menu-scroll ${offersSearch ? 'is-scrollable' : ''}`}
                ref={listRef}
                role="listbox"
                aria-label="Pinned models"
                onKeyDown={(event) => {
                  const options = optionButtons()
                  const at = options.indexOf(document.activeElement as HTMLElement)
                  const go = (index: number): void => {
                    event.preventDefault()
                    options[(index + options.length) % options.length]?.focus()
                  }
                  if (event.key === 'ArrowDown') go(at + 1)
                  else if (event.key === 'ArrowUp') go(at < 0 ? options.length - 1 : at - 1)
                  else if (event.key === 'Home') go(0)
                  else if (event.key === 'End') go(options.length - 1)
                  else if (event.key === 'Escape') {
                    // Closes the card and leaves focus on the button that opened it.
                    event.preventDefault()
                    event.stopPropagation()
                    onToggle()
                    triggerRef.current?.focus()
                  }
                }}
              >
                {filteredModels.map((model, index) => {
                  const modelDisplay = getModelDisplayInfo(model)
                  const providerAvailability = model.providerHealth
                    ? describeProviderAvailability(model.providerHealth)
                    : undefined
                  // The connection the model runs through, as its icon shows; the vendor, when it
                  // differs, goes in the tooltip.
                  const [sourceLabel, vendorLabel] = uniqueModelMetadata([
                    model.providerInstanceName,
                    modelDisplay.vendor
                  ])
                  const selectedModel = selectedModelId === model.id
                  const noTools = model.supportsTools === false
                  return (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selectedModel}
                      // One Tab stop for the list: the current model, else the first.
                      tabIndex={
                        (
                          filteredModels.some((m) => m.id === selectedModelId)
                            ? selectedModel
                            : index === 0
                        )
                          ? 0
                          : -1
                      }
                      className={`model-menu-option ${selectedModel ? 'is-selected' : ''}`}
                      key={model.id}
                      onClick={() => void choose(model.id)}
                      title={[
                        modelDisplay.fullName,
                        vendorLabel,
                        modelDisplay.fullId,
                        noTools && 'Cannot use tools: answers in text only'
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    >
                      <ProviderIcon provider={providerIconKindForModel(model)} size={14} />
                      <span className="model-menu-option-name">
                        {compactModelLabel(model)}
                        {noTools && <em className="model-menu-no-tools"> · No tools</em>}
                      </span>
                      {sourceLabel && <small>{sourceLabel}</small>}
                      {providerAvailability && (
                        <i
                          className={`model-menu-health model-menu-health-${providerAvailability.state}`}
                          role="img"
                          aria-label={providerAvailability.label}
                          title={`${providerAvailability.label}: ${providerAvailability.detail}`}
                        />
                      )}
                      {selectedModel && <Check className="model-menu-option-check" size={13} />}
                    </button>
                  )
                })}
                {filteredModels.length === 0 && (
                  <div className="model-menu-empty">
                    <span>No matching models</span>
                    <small>Try a shorter search.</small>
                  </div>
                )}
              </div>
              <div className="model-menu-footer">
                <button
                  type="button"
                  className="model-menu-manage"
                  onClick={() => {
                    onManageModels()
                    onToggle()
                  }}
                >
                  <SlidersHorizontal size={13} />
                  <span>Manage models</span>
                </button>
              </div>
            </>
          )}
          {models.length === 0 && (
            <button
              type="button"
              className="model-menu-manage model-menu-manage-empty"
              onClick={() => {
                onManageModels()
                onToggle()
              }}
            >
              <SlidersHorizontal size={13} />
              <span>Add a provider or models</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
