import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import { openVault } from '../note-service.js';
import { APP_ICON, GET_GRAPH_CHANNEL, READ_NOTE_CHANNEL, SAVE_NOTE_CHANNEL } from './ipc.js';
import {
  APP_SCHEME,
  CONTENT_SECURITY_POLICY,
  directoryArgument,
  graphRequestHandler,
  noteRequestHandlers,
  RENDERER_ENTRY,
  rendererFile,
} from './protocol.js';

const rendererRoot = join(__dirname, '..', 'desktop');
const preloadScript = join(__dirname, 'preload.cjs');
const appIcon = join(__dirname, APP_ICON);

// Set before the app is ready, so the default menu says «About / Hide / Quit Synora». An unpackaged Electron still
// shows «Electron» as the bold macOS menu title and as the Dock label: both come from Electron's own bundle.
app.setName('Synora');
app.setAboutPanelOptions({ applicationName: 'Synora', iconPath: appIcon });
const developmentUrl = process.env['SYNORA_VIEWER_URL'];

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

async function serveRenderer(request: Request): Promise<Response> {
  const file = rendererFile(rendererRoot, request.url);
  if (file === null) {
    return new Response('Not found', { status: 404 });
  }
  const response = await net.fetch(pathToFileURL(file).toString());
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  return new Response(response.body, { status: response.status, headers });
}

async function start(): Promise<void> {
  const directory = directoryArgument(process.argv);
  if (directory === null) {
    throw new Error('Missing notes directory: pass --dir <directory>');
  }
  app.dock?.setIcon(appIcon);
  const vault = await openVault(directory);
  const snapshot = vault.snapshot();
  process.stdout.write(
    `Synora: ${snapshot.notes.length} notes, ${snapshot.edges.length} edges from ${directory}\n`,
  );

  protocol.handle(APP_SCHEME, serveRenderer);
  const notes = noteRequestHandlers(vault, developmentUrl);
  ipcMain.handle(
    GET_GRAPH_CHANNEL,
    graphRequestHandler(() => vault.snapshot(), developmentUrl),
  );
  ipcMain.handle(READ_NOTE_CHANNEL, notes.read);
  ipcMain.handle(SAVE_NOTE_CHANNEL, notes.save);

  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    title: 'Synora',
    icon: appIcon,
    backgroundColor: '#151419',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadScript,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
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
  await window.loadURL(developmentUrl ?? RENDERER_ENTRY);
}

app.on('window-all-closed', () => app.quit());

app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    process.stderr.write(`Error: ${(error as Error).message}\n`);
    app.exit(1);
  });
