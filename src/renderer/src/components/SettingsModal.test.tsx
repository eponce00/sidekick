// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsModal, { type ProviderSettings } from './SettingsModal'
import { createCatalogMcpConfig } from '../../../shared/connectorCatalog'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const SETTINGS = { providerInstances: [], accentPalette: 'teal' } as unknown as ProviderSettings

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      app: { platform: 'windows' },
      appUpdates: {
        getState: async () => ({ status: 'idle', currentVersion: '1.0.0' }),
        onState: () => () => undefined
      },
      mcp: { listTools: async () => ({ ok: true, tools: [], statuses: [] }) },
      skills: { list: async () => [] },
      workspace: {
        getGlobalInstructions: async () => ({ text: '', displayPath: '', maxChars: 32_000 })
      },
      commandLine: {
        status: async () => ({
          mode: 'development',
          installed: true,
          location: '',
          onPath: null,
          hint: 'Run npm run sidekick.'
        }),
        install: vi.fn()
      }
    }
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function button(name: string): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === name
  )
  expect(match, name).toBeDefined()
  return match!
}

it('saves the changed settings along with the ones Settings opened with', async () => {
  const onSave = vi.fn(async () => ({ success: true }))
  const onClose = vi.fn()
  await act(async () =>
    root.render(
      <SettingsModal
        settings={SETTINGS}
        onSave={onSave}
        onTextScaleChange={vi.fn()}
        onClose={onClose}
        initialSection="appearance"
      />
    )
  )
  await act(async () => button('Blue').click())
  await act(async () => button('Save changes').click())
  // What Settings opened with goes along, so the save can name only what changed.
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ accentPalette: 'blue' }),
    expect.objectContaining({ accentPalette: 'teal' })
  )
  expect(onClose).toHaveBeenCalledOnce()
})

it('applies a text size at once and follows one set by the zoom shortcuts', async () => {
  // As the window does: the size is saved, and Settings is passed the stored value.
  const onTextScaleChange = vi.fn((textScale: number) => render(textScale))
  const render = (textScale?: number): void =>
    root.render(
      <SettingsModal
        settings={{ ...SETTINGS, textScale }}
        onSave={vi.fn(async () => ({ success: true }))}
        onTextScaleChange={onTextScaleChange}
        onClose={vi.fn()}
        initialSection="appearance"
      />
    )
  const shown = (): string => container.querySelector('.settings-stepper output')?.textContent ?? ''
  await act(async () => render())
  expect(shown()).toBe('100%')

  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Larger text"]')!.click()
  )
  expect(onTextScaleChange).toHaveBeenCalledWith(110)
  expect(shown()).toBe('110%')

  // Ctrl + saves the setting from the main process; the window passes the new value down.
  await act(async () => render(120))
  expect(shown()).toBe('120%')
  await act(async () => button('Reset').click())
  expect(onTextScaleChange).toHaveBeenLastCalledWith(100)
})

it('keeps the window open when saving fails', async () => {
  const onClose = vi.fn()
  await act(async () =>
    root.render(
      <SettingsModal
        settings={SETTINGS}
        onSave={async () => ({ success: false, error: 'Disk full' })}
        onTextScaleChange={vi.fn()}
        onClose={onClose}
        initialSection="appearance"
      />
    )
  )
  await act(async () => button('Save changes').click())
  expect(onClose).not.toHaveBeenCalled()
})

it('opens Integrations and explains an invalid enabled connector instead of saving', async () => {
  const onSave = vi.fn(async () => ({ success: true }))
  await act(async () =>
    root.render(
      <SettingsModal
        settings={
          {
            ...SETTINGS,
            mcpServers: [
              {
                id: 'broken',
                name: 'Broken',
                transport: 'stdio',
                command: '',
                args: [],
                approvalMode: 'prompt',
                enabled: true
              }
            ]
          } as ProviderSettings
        }
        onSave={onSave}
        onTextScaleChange={vi.fn()}
        onClose={vi.fn()}
        initialSection="appearance"
      />
    )
  )
  await act(async () => button('Save changes').click())
  expect(onSave).not.toHaveBeenCalled()
  expect(container.querySelector('h2')?.textContent).toBe('Integrations')
})

it('repairs a migrated Atlassian connector through approval, consent and retry', async () => {
  const server = createCatalogMcpConfig('atlassian', [])
  const base = { serverId: server.id, serverName: server.name, toolCount: 0 }
  const listTools = vi.fn(async () => ({
    ok: true,
    tools: [],
    statuses: [{ ...base, status: 'needs_approval', repair: true }]
  }))
  const approve = vi.fn(async () => ({
    ok: true,
    tools: [],
    statuses: [{ ...base, status: 'needs_auth' }]
  }))
  const authenticate = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      error: 'Sign-in didn’t finish.',
      tools: [],
      statuses: [{ ...base, status: 'auth_failed', error: 'Sign-in didn’t finish.' }]
    })
    .mockResolvedValueOnce({
      ok: true,
      tools: [],
      statuses: [{ ...base, status: 'connected', toolCount: 2 }]
    })
  Object.assign(window.api.mcp, { listTools, approve, authenticate })
  await act(async () =>
    root.render(
      <SettingsModal
        settings={{ ...SETTINGS, mcpServers: [server] }}
        onSave={vi.fn()}
        onTextScaleChange={vi.fn()}
        onClose={vi.fn()}
        initialSection="integrations"
      />
    )
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  expect(container.textContent).toContain(server.url)
  expect(container.textContent).toContain('Jira + Confluence')
  expect(authenticate).not.toHaveBeenCalled()
  await act(async () => button('Repair').click())
  expect(approve).toHaveBeenCalledWith('atlassian')
  expect(authenticate).toHaveBeenCalledOnce()
  expect(container.textContent).toContain('Sign-in didn’t finish.')
  await act(async () => button('Retry Connect').click())
  expect(container.textContent).toContain('2 tools')
  await act(async () => container.querySelector<HTMLButtonElement>('.mcp-connector-main')!.click())
  expect(button('Reconnect')).toBeDefined()
  expect(button('Disconnect')).toBeDefined()
})

const escape = (): void => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

async function renderSettings(
  section: 'appearance' | 'providers',
  onClose: () => void
): Promise<void> {
  await act(async () =>
    root.render(
      <SettingsModal
        settings={SETTINGS}
        onSave={vi.fn(async () => ({ success: true }))}
        onTextScaleChange={vi.fn()}
        onClose={onClose}
        initialSection={section}
      />
    )
  )
}

it('asks before Esc discards unsaved changes, and closes at once without any', async () => {
  const onClose = vi.fn()
  await renderSettings('appearance', onClose)
  await act(async () => escape())
  expect(onClose).toHaveBeenCalledOnce()

  onClose.mockClear()
  await act(async () => button('Blue').click())
  await act(async () => escape())
  expect(onClose).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('Discard changes?')
  await act(async () => button('Keep editing').click())
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => button('Back to app').click())
  await act(async () => document.querySelector<HTMLButtonElement>('.confirm-btn-confirm')!.click())
  expect(onClose).toHaveBeenCalledOnce()
})

it('closes only the provider picker on Esc, leaving Settings open', async () => {
  const onClose = vi.fn()
  // With no providers the picker opens by itself.
  await renderSettings('providers', onClose)
  expect(document.querySelector('[aria-labelledby="provider-add-title"]')).not.toBeNull()
  await act(async () => escape())
  expect(document.querySelector('[aria-labelledby="provider-add-title"]')).toBeNull()
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => escape())
  expect(onClose).toHaveBeenCalledOnce()
})
