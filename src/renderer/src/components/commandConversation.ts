import { createContext } from 'react'

/** The chat whose commands a wait without task IDs watches; none where commands are not shown. */
export const CommandConversationContext = createContext<string | null>(null)
