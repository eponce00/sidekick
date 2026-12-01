import { Stop } from '../icons'

/**
 * The one stop mark: a small filled square. A hollow one at icon size reads as an unchecked
 * checkbox beside "Stop".
 */
export function StopGlyph({ size = 10 }: { size?: number }): React.JSX.Element {
  return <Stop size={size} aria-hidden="true" />
}
