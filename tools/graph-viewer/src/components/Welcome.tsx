import { faFolderOpen, faFolderPlus } from '@fortawesome/free-solid-svg-icons';
import { useState } from 'react';
import logo from '../../../../assets/brand/logo.svg';
import type { VaultOpenResult } from '../desktop-api.js';
import type { GraphSnapshot } from '../snapshot.js';
import { Icon } from './Icon.js';

interface WelcomeProps {
  onOpenVault: () => Promise<VaultOpenResult>;
  onCreateVault: () => Promise<VaultOpenResult>;
  onOpened: (snapshot: GraphSnapshot) => void;
}

export function Welcome({ onOpenVault, onCreateVault, onOpened }: WelcomeProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = (action: () => Promise<VaultOpenResult>) => {
    setBusy(true);
    setMessage(null);
    action().then(
      (result) => {
        setBusy(false);
        if (result.ok) {
          onOpened(result.snapshot);
        } else if (!result.cancelled) {
          setMessage(result.message);
        }
      },
      (error: unknown) => {
        setBusy(false);
        setMessage(String(error));
      },
    );
  };

  return (
    <main className="welcome" aria-label="Welcome">
      <div className="welcome-intro">
        <span className="brand">
          <span className="brand-mark">
            <img src={logo} alt="" />
          </span>
          <span className="brand-name">synora</span>
        </span>
        <p className="welcome-tagline">Your knowledge, connected.</p>
      </div>
      <div className="welcome-actions">
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => run(onOpenVault)}
        >
          <Icon icon={faFolderOpen} />
          <span>Open existing vault</span>
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => run(onCreateVault)}>
          <Icon icon={faFolderPlus} />
          <span>Create new vault</span>
        </button>
      </div>
      {message !== null && (
        <p className="welcome-error" role="alert">
          {message}
        </p>
      )}
    </main>
  );
}
