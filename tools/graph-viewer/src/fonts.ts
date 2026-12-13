import { GRAPH_FONT_FACES } from './graph-style.js';

const FONT_WAIT_MS = 2000;

export function loadInterfaceFonts(): Promise<void> {
  if (typeof document === 'undefined' || document.fonts === undefined) {
    return Promise.resolve();
  }
  const loaded = Promise.all(GRAPH_FONT_FACES.map((face) => document.fonts.load(face))).then(
    () => undefined,
    () => undefined,
  );
  return Promise.race([loaded, new Promise<void>((resolve) => setTimeout(resolve, FONT_WAIT_MS))]);
}
