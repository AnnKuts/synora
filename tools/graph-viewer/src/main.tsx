import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import snapshot from 'virtual:synora-graph';
import { App } from './App.js';
import { loadInterfaceFonts } from './fonts.js';
import { NOTE_ENDPOINT, type NoteReadResult, type NoteSource } from './note-source.js';
import './fonts.css';
import './styles.css';

const source: NoteSource = {
  readNote: async (id) => {
    const response = await fetch(`${NOTE_ENDPOINT}?id=${encodeURIComponent(id)}`);
    return (await response.json()) as NoteReadResult;
  },
};

void loadInterfaceFonts().then(() =>
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App snapshot={snapshot} source={source} />
    </StrictMode>,
  ),
);
