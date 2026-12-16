import type { McpIcon } from '../../../shared/types'
import './ConnectorIcon.css'

/**
 * A connector's own icon. Both variants are data URLs the main process checked; the theme picks
 * one in CSS, so switching themes needs no re-render.
 */
export function ConnectorIcon({ icon, size }: { icon: McpIcon; size: number }): React.JSX.Element {
  const style = { width: size, height: size }
  return icon.light === icon.dark ? (
    <img className="connector-icon" src={icon.light} alt="" style={style} draggable={false} />
  ) : (
    <>
      <img
        className="connector-icon is-light"
        src={icon.light}
        alt=""
        style={style}
        draggable={false}
      />
      <img
        className="connector-icon is-dark"
        src={icon.dark}
        alt=""
        style={style}
        draggable={false}
      />
    </>
  )
}
