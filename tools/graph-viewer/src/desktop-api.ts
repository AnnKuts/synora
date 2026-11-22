import type { GraphSnapshot } from './snapshot.js';

export interface SynoraDesktopApi {
  getGraph(): Promise<GraphSnapshot>;
}

declare global {
  interface Window {
    synora: SynoraDesktopApi;
  }
}
