import { useMemo, useState } from 'react';
import { GraphCanvas } from './components/GraphCanvas.js';
import { NoteDetails } from './components/NoteDetails.js';
import { Toolbar } from './components/Toolbar.js';
import type { GraphSnapshot } from './snapshot.js';

export function App({ snapshot }: { snapshot: GraphSnapshot }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const notesById = useMemo(
    () => new Map(snapshot.notes.map((note) => [note.id, note])),
    [snapshot],
  );
  const isEmpty = snapshot.notes.length === 0;

  return (
    <div className="app">
      <Toolbar
        vaultName={snapshot.vaultName}
        noteCount={snapshot.notes.length}
        edgeCount={snapshot.edges.length}
        canFit={!isEmpty}
        onFit={() => setFitRequest((count) => count + 1)}
      />
      <main className="workspace">
        {isEmpty ? (
          <p className="empty-state">This vault has no Markdown notes.</p>
        ) : (
          <GraphCanvas
            notes={snapshot.notes}
            edges={snapshot.edges}
            selectedId={selectedId}
            onSelect={setSelectedId}
            fitRequest={fitRequest}
          />
        )}
        <NoteDetails
          note={selectedId === null ? null : (notesById.get(selectedId) ?? null)}
          notesById={notesById}
          onSelect={setSelectedId}
        />
      </main>
    </div>
  );
}
