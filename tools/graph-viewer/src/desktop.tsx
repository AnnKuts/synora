import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { Welcome } from './components/Welcome.js';
import './desktop-api.js';
import { loadInterfaceFonts } from './fonts.js';
import './fonts.css';
import type { GraphSnapshot } from './snapshot.js';
import './styles.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

function showWorkspace(snapshot: GraphSnapshot): void {
  root.render(
    <StrictMode>
      <App snapshot={snapshot} source={window.synora} />
    </StrictMode>,
  );
}

Promise.all([window.synora.getGraph(), loadInterfaceFonts()]).then(
  ([snapshot]) => {
    if (snapshot !== null) {
      showWorkspace(snapshot);
      return;
    }
    root.render(
      <StrictMode>
        <Welcome
          onOpenVault={() => window.synora.openVault()}
          onCreateVault={() => window.synora.createVault()}
          onOpened={showWorkspace}
        />
      </StrictMode>,
    );
  },
  (error: unknown) =>
    root.render(<p className="empty-state">Could not load the graph: {String(error)}</p>),
);
