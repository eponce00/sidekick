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
