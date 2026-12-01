function basename(path: string): string {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  return trimmed.slice(trimmed.lastIndexOf('/') + 1)
}

/** Whether every character of the query appears in order in the text. */
function isSubsequence(query: string, text: string): boolean {
  let index = 0
  for (const character of text) {
    if (character === query[index]) index++
    if (index === query.length) return true
  }
  return index === query.length
}

/**
 * Paths matching the query, best first: a name that starts with it, then one that contains it,
 * then a path that contains it, then a path holding its letters in order. A folder (a path ending
 * in `/`) ranks below a file of the same match, and shorter paths win ties, since a nearer file
 * is the likelier one.
 */
export function rankFileMentions(paths: readonly string[], query: string, limit = 8): string[] {
  const needle = query.toLowerCase()
  // Only the best `limit` are kept, in order, so a huge project is not sorted whole on each keystroke.
  const best: Array<{ path: string; score: number; folder: number }> = []
  for (const path of paths) {
    const lowerPath = path.toLowerCase()
    const name = basename(lowerPath)
    const score = !needle
      ? 4
      : name.startsWith(needle)
        ? 0
        : name.includes(needle)
          ? 1
          : lowerPath.includes(needle)
            ? 2
            : isSubsequence(needle, lowerPath)
              ? 3
              : -1
    if (score < 0) continue
    const candidate = { path, score, folder: path.endsWith('/') ? 1 : 0 }
    if (best.length === limit && !isBetter(candidate, best[limit - 1])) continue
    let at = best.length
    while (at > 0 && isBetter(candidate, best[at - 1])) at--
    best.splice(at, 0, candidate)
    if (best.length > limit) best.pop()
  }
  return best.map(({ path }) => path)
}

function isBetter(
  a: { path: string; score: number; folder: number },
  b: { path: string; score: number; folder: number }
): boolean {
  return (
    (a.score - b.score ||
      a.folder - b.folder ||
      a.path.length - b.path.length ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) < 0
  )
}
