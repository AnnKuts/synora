import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { SynoraDesktopApi, VaultAction } from '../src/desktop-api.js';
import type { ExternalChange } from '../src/note-source.js';
import { latestRequest, type OpenRequest, openRequestOf } from '../src/open-request.js';
import { webgl2StatusOf } from '../src/webgl-status.js';
import {
  CLOSE_VAULT_CHANNEL,
  CONFIRM_UNSAVED_CHANNEL,
  CREATE_FOLDER_CHANNEL,
  DUPLICATE_NOTE_CHANNEL,
  CREATE_NOTE_CHANNEL,
  CREATE_VAULT_CHANNEL,
  START_NOTE_CHANNEL,
  GET_GRAPH_CHANNEL,
  IS_OPEN_VAULT_CHANNEL,
  LIST_FOLDERS_CHANNEL,
  MENU_ACTION_CHANNEL,
  OPEN_REQUEST_CHANNEL,
  OPEN_VAULT_AT_CHANNEL,
  OPEN_VAULT_CHANNEL,
  READ_NOTE_CHANNEL,
  RENAME_NOTE_CHANNEL,
  REVEAL_CHANNEL,
  DELETE_ENTRY_CHANNEL,
  GRAPH_CHANGED_CHANNEL,
  LIST_LEFTOVERS_CHANNEL,
  RECOVER_LEFTOVER_CHANNEL,
  SAVE_NOTE_CHANNEL,
  WEBGL2_STATUS_CHANNEL,
} from './ipc.js';

const MENU_ACTIONS = new Set<unknown>(['open', 'create', 'close']);

const openRequests = latestRequest<OpenRequest>();
let openListener: ((request: OpenRequest) => void) | null = null;
const deliverOpen = (request: OpenRequest) => openListener?.(request);
ipcRenderer.on(OPEN_REQUEST_CHANNEL, (_event: IpcRendererEvent, value: unknown) => {
  const request = openRequestOf(value);
  if (request !== null) {
    openRequests.offer(request, openListener === null, deliverOpen);
  }
});

const api: SynoraDesktopApi = {
  startNote: () => ipcRenderer.invoke(START_NOTE_CHANNEL),
  getGraph: () => ipcRenderer.invoke(GET_GRAPH_CHANNEL),
  webgl2Status: async () => webgl2StatusOf(await ipcRenderer.invoke(WEBGL2_STATUS_CHANNEL)),
  readNote: (id) => ipcRenderer.invoke(READ_NOTE_CHANNEL, id),
  saveNote: (id, text, baseline) => ipcRenderer.invoke(SAVE_NOTE_CHANNEL, id, text, baseline),
  openVault: () => ipcRenderer.invoke(OPEN_VAULT_CHANNEL),
  openVaultAt: (directory) => ipcRenderer.invoke(OPEN_VAULT_AT_CHANNEL, directory),
  isOpenVault: (directory) => ipcRenderer.invoke(IS_OPEN_VAULT_CHANNEL, directory),
  onOpenRequest: (listener) => {
    openListener = listener;
    queueMicrotask(() => {
      if (openListener !== null) {
        openRequests.drain(deliverOpen);
      }
    });
    return () => {
      if (openListener === listener) {
        openListener = null;
      }
    };
  },
  createVault: () => ipcRenderer.invoke(CREATE_VAULT_CHANNEL),
  closeVault: () => ipcRenderer.invoke(CLOSE_VAULT_CHANNEL),
  confirmUnsaved: () => ipcRenderer.invoke(CONFIRM_UNSAVED_CHANNEL),
  onMenuAction: (listener) => {
    const forward = (_event: IpcRendererEvent, action: unknown) => {
      if (MENU_ACTIONS.has(action)) {
        listener(action as VaultAction);
      }
    };
    ipcRenderer.on(MENU_ACTION_CHANNEL, forward);
    return () => {
      ipcRenderer.removeListener(MENU_ACTION_CHANNEL, forward);
    };
  },
  onGraphChanged: (listener) => {
    const forward = (_event: IpcRendererEvent, change: ExternalChange) => listener(change);
    ipcRenderer.on(GRAPH_CHANGED_CHANNEL, forward);
    return () => {
      ipcRenderer.removeListener(GRAPH_CHANGED_CHANNEL, forward);
    };
  },
  listFolders: () => ipcRenderer.invoke(LIST_FOLDERS_CHANNEL),
  duplicateNote: (id, folder) =>
    folder === undefined
      ? ipcRenderer.invoke(DUPLICATE_NOTE_CHANNEL, id)
      : ipcRenderer.invoke(DUPLICATE_NOTE_CHANNEL, id, folder),
  createNote: (folder, name) => ipcRenderer.invoke(CREATE_NOTE_CHANNEL, folder, name),
  createFolder: (parent, name) => ipcRenderer.invoke(CREATE_FOLDER_CHANNEL, parent, name),
  renameNote: (id, name) => ipcRenderer.invoke(RENAME_NOTE_CHANNEL, id, name),
  revealPath: (path) => ipcRenderer.invoke(REVEAL_CHANNEL, path),
  deleteEntry: (path) => ipcRenderer.invoke(DELETE_ENTRY_CHANNEL, path),
  listLeftovers: () => ipcRenderer.invoke(LIST_LEFTOVERS_CHANNEL),
  recoverLeftover: (path) => ipcRenderer.invoke(RECOVER_LEFTOVER_CHANNEL, path),
};

contextBridge.exposeInMainWorld('synora', api);
