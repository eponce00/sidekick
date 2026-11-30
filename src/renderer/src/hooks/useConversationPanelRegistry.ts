import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Conversation } from '../types/app.types'

const RUN_RELEASE_DELAY_MS = 150

const newDraftPanelKey = (): string => `draft:${crypto.randomUUID()}`

/** One chat panel to render; the new-chat panel has no conversation yet. */
export interface ConversationPanel {
  key: string
  conversationId: string | null
}

/**
 * Which chat panels stay mounted. Whether a chat is running is the main process's status
 * service's to say; a panel's own busy flag only keeps its controller alive while it streams.
 */
export interface ConversationPanelRegistry {
  currentConversationIdRef: React.MutableRefObject<string | null>
  currentConversationBusy: boolean
  /**
   * Every panel to mount, to be rendered as one keyed list: a panel whose key stays in the list
   * is kept, which is how the new-chat panel lives on as its chat once that is saved.
   */
  panels: ConversationPanel[]
  onBusyStateChange: (conversationId: string | null, busy: boolean) => void
  /** The chat the new-chat panel just saved takes that panel; the next new chat gets another. */
  claimDraftPanel: (conversationId: string) => void
  forgetPanel: (conversationId: string) => void
  resetPanels: () => void
}

/**
 * Keeps one mounted controller per running conversation. A short release delay
 * preserves the controller across queue/pivot hand-offs, where one run finishes
 * immediately before its queued successor begins.
 */
export function useConversationPanelRegistry(
  conversations: Conversation[],
  currentConversationId: string | null
): ConversationPanelRegistry {
  const [busyConversationIds, setBusyConversationIds] = useState<Set<string>>(() => new Set())
  const [panelKeys, setPanelKeys] = useState<{ draft: string; claimed: Record<string, string> }>(
    () => ({ draft: newDraftPanelKey(), claimed: {} })
  )
  const releaseTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const currentConversationIdRef = useRef<string | null>(currentConversationId)
  const unmountedRef = useRef(false)

  useEffect(() => {
    currentConversationIdRef.current = currentConversationId
  }, [currentConversationId])

  const onBusyStateChange = useCallback((conversationId: string | null, busy: boolean): void => {
    if (!conversationId) return
    const pendingRelease = releaseTimersRef.current.get(conversationId)
    if (pendingRelease) {
      clearTimeout(pendingRelease)
      releaseTimersRef.current.delete(conversationId)
    }
    // A panel reports that it stopped from its own cleanup, which React runs after this hook's,
    // so a release timer started then would outlive everything it updates.
    if (unmountedRef.current) return
    if (busy) {
      setBusyConversationIds((current) => {
        if (current.has(conversationId)) return current
        return new Set(current).add(conversationId)
      })
      return
    }
    const timer = setTimeout(() => {
      releaseTimersRef.current.delete(conversationId)
      setBusyConversationIds((current) => {
        if (!current.has(conversationId)) return current
        const next = new Set(current)
        next.delete(conversationId)
        return next
      })
    }, RUN_RELEASE_DELAY_MS)
    releaseTimersRef.current.set(conversationId, timer)
  }, [])

  // One update, from the keys as they are then: a panel's callbacks outlive the render they were
  // made in, and a key handed out twice would mount two panels as one.
  const claimDraftPanel = useCallback((conversationId: string): void => {
    setPanelKeys((current) => ({
      draft: newDraftPanelKey(),
      claimed: { ...current.claimed, [conversationId]: current.draft }
    }))
  }, [])

  const forgetPanel = useCallback((conversationId: string): void => {
    const pendingRelease = releaseTimersRef.current.get(conversationId)
    if (pendingRelease) clearTimeout(pendingRelease)
    releaseTimersRef.current.delete(conversationId)
    setBusyConversationIds((current) => {
      if (!current.has(conversationId)) return current
      const next = new Set(current)
      next.delete(conversationId)
      return next
    })
    setPanelKeys((current) => {
      if (!(conversationId in current.claimed)) return current
      const claimed = { ...current.claimed }
      delete claimed[conversationId]
      return { ...current, claimed }
    })
  }, [])

  const resetPanels = useCallback((): void => {
    for (const timer of releaseTimersRef.current.values()) clearTimeout(timer)
    releaseTimersRef.current.clear()
    setBusyConversationIds(new Set())
    setPanelKeys((current) => ({ ...current, claimed: {} }))
  }, [])

  useEffect(() => {
    const releaseTimers = releaseTimersRef.current
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      for (const timer of releaseTimers.values()) clearTimeout(timer)
      releaseTimers.clear()
    }
  }, [])

  const panels = useMemo(() => {
    const knownIds = new Set(conversations.map(({ id }) => id))
    const ids: string[] = []
    if (currentConversationId && knownIds.has(currentConversationId))
      ids.push(currentConversationId)
    for (const id of busyConversationIds) {
      if (knownIds.has(id) && !ids.includes(id)) ids.push(id)
    }
    const mounted: ConversationPanel[] = ids.map((id) => ({
      key: panelKeys.claimed[id] ?? `conversation:${id}`,
      conversationId: id
    }))
    return currentConversationId
      ? mounted
      : [{ key: panelKeys.draft, conversationId: null }, ...mounted]
  }, [busyConversationIds, conversations, currentConversationId, panelKeys])

  return {
    currentConversationIdRef,
    currentConversationBusy: Boolean(
      currentConversationId && busyConversationIds.has(currentConversationId)
    ),
    panels,
    onBusyStateChange,
    claimDraftPanel,
    forgetPanel,
    resetPanels
  }
}
