import { basename, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { SynoraEngine } from '../../src/index.js';
import { createSnapshot, type GraphSnapshot } from './src/snapshot.js';

const MODULE_ID = 'virtual:synora-graph';
const RESOLVED_ID = `\0${MODULE_ID}`;

export async function loadSnapshot(directory: string): Promise<GraphSnapshot> {
  const root = resolve(directory);
  const engine = new SynoraEngine();
  await engine.build(root);
  return createSnapshot(engine, basename(root));
}

export function synoraGraph(directory: string): Plugin {
  let snapshot: GraphSnapshot | undefined;
  return {
    name: 'synora-graph',
    async buildStart() {
      snapshot = await loadSnapshot(directory);
    },
    resolveId(source) {
      return source === MODULE_ID ? RESOLVED_ID : null;
    },
    async load(id) {
      if (id !== RESOLVED_ID) {
        return null;
      }
      snapshot ??= await loadSnapshot(directory);
      return `export default ${JSON.stringify(snapshot)};`;
    },
  };
}
