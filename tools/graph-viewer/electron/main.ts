import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  net,
  protocol,
  session,
  shell,
} from 'electron';
import { type NoteService, openVault } from '../note-service.js';
import type { UnsavedChoice, VaultAction, VaultOpenResult } from '../src/desktop-api.js';
import type { EntryDeleteResult, ExternalChange } from '../src/note-source.js';
import { latestRequest, type OpenRequest } from '../src/open-request.js';
import type { GraphSnapshot } from '../src/snapshot.js';
import { webgl2Status } from '../src/webgl-status.js';
import { defaultVaultDirectory, prepareNewVault } from '../vault-directory.js';
import { watchFolder } from '../vault-watch.js';
import {
  authorizedOpen,
  openGrants,
  openVaultCheck,
  permissionHandlers,
  viewMenu,
} from './hardening.js';
import {
  APP_ICON,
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
import {
  APP_SCHEME,
  CONTENT_SECURITY_POLICY,
  developmentUserData,
  directoryRequestHandler,
  duplicateRequestHandler,
  entryRequestHandlers,
  fileRequestHandlers,
  pathRequestHandler,
  graphRequestHandler,
  type IncompatibleLaunch,
  isOpenVaultRoot,
  type LaunchNotice,
  type LaunchRequest,
  launchRequest,
  noteRequestHandlers,
  RENDERER_ENTRY,
  rendererFile,
  rendererUrl,
  routeLaunch,
  secondInstanceRequest,
  singleInstanceData,
  vaultImageRequest,
  vaultRequestHandler,
  webgl2StatusRequestHandler,
} from './protocol.js';

const rendererRoot = join(__dirname, '..', 'desktop');
const preloadScript = join(__dirname, 'preload.cjs');
const appIcon = join(__dirname, APP_ICON);

const initialName = app.getName();
app.setName('synora');
const developmentProfile = developmentUserData({
  packaged: app.isPackaged,
  explicit: app.commandLine.hasSwitch('user-data-dir'),
  appData: app.getPath('appData'),
  userData: app.getPath('userData'),
  defaultNames: [initialName, app.getName()],
});
if (developmentProfile !== null) {
  app.setPath('userData', developmentProfile);
}
const launch = launchRequest(process.argv);
const primaryInstance = app.requestSingleInstanceLock(singleInstanceData(launch));
app.setAboutPanelOptions({ applicationName: 'synora', iconPath: appIcon });
const developmentUrl = app.isPackaged ? undefined : process.env['SYNORA_VIEWER_URL'];

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

async function serveRenderer(request: Request): Promise<Response> {
  const image = vaultImageRequest(request.url);
  if (image !== null) {
    const path = vault === null ? null : await vault.imageFile(image);
    return path === null
      ? new Response('Not found', { status: 404 })
      : net.fetch(pathToFileURL(path).toString());
  }
  const file = rendererFile(rendererRoot, request.url);
  if (file === null) {
    return new Response('Not found', { status: 404 });
  }
  const response = await net.fetch(pathToFileURL(file).toString());
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  return new Response(response.body, { status: response.status, headers });
}

let vault: NoteService | null = null;
let mainWindow: BrowserWindow | null = null;
let rendererReady = false;
const openRequests = latestRequest<OpenRequest>();
const deliveredDirectories = openGrants();

function deliverOpenRequest(request: OpenRequest): void {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    deliveredDirectories.grant(request.directory);
    mainWindow.webContents.send(OPEN_REQUEST_CHANNEL, request);
  }
}

function showLaunchNotice(notice: LaunchNotice): void {
  void app
    .whenReady()
    .then(() =>
      mainWindow !== null && !mainWindow.isDestroyed()
        ? dialog.showMessageBox(mainWindow, notice)
        : dialog.showMessageBox(notice),
    );
}

function handOff(request: LaunchRequest | IncompatibleLaunch): void {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }
  if (app.isReady()) {
    app.focus({ steal: true });
  }
  routeLaunch(request, {
    showNotice: showLaunchNotice,
    open: (next) =>
      openRequests.offer(next, mainWindow === null || !rendererReady, deliverOpenRequest),
  });
}

function isOpenVaultDirectory(directory: string): Promise<boolean> {
  return isOpenVaultRoot(vault?.root ?? null, directory);
}

function currentVault(): NoteService {
  if (vault === null) {
    throw new Error('No vault is open');
  }
  return vault;
}

let stopWatching: () => void = () => undefined;
let syncing: Promise<void> = Promise.resolve();

function watchVault(window: BrowserWindow): void {
  stopWatching();
  const watched = vault;
  if (watched === null) {
    stopWatching = () => undefined;
    return;
  }
  const notify = (change: ExternalChange) => {
    if (vault === watched && !window.isDestroyed()) {
      window.webContents.send(GRAPH_CHANGED_CHANNEL, change);
    }
  };
  stopWatching = watchFolder(
    watched.root,
    () => {
      syncing = syncing.then(async () => {
        if (vault !== watched) {
          return;
        }
        const change = await watched.syncExternal().catch(() => null);
        if (change !== null) {
          notify(change);
        }
      });
    },
    300,
    {
      excluded: watched.excluded,
      onError: (message) =>
        void watched
          .folders()
          .catch(() => [])
          .then((folders) =>
            notify({
              changes: { added: [], modified: [], deleted: [] },
              snapshot: watched.snapshot(),
              folders,
              message: `watching the vault stopped (${message}); trying again`,
            }),
          ),
    },
  );
}

function windowTitle(): string {
  if (process.platform === 'darwin') {
    return '';
  }
  return vault === null ? 'synora' : vault.snapshot().vaultName;
}

async function useVault(directory: string): Promise<GraphSnapshot> {
  const opened = await openVault(directory);
  vault = opened;
  const snapshot = opened.snapshot();
  process.stdout.write(
    `synora: ${snapshot.notes.length} notes, ${snapshot.edges.length} edges from ${directory}\n`,
  );
  return snapshot;
}

async function openChosen(
  window: BrowserWindow,
  choose: () => Promise<string | null>,
  prepare: (directory: string) => Promise<string | null>,
): Promise<VaultOpenResult> {
  const switching = vault !== null;
  const directory = await choose();
  if (directory === null) {
    return { ok: false, cancelled: true };
  }
  let message: string;
  try {
    const problem = await prepare(directory);
    if (problem === null) {
      const snapshot = await useVault(directory);
      window.setTitle(windowTitle());
      watchVault(window);
      return { ok: true, snapshot };
    }
    message = problem;
  } catch (error) {
    message = (error as Error).message;
  }
  if (switching) {
    await dialog.showMessageBox(window, {
      type: 'warning',
      message: 'The vault could not be opened.',
      detail: `${message}\nThe current vault stays open.`,
    });
  }
  return { ok: false, cancelled: false, message };
}

async function deleteEntry(window: BrowserWindow, path: string): Promise<EntryDeleteResult> {
  const service = currentVault();
  const target = await service.deletionTarget(path);
  if (!target.ok) {
    return target;
  }
  const name = path.slice(path.lastIndexOf('/') + 1);
  const options = {
    type: 'warning' as const,
    buttons: ['Move to Trash', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `Move "${name}" to the Trash?`,
    detail: target.folder
      ? `The folder and everything in it (${target.notes.length} ${target.notes.length === 1 ? 'note' : 'notes'}) will be moved to the Trash. Links to these notes stay as unresolved links.`
      : 'Links to this note stay as unresolved links.',
  };
  const { response } = await dialog.showMessageBox(window, options);
  if (response !== 0) {
    return { ok: false, cancelled: true };
  }
  try {
    await shell.trashItem(target.absolute);
  } catch (error) {
    return { ok: false, message: `Cannot move ${path} to the Trash: ${(error as Error).message}` };
  }
  return service.removed(target.notes);
}

async function confirmUnsaved(window: BrowserWindow): Promise<UnsavedChoice> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    buttons: ['Save', 'Discard', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    message: 'This note has unsaved changes.',
    detail: 'Save them before leaving this vault?',
  });
  return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel';
}

function vaultMenu(window: BrowserWindow): Menu {
  const send = (action: VaultAction) => () => window.webContents.send(MENU_ACTION_CHANNEL, action);
  const mac = process.platform === 'darwin';
  const appMenu: MenuItemConstructorOptions[] = mac ? [{ role: 'appMenu' }] : [];
  const template: MenuItemConstructorOptions[] = [
    ...appMenu,
    {
      label: 'File',
      submenu: [
        { label: 'Open Vault…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: 'Create New Vault…', accelerator: 'CmdOrCtrl+Shift+N', click: send('create') },
        { label: 'Close Vault', accelerator: 'CmdOrCtrl+Shift+W', click: send('close') },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    viewMenu(app.isPackaged),
    { role: 'windowMenu' },
  ];
  return Menu.buildFromTemplate(template);
}

async function chooseExistingVault(window: BrowserWindow): Promise<string | null> {
  const choice = await dialog.showOpenDialog(window, {
    title: 'Open vault',
    buttonLabel: 'Open',
    properties: ['openDirectory'],
  });
  return choice.canceled ? null : (choice.filePaths[0] ?? null);
}

async function chooseNewVault(window: BrowserWindow): Promise<string | null> {
  const choice = await dialog.showSaveDialog(window, {
    title: 'Create vault',
    buttonLabel: 'Create',
    nameFieldLabel: 'Vault name',
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  return choice.canceled || choice.filePath === undefined ? null : choice.filePath;
}

async function start(): Promise<void> {
  const directory = launch.directory;
  app.dock?.setIcon(appIcon);
  const permissions = permissionHandlers(developmentUrl);
  session.defaultSession.setPermissionRequestHandler(permissions.request);
  session.defaultSession.setPermissionCheckHandler(permissions.check);
  session.defaultSession.setDevicePermissionHandler(permissions.device);
  if (directory !== null) {
    await useVault(directory);
  }

  protocol.handle(APP_SCHEME, serveRenderer);
  const notes = noteRequestHandlers(
    {
      read: (id) => currentVault().read(id),
      save: (id, text, baseline) => currentVault().save(id, text, baseline),
    },
    developmentUrl,
  );
  ipcMain.handle(
    GET_GRAPH_CHANNEL,
    graphRequestHandler(() => vault?.snapshot() ?? null, developmentUrl),
  );
  ipcMain.handle(
    WEBGL2_STATUS_CHANNEL,
    webgl2StatusRequestHandler(() => webgl2Status(app.getGPUFeatureStatus()), developmentUrl),
  );
  ipcMain.handle(READ_NOTE_CHANNEL, notes.read);
  ipcMain.handle(SAVE_NOTE_CHANNEL, notes.save);
  const entries = entryRequestHandlers(
    {
      folders: () => currentVault().folders(),
      createNote: (folder, name) => currentVault().createNote(folder, name),
      createFolder: (parent, name) => currentVault().createFolder(parent, name),
    },
    developmentUrl,
  );
  ipcMain.handle(LIST_FOLDERS_CHANNEL, entries.folders);
  ipcMain.handle(
    DUPLICATE_NOTE_CHANNEL,
    duplicateRequestHandler(
      (id, folder) => currentVault().duplicateNote(id, folder),
      developmentUrl,
    ),
  );
  ipcMain.handle(CREATE_NOTE_CHANNEL, entries.createNote);
  ipcMain.handle(CREATE_FOLDER_CHANNEL, entries.createFolder);
  const files = fileRequestHandlers(
    { renameNote: (id, name) => currentVault().renameNote(id, name) },
    async (path) => {
      const absolute = await currentVault().revealPath(path);
      if (absolute !== null) {
        shell.showItemInFolder(absolute);
      }
    },
    developmentUrl,
  );
  ipcMain.handle(RENAME_NOTE_CHANNEL, files.rename);
  ipcMain.handle(REVEAL_CHANNEL, files.reveal);
  ipcMain.handle(
    LIST_LEFTOVERS_CHANNEL,
    vaultRequestHandler(async () => (vault === null ? [] : vault.leftovers()), developmentUrl),
  );
  ipcMain.handle(
    RECOVER_LEFTOVER_CHANNEL,
    pathRequestHandler((path) => currentVault().recoverLeftover(path), developmentUrl),
  );

  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    title: windowTitle(),
    icon: appIcon,
    backgroundColor: '#151419',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadScript,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = window;
  ipcMain.handle(
    START_NOTE_CHANNEL,
    vaultRequestHandler(async (): Promise<VaultOpenResult> => {
      if (vault !== null) throw new Error('A vault is already open');
      try {
        const opened = await openVault(await defaultVaultDirectory(app.getPath('documents')));
        const result = await opened.createUntitled();
        if (!result.ok) return { ok: false, cancelled: false, message: result.message };
        vault = opened;
        window.setTitle(windowTitle());
        watchVault(window);
        return { ok: true, snapshot: result.snapshot, note: result.note };
      } catch (error) {
        return { ok: false, cancelled: false, message: String(error) };
      }
    }, developmentUrl),
  );
  ipcMain.handle(
    OPEN_VAULT_CHANNEL,
    vaultRequestHandler(
      () =>
        openChosen(
          window,
          () => chooseExistingVault(window),
          async () => null,
        ),
      developmentUrl,
    ),
  );
  ipcMain.handle(
    OPEN_VAULT_AT_CHANNEL,
    directoryRequestHandler(
      authorizedOpen(deliveredDirectories, isOpenVaultDirectory, (target) =>
        openChosen(
          window,
          async () => target,
          async () => null,
        ),
      ),
      developmentUrl,
    ),
  );
  ipcMain.handle(
    IS_OPEN_VAULT_CHANNEL,
    directoryRequestHandler(
      openVaultCheck(deliveredDirectories, isOpenVaultDirectory),
      developmentUrl,
    ),
  );
  ipcMain.handle(
    CREATE_VAULT_CHANNEL,
    vaultRequestHandler(
      () => openChosen(window, () => chooseNewVault(window), prepareNewVault),
      developmentUrl,
    ),
  );
  ipcMain.handle(
    CLOSE_VAULT_CHANNEL,
    vaultRequestHandler(async () => {
      vault = null;
      watchVault(window);
      window.setTitle(windowTitle());
    }, developmentUrl),
  );
  ipcMain.handle(
    CONFIRM_UNSAVED_CHANNEL,
    vaultRequestHandler(() => confirmUnsaved(window), developmentUrl),
  );
  ipcMain.handle(
    DELETE_ENTRY_CHANNEL,
    pathRequestHandler(async (path) => {
      const result = await deleteEntry(window, path);
      if (!result.ok && !('cancelled' in result)) {
        await dialog.showMessageBox(window, {
          type: 'warning',
          message: 'The item could not be deleted.',
          detail: result.message,
        });
      }
      return result;
    }, developmentUrl),
  );
  Menu.setApplicationMenu(vaultMenu(window));
  watchVault(window);
  window.on('closed', () => {
    stopWatching();
    mainWindow = null;
    rendererReady = false;
  });
  window.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });
  window.webContents.on('did-finish-load', () => {
    rendererReady = true;
    openRequests.drain(deliverOpenRequest);
  });
  window.on('page-title-updated', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.on('will-redirect', (event) => event.preventDefault());
  window.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'question',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
      message: 'This note has unsaved changes.',
    });
    if (choice === 1) {
      event.preventDefault();
    }
  });
  window.webContents.on('did-fail-load', (_event, code, description, url) => {
    process.stderr.write(`Error: cannot load ${url} (${code} ${description})\n`);
  });
  window.webContents.on('console-message', (details) => {
    if (details.level === 'error') {
      process.stderr.write(`Renderer error: ${details.message}\n`);
    }
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    process.stderr.write(`Error: renderer stopped (${details.reason})\n`);
    app.exit(1);
  });
  await window.loadURL(
    rendererUrl(developmentUrl ?? RENDERER_ENTRY, directory === null ? null : launch.view),
  );
}

app.on('window-all-closed', () => app.quit());

if (!primaryInstance) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, _cwd, additionalData) =>
    handOff(secondInstanceRequest(argv, additionalData)),
  );
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      process.stderr.write(`Error: ${(error as Error).message}\n`);
      app.exit(1);
    });
}
