import { Component, ErrorInfo, ReactNode } from 'react';
import { LogoMark } from '../ui/Logo';

// Shows what went wrong instead of an empty white page when a page crashes.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Admin crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100%', display: 'grid', placeItems: 'center', padding: 20 }}>
        <div className="login">
          <LogoMark size={44} />
          <h1>This page stopped working</h1>
          <p className="muted">Nothing you saved is lost. If it happens again, send this line to whoever looks after the panel:</p>
          <div className="error-box"><code>{this.state.error.message}</code></div>
          <button className="btn" onClick={() => location.reload()}>Load it again</button>
          <a href="#/" onClick={() => setTimeout(() => location.reload(), 0)}>Go to Today</a>
        </div>
      </div>
    );
  }
}
