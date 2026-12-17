import { faFileCirclePlus, faFolderOpen, faFolderPlus } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useRef, useState } from 'react';
import logo from '../../../../assets/brand/logo.svg';
import type { VaultAction, VaultOpenResult } from '../desktop-api.js';
import type { GraphSnapshot } from '../snapshot.js';
import { Icon } from './Icon.js';

import type { NoteContent } from '../note-source.js';

interface WelcomeProps {
  onNewNote?: () => Promise<VaultOpenResult>;
  onOpenVault: () => Promise<VaultOpenResult>;
  onCreateVault: () => Promise<VaultOpenResult>;
  onOpened: (snapshot: GraphSnapshot, note?: NoteContent) => void;
  onMenuAction?: (listener: (action: VaultAction) => void) => () => void;
}

export function menuOpener(
  action: VaultAction,
  openVault: () => Promise<VaultOpenResult>,
  createVault: () => Promise<VaultOpenResult>,
): (() => Promise<VaultOpenResult>) | null {
  return action === 'open' ? openVault : action === 'create' ? createVault : null;
}

export function Welcome({
  onNewNote,
  onOpenVault,
  onCreateVault,
  onOpened,
  onMenuAction,
}: WelcomeProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const running = useRef(false);
  const run = (action: () => Promise<VaultOpenResult>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    action()
      .then(
        (result) => {
          setBusy(false);
          if (result.ok) {
            onOpened(result.snapshot, result.note);
          } else if (!result.cancelled) {
            setMessage(result.message);
          }
        },
        (error: unknown) => {
          setBusy(false);
          setMessage(String(error));
        },
      )
      .finally(() => {
        running.current = false;
      });
  };
  const latestRun = useRef(run);
  latestRun.current = run;

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        onNewNote &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'n'
      ) {
        event.preventDefault();
        if (!event.repeat) latestRun.current(onNewNote);
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [onNewNote]);

  useEffect(
    () =>
      onMenuAction?.((action) => {
        const open = menuOpener(action, onOpenVault, onCreateVault);
        if (open !== null) {
          latestRun.current(open);
        }
      }),
    [onMenuAction, onOpenVault, onCreateVault],
  );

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
        {onNewNote && (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() => run(onNewNote)}
          >
            <Icon icon={faFileCirclePlus} />
            <span>New note</span>
          </button>
        )}
        <button
          type="button"
          className={onNewNote ? 'button' : 'button primary'}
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
