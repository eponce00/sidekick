/** An `@` being typed at the caret: where it starts and what follows it so far. */
export interface ActiveFileMention {
  start: number
  query: string
}

/** The `@query` that ends at the caret, when it starts a word. Paths have no spaces here. */
export function activeFileMentionAtCursor(value: string, caret: number): ActiveFileMention | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))
  if (!match) return null
  return { start: match.index + match[1].length, query: match[2] }
}

/** Replaces the mention being typed with the chosen path, and puts the caret after it. */
export function insertFileMention(
  value: string,
  mention: ActiveFileMention,
  caret: number,
  path: string
): { value: string; caret: number } {
  const token = `@${path} `
  const after = value.slice(caret).replace(/^\S*/, '').replace(/^ /, '')
  const next = value.slice(0, mention.start) + token + after
  return { value: next, caret: mention.start + token.length }
}
