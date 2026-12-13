import { contextBridge, ipcRenderer } from 'electron';
import type { SynoraDesktopApi } from '../src/desktop-api.js';
import {
  CREATE_FOLDER_CHANNEL,
  CREATE_NOTE_CHANNEL,
  CREATE_VAULT_CHANNEL,
  GET_GRAPH_CHANNEL,
  LIST_FOLDERS_CHANNEL,
  OPEN_VAULT_CHANNEL,
  READ_NOTE_CHANNEL,
  SAVE_NOTE_CHANNEL,
} from './ipc.js';

const api: SynoraDesktopApi = {
  getGraph: () => ipcRenderer.invoke(GET_GRAPH_CHANNEL),
  readNote: (id) => ipcRenderer.invoke(READ_NOTE_CHANNEL, id),
  saveNote: (id, text, baseline) => ipcRenderer.invoke(SAVE_NOTE_CHANNEL, id, text, baseline),
  openVault: () => ipcRenderer.invoke(OPEN_VAULT_CHANNEL),
  createVault: () => ipcRenderer.invoke(CREATE_VAULT_CHANNEL),
  listFolders: () => ipcRenderer.invoke(LIST_FOLDERS_CHANNEL),
  createNote: (folder, name) => ipcRenderer.invoke(CREATE_NOTE_CHANNEL, folder, name),
  createFolder: (parent, name) => ipcRenderer.invoke(CREATE_FOLDER_CHANNEL, parent, name),
};

contextBridge.exposeInMainWorld('synora', api);
