// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Project } from '../types/app.types'
import Sidebar from './Sidebar'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const chat = (id: string, projectId: string | null = null, updatedAt = 1): Conversation => ({
  id,
  title: id,
  created_at: 1,
  updated_at: updatedAt,
  project_id: projectId,
  sidebar_order: 0,
  project_context_version: 0,
  home_workspace_root: null,
  home_project_name: null
})

const project = (id: string): Project => ({
  id,
  name: `${id} folder`,
  folder_path: `/${id}`,
  is_pinned: 0,
  created_at: 1,
  updated_at: 1
})

describe('Sidebar chat section', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn()
      }
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  const renderSidebar = async (
    props: Partial<React.ComponentProps<typeof Sidebar>> & {
      conversations: Conversation[]
      projects?: Project[]
    }
  ): Promise<void> => {
    await act(async () => {
      root.render(
        <Sidebar
          projects={[]}
          currentConversationId={null}
          isCollapsed={false}
          busyConversationIds={new Set()}
          unreadConversationIds={new Set()}
          onSelectConversation={vi.fn()}
          onToggleCollapsed={vi.fn()}
          onNewConversation={vi.fn()}
          onOpenProject={vi.fn()}
          onOpenCommandPalette={vi.fn()}
          platform="windows"
          onDeleteConversation={vi.fn()}
          onDeleteAllConversations={vi.fn()}
          onForkConversation={vi.fn()}
          onExportConversation={vi.fn()}
          onRenameConversation={vi.fn()}
          onMoveConversation={vi.fn()}
          onMoveProject={vi.fn()}
          onRenameProject={vi.fn()}
          onToggleConversationPin={vi.fn()}
          onToggleProjectPin={vi.fn()}
          onRemoveProject={vi.fn()}
          {...props}
        />
      )
    })
  }
  const click = async (selector: string): Promise<void> => {
    const element = container.querySelector<HTMLElement>(selector)
    expect(element, selector).not.toBeNull()
    await act(async () => element!.click())
  }

  it.each(['folders', 'recent'])(
    'shows pinned chats in the %s view without opening actions',
    async (view) => {
      vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
        key === 'sidebarView' ? view : null
      )
      const pinned = { ...chat('pinned-chat'), is_pinned: 1 }
      const ordinary = chat('ordinary-chat')
      await renderSidebar({
        conversations: [pinned, ordinary],
        busyConversationIds: new Set([pinned.id])
      })

      const indicator = container.querySelector('[role="img"][aria-label="Pinned chat"]')!
      expect(indicator).not.toBeNull()
      expect(indicator.closest('.conversation-select-button')?.textContent).toContain(pinned.title)
      expect(indicator.closest('.conversation-actions')).toBeNull()
      expect(container.querySelectorAll('.sidebar-pin-indicator')).toHaveLength(1)
      expect(container.querySelector('.conversation-run-indicator.working')).not.toBeNull()

      await renderSidebar({ conversations: [{ ...pinned, is_pinned: 0 }, ordinary] })
      expect(container.querySelector('.sidebar-pin-indicator')).toBeNull()
    }
  )

  it('shows a project pin beside its name until the project is unpinned', async () => {
    const pinned = { ...project('pinned-project'), is_pinned: 1 }
    const ordinary = project('ordinary-project')
    await renderSidebar({ conversations: [], projects: [pinned, ordinary] })

    const indicator = container.querySelector('[role="img"][aria-label="Pinned project"]')!
    expect(indicator).not.toBeNull()
    expect(indicator.closest('.project-name')?.textContent).toContain(pinned.name)
    expect(indicator.closest('.project-actions')).toBeNull()
    expect(container.querySelectorAll('.sidebar-pin-indicator')).toHaveLength(1)

    await renderSidebar({ conversations: [], projects: [{ ...pinned, is_pinned: 0 }, ordinary] })
    expect(container.querySelector('.sidebar-pin-indicator')).toBeNull()
  })

  it('deletes a chat only after the user confirms', async () => {
    const onDeleteConversation = vi.fn()
    await renderSidebar({ conversations: [chat('chat-1')], onDeleteConversation })

    await click('button[aria-label="Delete chat-1"]')
    expect(onDeleteConversation).not.toHaveBeenCalled()

    const confirmButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Delete'
    ) as HTMLButtonElement
    await act(async () => confirmButton.click())
    expect(onDeleteConversation).toHaveBeenCalledWith('chat-1')
  })

  it('reorders chats and projects from their menus with the keyboard', async () => {
    const onMoveConversation = vi.fn()
    const onMoveProject = vi.fn()
    await renderSidebar({
      conversations: [chat('first'), chat('second'), chat('third')],
      projects: [project('a'), project('b')],
      currentConversationId: 'second',
      onMoveConversation,
      onMoveProject
    })
    expect(container.querySelector('button[aria-current="true"]')?.textContent).toContain('second')

    const openMenu = async (name: string): Promise<HTMLElement> => {
      await click(`button[aria-label="Actions for ${name}"]`)
      return container.querySelector<HTMLElement>('[role="menu"]')!
    }
    const item = (menu: HTMLElement, label: string): HTMLButtonElement =>
      Array.from(menu.querySelectorAll('button')).find(
        (button) => button.textContent === label
      ) as HTMLButtonElement

    let menu = await openMenu('second')
    // The first item takes focus, and the arrow keys move between items.
    expect(document.activeElement).toBe(menu.querySelector('button'))
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true })
      )
    })
    expect(document.activeElement).toBe(Array.from(menu.querySelectorAll('button')).at(-1))
    await act(async () => item(menu, 'Move down').click())
    expect(onMoveConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'second',
        anchorConversationId: 'third',
        placement: 'after'
      })
    )

    menu = await openMenu('first')
    expect(item(menu, 'Move up').disabled).toBe(true)

    menu = await openMenu('b folder')
    await act(async () => item(menu, 'Move up').click())
    expect(onMoveProject).toHaveBeenCalledWith({
      projectId: 'b',
      anchorProjectId: 'a',
      placement: 'before'
    })
  })

  it('moves a chat past a schedule group as one row', async () => {
    const onMoveConversation = vi.fn()
    const run = (id: string, number: number): Conversation => ({
      ...chat(id),
      schedule_id: 'schedule-1',
      schedule_run_number: number
    })
    // Shown as [schedule group, a, b].
    await renderSidebar({
      conversations: [run('run-3', 3), chat('a'), chat('b'), run('run-2', 2)],
      onMoveConversation
    })
    const openMenu = async (name: string): Promise<HTMLElement> => {
      await click(`button[aria-label="Actions for ${name}"]`)
      return container.querySelector<HTMLElement>('[role="menu"]')!
    }
    const item = (menu: HTMLElement, label: string): HTMLButtonElement =>
      Array.from(menu.querySelectorAll('button')).find(
        (button) => button.textContent === label
      ) as HTMLButtonElement

    let menu = await openMenu('b')
    expect(item(menu, 'Move down').disabled).toBe(true)

    menu = await openMenu('a')
    await act(async () => item(menu, 'Move up').click())
    expect(onMoveConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'a',
        anchorConversationId: 'run-3',
        placement: 'before'
      })
    )
  })

  it('marks a chat waiting on the user above working, and working above unread', async () => {
    await renderSidebar({
      conversations: [chat('waiting-chat'), chat('working-chat'), chat('unread-chat')],
      busyConversationIds: new Set(['waiting-chat', 'working-chat']),
      unreadConversationIds: new Set(['working-chat', 'unread-chat']),
      waitingConversationIds: new Set(['waiting-chat'])
    })

    const indicators = [...container.querySelectorAll('.conversation-run-indicator')]
    expect(indicators.map((indicator) => indicator.className)).toEqual([
      'conversation-run-indicator waiting',
      'conversation-run-indicator working',
      'conversation-run-indicator unread'
    ])
  })

  it('reports the conversations in the order it lists them, skipping collapsed projects', async () => {
    const onOrder = vi.fn()
    vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
      key === 'collapsedProjectIds' ? JSON.stringify(['hidden']) : null
    )
    await renderSidebar({
      conversations: [chat('loose'), chat('in-hidden', 'hidden'), chat('in-open', 'open')],
      projects: [project('open'), project('hidden')],
      onVisibleConversationOrderChange: onOrder
    })

    expect(onOrder).toHaveBeenLastCalledWith(['in-open', 'loose'])

    // A closed section hides its rows and leaves keyboard order.
    const toggle = (label: string): HTMLButtonElement =>
      [...container.querySelectorAll<HTMLButtonElement>('.sidebar-section-toggle')].find((button) =>
        button.textContent?.startsWith(label)
      )!
    await act(async () => toggle('Chats').click())
    expect(container.textContent).not.toContain('loose')
    expect(onOrder).toHaveBeenLastCalledWith(['in-open'])
    expect(window.localStorage.setItem).toHaveBeenLastCalledWith(
      'collapsedSidebarSections',
      JSON.stringify(['chats'])
    )

    await act(async () => toggle('Projects').click())
    expect(onOrder).toHaveBeenLastCalledWith([])

    await act(async () => toggle('Chats').click())
    expect(onOrder).toHaveBeenLastCalledWith(['loose'])
  })

  it('shows only chats waiting on the user, even inside a closed project', async () => {
    vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
      key === 'collapsedProjectIds' ? JSON.stringify(['closed']) : null
    )
    const onOrder = vi.fn()
    await renderSidebar({
      conversations: [
        chat('waiting-in-closed', 'closed', 3),
        chat('working-loose', null, 2),
        chat('idle-loose', null, 1)
      ],
      projects: [project('closed')],
      busyConversationIds: new Set(['waiting-in-closed', 'working-loose']),
      waitingConversationIds: new Set(['waiting-in-closed']),
      onVisibleConversationOrderChange: onOrder
    })
    expect(container.textContent).not.toContain('waiting-in-closed')

    await click('button[aria-label="Filter chats"]')
    const needsAttention = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    ].find((option) => option.textContent?.startsWith('Needs attention'))!
    await act(async () => needsAttention.click())

    expect(container.textContent).toContain('waiting-in-closed')
    expect(container.textContent).not.toContain('working-loose')
    expect(container.textContent).not.toContain('idle-loose')
    expect(onOrder).toHaveBeenLastCalledWith(['waiting-in-closed'])
    // A filter is never remembered across launches.
    expect(window.localStorage.setItem).not.toHaveBeenCalledWith(
      expect.stringMatching(/filter/i),
      expect.anything()
    )

    await click('button[aria-label="Show all chats"]')
    expect(container.textContent).toContain('idle-loose')
    expect(container.textContent).not.toContain('waiting-in-closed')
  })

  it('lists chats across folders by recent activity and remembers the view', async () => {
    // Midday, so "a second ago" is always still today.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 16, 12))
    try {
      const now = Date.now()
      const onOrder = vi.fn()
      await renderSidebar({
        conversations: [
          chat('older-in-a', 'a', now - 10 * 86_400_000),
          chat('loose-now', null, now),
          chat('in-b-now', 'b', now - 1_000)
        ],
        projects: [project('a'), project('b')],
        onVisibleConversationOrderChange: onOrder
      })
      expect(onOrder).toHaveBeenLastCalledWith(['older-in-a', 'in-b-now', 'loose-now'])

      await click('.sidebar-view-toggle')
      expect(
        [...container.querySelectorAll('.sidebar-section-label')].map((label) => label.textContent)
      ).toEqual(['Today', 'Older'])
      expect(onOrder).toHaveBeenLastCalledWith(['loose-now', 'in-b-now', 'older-in-a'])
      // Time decides the order here, so rows cannot be dragged into one.
      expect(
        [...container.querySelectorAll('.conversation-item')].every(
          (row) => row.getAttribute('draggable') === 'false'
        )
      ).toBe(true)
      expect(window.localStorage.setItem).toHaveBeenCalledWith('sidebarView', 'recent')

      await click('.sidebar-view-toggle')
      expect(onOrder).toHaveBeenLastCalledWith(['older-in-a', 'in-b-now', 'loose-now'])

      await act(async () => root.unmount())
      root = createRoot(container)
      vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
        key === 'sidebarView' ? 'recent' : null
      )
      await renderSidebar({ conversations: [chat('loose-now', null, now)] })
      expect(container.querySelector('.sidebar-view-toggle')?.getAttribute('data-view')).toBe(
        'recent'
      )
    } finally {
      vi.useRealTimers()
    }
  })
})
