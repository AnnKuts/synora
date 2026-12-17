import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { Welcome } from './components/Welcome.js';
import './desktop-api.js';
import { loadInterfaceFonts } from './fonts.js';
import './fonts.css';
import type { GraphSnapshot } from './snapshot.js';
import './styles.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

interface OpenVault {
  note?: import('./note-source.js').NoteContent | undefined;
  snapshot: GraphSnapshot;
  generation: number;
}

function Desktop({ initial }: { initial: GraphSnapshot | null }) {
  const generation = useRef(0);
  const [vault, setVault] = useState<OpenVault | null>(
    initial === null ? null : { snapshot: initial, generation: 0 },
  );
  const show = (snapshot: GraphSnapshot | null, note?: OpenVault['note']) => {
    generation.current += 1;
    setVault(snapshot === null ? null : { snapshot, note, generation: generation.current });
  };
  if (vault === null) {
    return (
      <Welcome
        onNewNote={window.synora.startNote}
        onOpenVault={window.synora.openVault}
        onCreateVault={window.synora.createVault}
        onOpened={show}
        onMenuAction={window.synora.onMenuAction}
      />
    );
  }
  return (
    <App
      key={vault.generation}
      initialNote={vault.note}
      snapshot={vault.snapshot}
      source={window.synora}
      vault={{ controls: window.synora, onChange: show }}
    />
  );
}

Promise.all([window.synora.getGraph(), loadInterfaceFonts()]).then(
  ([snapshot]) =>
    root.render(
      <StrictMode>
        <Desktop initial={snapshot} />
      </StrictMode>,
    ),
  (error: unknown) =>
    root.render(<p className="empty-state">Could not load the graph: {String(error)}</p>),
);
