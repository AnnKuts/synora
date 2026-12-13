import type { Plugin } from 'vite';
import { type NoteService, openVault } from './note-service.js';
import { NOTE_ENDPOINT } from './src/note-source.js';
import type { GraphSnapshot } from './src/snapshot.js';

const MODULE_ID = 'virtual:synora-graph';
const RESOLVED_ID = `\0${MODULE_ID}`;

export async function loadSnapshot(directory: string): Promise<GraphSnapshot> {
  return (await openVault(directory)).snapshot();
}

export function synoraGraph(directory: string): Plugin {
  let vault: Promise<NoteService> | undefined;
  const open = () => (vault ??= openVault(directory));
  return {
    name: 'synora-graph',
    async buildStart() {
      await open();
    },
    configureServer(server) {
      server.middlewares.use(NOTE_ENDPOINT, (request, response) => {
        if (request.method !== 'GET') {
          response.statusCode = 405;
          response.end();
          return;
        }
        const id = new URL(request.url ?? '', 'http://localhost').searchParams.get('id') ?? '';
        open()
          .then((service) => service.read(id))
          .catch((error: unknown) => ({ ok: false, message: (error as Error).message }))
          .then((result) => {
            response.setHeader('Content-Type', 'application/json');
            response.end(JSON.stringify(result));
          });
      });
    },
    resolveId(source) {
      return source === MODULE_ID ? RESOLVED_ID : null;
    },
    async load(id) {
      if (id !== RESOLVED_ID) {
        return null;
      }
      const { vaultId: _local, ...published } = (await open()).snapshot();
      return `export default ${JSON.stringify(published)};`;
    },
  };
}
