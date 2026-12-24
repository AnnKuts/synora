import { faFolderOpen, faFolderPlus } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useRef, useState } from 'react';
import logo from '../../../../assets/brand/logo.svg';
import type { VaultAction, VaultOpenResult } from '../desktop-api.js';
import type { GraphSnapshot } from '../snapshot.js';
import type { NoteContent } from '../note-source.js';
import { type LaunchView, latestRequest, type OpenRequest } from '../open-request.js';
import { Icon } from './Icon.js';

interface WelcomeProps {
  onOpenVault: () => Promise<VaultOpenResult>;
  onCreateVault: () => Promise<VaultOpenResult>;
  onOpened: (snapshot: GraphSnapshot, note?: NoteContent, view?: LaunchView | null) => void;
  onMenuAction?: (listener: (action: VaultAction) => void) => () => void;
  onOpenVaultAt?: (directory: string) => Promise<VaultOpenResult>;
  onOpenRequest?: (listener: (request: OpenRequest) => void) => () => void;
}

export function menuOpener(
  action: VaultAction,
  openVault: () => Promise<VaultOpenResult>,
  createVault: () => Promise<VaultOpenResult>,
): (() => Promise<VaultOpenResult>) | null {
  return action === 'open' ? openVault : action === 'create' ? createVault : null;
}

export function Welcome({
  onOpenVault,
  onCreateVault,
  onOpened,
  onMenuAction,
  onOpenVaultAt,
  onOpenRequest,
}: WelcomeProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [openRequests] = useState(() => latestRequest<OpenRequest>());

  const running = useRef(false);
  const openRequested = (request: OpenRequest) => {
    if (onOpenVaultAt !== undefined) {
      latestRun.current(() => onOpenVaultAt(request.directory), request.view);
    }
  };
  const latestOpenRequest = useRef(openRequested);
  latestOpenRequest.current = openRequested;
  const run = (action: () => Promise<VaultOpenResult>, view: LaunchView | null = null) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    action()
      .then(
        (result) => {
          setBusy(false);
          if (result.ok) {
            onOpened(result.snapshot, result.note, view);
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
        openRequests.drain((request) => latestOpenRequest.current(request));
      });
  };
  const latestRun = useRef(run);
  latestRun.current = run;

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

  useEffect(
    () =>
      onOpenRequest?.((request) =>
        openRequests.offer(request, running.current, (next) => latestOpenRequest.current(next)),
      ),
    [onOpenRequest, openRequests],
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
