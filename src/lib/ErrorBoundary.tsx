import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: string | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(e: unknown): State {
    return { error: e instanceof Error ? e.message : 'Error desconocido' }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <div className="card">
            <h1>Algo salió mal</h1>
            <p className="muted">{this.state.error}</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Recargar
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
