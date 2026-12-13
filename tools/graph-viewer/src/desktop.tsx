import { StrictMode, useEffect, useRef, useState } from 'react';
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
  snapshot: GraphSnapshot;
  generation: number;
}

function Desktop({ initial }: { initial: GraphSnapshot | null }) {
  const generation = useRef(0);
  const [vault, setVault] = useState<OpenVault | null>(
    initial === null ? null : { snapshot: initial, generation: 0 },
  );
  const show = (snapshot: GraphSnapshot | null) => {
    generation.current += 1;
    setVault(snapshot === null ? null : { snapshot, generation: generation.current });
  };
  const welcome = vault === null;

  useEffect(() => {
    if (!welcome) {
      return undefined;
    }
    return window.synora.onMenuAction((action) => {
      const open =
        action === 'open'
          ? window.synora.openVault
          : action === 'create'
            ? window.synora.createVault
            : null;
      open?.().then((result) => {
        if (result.ok) {
          show(result.snapshot);
        }
      });
    });
  }, [welcome]);

  if (vault === null) {
    return (
      <Welcome
        onOpenVault={() => window.synora.openVault()}
        onCreateVault={() => window.synora.createVault()}
        onOpened={show}
      />
    );
  }
  return (
    <App
      key={vault.generation}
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
