import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './desktop-api.js';
import { loadInterfaceFonts } from './fonts.js';
import './fonts.css';
import './styles.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

Promise.all([window.synora.getGraph(), loadInterfaceFonts()]).then(
  ([snapshot]) => {
    root.render(
      <StrictMode>
        <App snapshot={snapshot} source={window.synora} />
      </StrictMode>,
    );
  },
  (error: unknown) =>
    root.render(<p className="empty-state">Could not load the graph: {String(error)}</p>),
);
