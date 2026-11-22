import { contextBridge, ipcRenderer } from 'electron';
import type { SynoraDesktopApi } from '../src/desktop-api.js';
import { GET_GRAPH_CHANNEL } from './ipc.js';

const api: SynoraDesktopApi = {
  getGraph: () => ipcRenderer.invoke(GET_GRAPH_CHANNEL),
};

contextBridge.exposeInMainWorld('synora', api);
