import { Component, type ReactNode } from 'react';

/** Last resort if a screen fails: say what happened and offer the way back. If the app never got as far as a screen, `rescue.ts` has the rest. */
export class Safety extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    if (!window.rescue.isUp()) window.rescue.show(error.message);
  }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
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
        <button className="btn grey" onClick={() => window.rescue.show(error.message)}>
          It keeps happening
        </button>
        <p className="hint">{error.message}</p>
      </main>
    );
  }
}
