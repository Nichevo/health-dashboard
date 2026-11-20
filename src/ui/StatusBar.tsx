import { BUSY, useApp } from '../state';
import { IconRefresh } from './icons';

/** Sign-in prompt, sync state and errors, shown at the top of each page. */
export function StatusBar() {
  const { signedIn, loading, error, pending, model, signIn, refresh } = useApp();
  const age = model ? Math.round((Date.now() - model.snapshot.loadedAt) / 60000) : null;
  return (
    <div class="stack" style={{ gap: '8px' }}>
      {!signedIn && (
        <div class="banner between">
          <span>{model ? 'Showing the copy saved on this device.' : 'Sign in to load your sheet.'}</span>
          <button class="btn primary" onClick={signIn}>Sign in</button>
        </div>
      )}
      {error === BUSY ? <div class="banner">{BUSY}</div> : error && <div class="alert" role="alert"><b>Couldn't reach your sheet</b><p>{error}</p></div>}
      {pending > 0 && <div class="banner">{pending} log {pending === 1 ? 'entry is' : 'entries are'} saved on this device and will sync when you're back online.</div>}
      {signedIn && (
        <div class="between small muted">
          <span>{loading ? 'Updating from your sheet…' : age != null ? `Updated ${age < 1 ? 'just now' : `${age} min ago`}` : ''}</span>
          <button class="btn" style={{ minHeight: '36px', padding: '0 10px' }} onClick={refresh} disabled={loading} aria-label="Refresh from sheet">
            <IconRefresh />
          </button>
        </div>
      )}
    </div>
  );
}
