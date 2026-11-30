// Chats stay mounted while hidden, so the shown chat's message box is the one outside a hidden slot.
const SHOWN_CHAT = '.conversation-panel-slot:not([hidden])'

/** Puts the caret in the shown chat's message box. */
export function focusComposer(): void {
  document.querySelector<HTMLTextAreaElement>(`${SHOWN_CHAT} .message-input`)?.focus()
}

/** Presses the shown chat's Stop button, so a goal pauses as it does from a click. */
export function stopRunningReply(): void {
  document.querySelector<HTMLButtonElement>(`${SHOWN_CHAT} .stop-button`)?.click()
}

/** Sent to a chat's panel to open its find bar. */
export const CHAT_FIND_EVENT = 'sidekick:find-in-chat'

/** Opens find in the shown chat; false when no chat is shown. */
export function openChatFind(): boolean {
  const panel = document.querySelector(`${SHOWN_CHAT} .chat-panel`)
  panel?.dispatchEvent(new Event(CHAT_FIND_EVENT))
  return panel !== null
}
