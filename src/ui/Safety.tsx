import { Component, type ReactNode } from 'react';

/** Last resort if a screen fails: say what happened and offer the way back. */
export class Safety extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="page">
        <h1>That screen stopped working</h1>
        <p>Your rounds and clubs are still saved on this phone.</p>
        <button className="btn primary" onClick={() => location.replace(location.pathname)}>
          Reload the app
        </button>
        {/* The app opens on the round being played, so if that is what fails, opening it again won't help. */}
        <button
          className="btn grey"
          onClick={() => {
            location.hash = 'settings/backup';
            this.setState({ error: null });
          }}
        >
          Go to Backup
        </button>
        <p className="hint">{this.state.error.message}</p>
      </main>
    );
  }
}
