import { Component, type ErrorInfo, type ReactNode } from 'react'
import './RenderErrorBoundary.css'

interface RenderErrorBoundaryProps {
  children: ReactNode
  /** What the failed part is called in the notice, e.g. "this message". */
  label?: string
  /** Show a window-wide notice with a reload button instead of an inline one. */
  root?: boolean
  /** Try the children again when this changes, so a failed part can recover once its data does. */
  resetKey?: unknown
}

/** Keeps one component that throws while rendering from unmounting the whole window. */
export class RenderErrorBoundary extends Component<RenderErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidUpdate(previous: RenderErrorBoundaryProps): void {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Render failed', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    if (this.props.root) {
      return (
        <div className="render-error render-error-root" role="alert">
          <span>Something went wrong.</span>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )
    }
    return (
      <div className="render-error" role="alert">
        Could not display {this.props.label ?? 'this'}.
      </div>
    )
  }
}
