import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import snapshot from 'virtual:synora-graph';
import { App } from './App.js';
import { NOTE_ENDPOINT, type NoteReadResult, type NoteSource } from './note-source.js';
import './styles.css';

const source: NoteSource = {
  readNote: async (id) => {
    const response = await fetch(`${NOTE_ENDPOINT}?id=${encodeURIComponent(id)}`);
    return (await response.json()) as NoteReadResult;
  },
};

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App snapshot={snapshot} source={source} />
  </StrictMode>,
);
