import { GRAPH_FONT_FACES } from './graph-style.js';

const FONT_WAIT_MS = 2000;

/**
 * Loads the IBM Plex faces that the graph canvas draws with. CSS fonts load lazily, only once some text needs them;
 * canvas text does not trigger that, so without this the first labels are drawn in a fallback font. The wait is
 * bounded, so a missing font never blocks the app.
 */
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
