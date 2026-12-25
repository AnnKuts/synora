import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { Welcome } from './components/Welcome.js';
import type { NoteContent } from './note-source.js';
import { type LaunchView, startupView, withoutView } from './open-request.js';
import { loadInterfaceFonts } from './fonts.js';
import './fonts.css';
import type { GraphSnapshot } from './snapshot.js';
import './styles.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

interface OpenVault {
  note?: NoteContent | undefined;
  snapshot: GraphSnapshot;
  generation: number;
  view: LaunchView | null;
}

function Desktop({
  initial,
  initialView,
}: {
  initial: GraphSnapshot | null;
  initialView: LaunchView | null;
}) {
  const generation = useRef(0);
  const [vault, setVault] = useState<OpenVault | null>(
    initial === null ? null : { snapshot: initial, generation: 0, view: initialView },
  );
  const show = (
    snapshot: GraphSnapshot | null,
    note?: OpenVault['note'],
    view: LaunchView | null = null,
  ) => {
    generation.current += 1;
    setVault(snapshot === null ? null : { snapshot, note, generation: generation.current, view });
  };
  if (vault === null) {
    return (
      <Welcome
        onOpenVault={window.synora.openVault}
        onCreateVault={window.synora.createVault}
        onOpened={show}
        onMenuAction={window.synora.onMenuAction}
        onOpenVaultAt={window.synora.openVaultAt}
        onOpenRequest={window.synora.onOpenRequest}
      />
    );
  }
  return (
    <App
      key={vault.generation}
      initialNote={vault.note}
      requestedView={vault.view}
      snapshot={vault.snapshot}
      source={window.synora}
      webgl2Status={window.synora.webgl2Status}
      vault={{
        controls: window.synora,
        onChange: (snapshot, view) => show(snapshot, undefined, view ?? null),
      }}
    />
  );
}

const initialView = startupView(window.location.search);
if (initialView !== null) {
  window.history.replaceState(window.history.state, '', withoutView(window.location.href));
}

Promise.all([window.synora.getGraph(), loadInterfaceFonts()]).then(
  ([snapshot]) =>
    root.render(
      <StrictMode>
        <Desktop initial={snapshot} initialView={initialView} />
      </StrictMode>,
    ),
  (error: unknown) =>
    root.render(<p className="empty-state">Could not load the graph: {String(error)}</p>),
);
