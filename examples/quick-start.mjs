import { fileURLToPath } from 'node:url';
import { SynoraEngine } from '../dist/index.js';

const notesDirectory = fileURLToPath(new URL('./notes', import.meta.url));
const engine = new SynoraEngine();
await engine.build(notesDirectory);

console.log(
  'Notes:',
  engine.getNotes().map((note) => `${note.id} (${note.title})`),
);
console.log(
  'Edges:',
  engine.getEdges().map((edge) => `${edge.from} -> ${edge.to}`),
);
console.log('Problem links:', engine.getProblemLinks());
console.log('Shortest path:', engine.findShortestPath('Graph.md', 'Index.md'));
console.log('Isolated notes:', engine.getIsolatedNotes());
console.log('Cycle:', engine.findCycle());
