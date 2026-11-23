import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import snapshot from 'virtual:synora-graph';
import { App } from './App.js';
import './styles.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App snapshot={snapshot} />
  </StrictMode>,
);
