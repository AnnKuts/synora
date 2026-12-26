const { app, dialog, shell } = require('electron');
const fs = require('node:fs');
const { join } = require('node:path');

const CONTENT = { width: 1280, height: 800 };
const OUTPUT = { width: 1600, height: 1000 };
const EXPECTED_SCALE = 2;
const NEUTRAL_POINTER = { x: 420, y: 30 };
const ORBIT_PIXELS = 90;
const ZOOM_STEPS = 3;
const TIMEOUT_MS = 180_000;

const settings = {
  main: process.env.SYNORA_SHOTS_MAIN,
  out: process.env.SYNORA_SHOTS_OUT,
  home: process.env.SYNORA_SHOTS_HOME,
  scene: process.env.SYNORA_SHOTS_SCENE,
  only: (process.env.SYNORA_SHOTS_ONLY ?? '').split(',').filter(Boolean),
};
for (const [name, value] of Object.entries(settings)) {
  if (value === undefined) {
    console.error(`Start the capture with npm run screenshots (${name} is missing)`);
    process.exit(2);
  }
}
if (!app.commandLine.hasSwitch('user-data-dir')) {
  console.error('Refusing to start without an isolated --user-data-dir');
  process.exit(2);
}

app.commandLine.appendSwitch('force-device-scale-factor', String(EXPECTED_SCALE));
app.commandLine.appendSwitch('use-mock-keychain');
app.setPath('documents', settings.home);
app.setPath('desktop', settings.home);
app.setPath('downloads', settings.home);
delete process.env.SYNORA_VIEWER_URL;
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => ({ canceled: true });
dialog.showMessageBox = async () => ({ response: 0 });
shell.openExternal = async () => {};
shell.openPath = async () => 'disabled during capture';
shell.trashItem = async () => {};

const HUBS = [
  ['Graphs', 'Graphs/Graph Theory.md', 0, 0, 0],
  ['Algorithms', 'Algorithms/Algorithms.md', -270, -140, 45],
  ['Data Structures', 'Data Structures/Data Structures.md', 0, -215, -40],
  ['Networks', 'Networks/Networks.md', 270, -140, -55],
  ['Databases', 'Databases/Databases.md', 270, 150, 35],
  ['Systems', 'Systems/Operating Systems.md', 0, 225, 20],
];
const LOOSE_NOTES = [['Start Here.md', -270, 150, 'Algorithms']];
const COLLAPSED_FOLDERS = ['Data Structures', 'Databases', 'Networks', 'Systems'];

function seededLayout(noteIds) {
  const flat = {};
  const folderOf = {};
  for (const [folder, hub, cx, cy] of HUBS) {
    const wide = folder === 'Graphs';
    const rx = wide ? 120 : 95;
    const ry = wide ? 82 : 62;
    const turn = wide ? 0.3 : 0;
    const members = noteIds.filter((id) => id.startsWith(folder + '/') && id !== hub).sort();
    flat[hub] = [cx, cy];
    folderOf[hub] = folder;
    members.forEach((id, i) => {
      const angle = (2 * Math.PI * i) / members.length - Math.PI / 2 + turn;
      flat[id] = [Math.round(cx + rx * Math.cos(angle)), Math.round(cy + ry * Math.sin(angle))];
      folderOf[id] = folder;
    });
  }
  for (const [id, x, y, folder] of LOOSE_NOTES) {
    flat[id] = [x, y];
    folderOf[id] = folder;
  }
  const depth = Object.fromEntries(HUBS.map(([folder, , , , z]) => [folder, z]));
  const deep = {};
  Object.entries(flat).forEach(([id, [x, y]], i) => {
    deep[id] = [x * 0.4, -y * 0.4, depth[folderOf[id]] + ((i % 3) - 1) * 18];
  });
  return { flat, deep };
}

const HELPERS = `
  const one = (s) => document.querySelector(s);
  const all = (s) => Array.from(document.querySelectorAll(s));
  const button = (text) => all('button').find((b) => b.textContent.trim() === text);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, what) => {
    const end = performance.now() + 15000;
    while (!fn()) {
      if (performance.now() > end) throw Error('Waiting for ' + what);
      await pause(30);
    }
  };
  const row = (id) => one('.tree-row[title="' + id + '"]');
  const collapse = async (folders) => {
    for (const f of folders) {
      const el = row(f);
      if (el && el.getAttribute('aria-expanded') === 'true') { el.click(); await pause(80); }
    }
  };
  const showNote = async (id) => {
    row(id).click();
    await until(() => one('.note-path')?.textContent === id && one('.markdown'), id);
  };
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function inPage(window, body) {
  return window.webContents.executeJavaScript(`(async () => { ${HELPERS} ${body} })()`);
}

function reload(window) {
  return new Promise((resolve) => {
    window.webContents.once('did-finish-load', resolve);
    window.webContents.reload();
  });
}

async function drag(window, from, dx, dy) {
  const steps = 12;
  const input = window.webContents;
  input.sendInputEvent({ type: 'mouseDown', ...from, button: 'left', clickCount: 1 });
  for (let i = 1; i <= steps; i += 1) {
    const point = { x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps };
    input.sendInputEvent({ type: 'mouseMove', ...point, button: 'left' });
    await sleep(30);
  }
  input.sendInputEvent({
    type: 'mouseUp',
    x: from.x + dx,
    y: from.y + dy,
    button: 'left',
    clickCount: 1,
  });
  await sleep(600);
}

async function zoom(window, at, steps) {
  for (let i = 0; i < steps; i += 1) {
    window.webContents.sendInputEvent({
      type: 'mouseWheel',
      ...at,
      deltaX: 0,
      deltaY: 120,
      canScroll: true,
    });
    await sleep(120);
  }
}

const written = [];

async function shot(window, name) {
  if (settings.only.length > 0 && !settings.only.includes(name)) return;
  window.webContents.sendInputEvent({ type: 'mouseMove', ...NEUTRAL_POINTER });
  await sleep(250);
  const image = await window.webContents.capturePage();
  const size = image.getSize();
  if (
    size.width !== CONTENT.width * EXPECTED_SCALE ||
    size.height !== CONTENT.height * EXPECTED_SCALE
  ) {
    throw new Error(
      `${name}: captured ${size.width}x${size.height}, expected scale ${EXPECTED_SCALE}`,
    );
  }
  const scaled = image.resize({ ...OUTPUT, quality: 'best' });
  fs.writeFileSync(join(settings.out, `${name}.png`), scaled.toPNG());
  written.push(name);
  console.log(`captured ${name}.png ${OUTPUT.width}x${OUTPUT.height}`);
}

async function welcomeScene(window) {
  await inPage(window, `await until(() => one('.welcome'), 'welcome screen'); await pause(400);`);
  await shot(window, 'desktop-welcome');
}

async function vaultScene(window) {
  const graph = await inPage(
    window,
    `await until(() => one('.files'), 'file tree');
     const snap = await window.synora.getGraph();
     return { vaultId: snap.vaultId, ids: snap.notes.map((n) => n.id) };`,
  );
  const { flat, deep } = seededLayout(graph.ids);
  const missing = graph.ids.filter((id) => flat[id] === undefined);
  if (missing.length > 0) throw new Error(`No seeded position for ${missing.join(', ')}`);
  await inPage(
    window,
    `localStorage.setItem(${JSON.stringify(`synora.positions.v1.2d:${graph.vaultId}`)},
       ${JSON.stringify(JSON.stringify({ positions: flat }))});
     localStorage.setItem(${JSON.stringify(`synora.positions.v1.3d:${graph.vaultId}`)},
       ${JSON.stringify(JSON.stringify({ positions: deep, pinned: [] }))});`,
  );
  await reload(window);
  const collapsed = JSON.stringify(COLLAPSED_FOLDERS);

  await inPage(
    window,
    `await until(() => one('.files'), 'file tree');
     await collapse(${collapsed});
     button('Split').click(); await pause(200);
     await showNote('Graphs/Graph Theory.md'); await pause(1800);`,
  );
  await shot(window, 'desktop-split-view');

  await inPage(
    window,
    `button('Notes').click(); await pause(200);
     await showNote('Algorithms/Dijkstra.md'); await pause(400);
     row('Algorithms/Dijkstra.md').dispatchEvent(new MouseEvent('contextmenu',
       { bubbles: true, cancelable: true, clientX: 140, clientY: 196 }));
     await until(() => one('.context-menu'), 'context menu'); await pause(300);`,
  );
  await shot(window, 'desktop-file-explorer');

  await inPage(
    window,
    `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
     one('.markdown').click(); await pause(200);
     button('Split').click(); await pause(200);
     row('Graphs/Graph Theory.md').click();
     await until(() => one('.note-path')?.textContent === 'Graphs/Graph Theory.md', 'Graph Theory'); await pause(300);
     button('Graph').click(); await pause(600);
     one('[aria-label="Collapse the sidebar"]').click(); await pause(800);
     one('[aria-label="Fit the graph to the view"]').click(); await pause(800);`,
  );
  await shot(window, 'desktop-graph-2d');

  await inPage(
    window,
    `if (button('3D').disabled) throw Error('3D view unavailable: ' + button('3D').title);
     button('3D').click();
     await until(() => one('.graph-canvas-3d canvas'), '3D canvas'); await pause(4500);
     one('[aria-label="Fit the graph to the view"]').click(); await pause(1500);`,
  );
  await drag(window, { x: 1200, y: 760 }, ORBIT_PIXELS, -ORBIT_PIXELS / 3);
  await zoom(window, { x: 700, y: 470 }, ZOOM_STEPS);
  await sleep(1200);
  await shot(window, 'desktop-graph-3d');

  await inPage(
    window,
    `button('2D').click(); await pause(300);
     one('[aria-label="Expand the sidebar"]').click(); await pause(300);
     await collapse(${collapsed});
     button('Notes').click(); await pause(200);
     row('Algorithms/Dijkstra.md').click();
     await until(() => one('.note-path')?.textContent === 'Algorithms/Dijkstra.md'
       && button('Edit') && !button('Edit').disabled, 'Dijkstra editable');
     button('Edit').click(); await until(() => one('textarea'), 'editor'); await pause(400);`,
  );
  await shot(window, 'desktop-editor');

  await inPage(
    window,
    `const area = one('textarea'); area.focus();
     const at = area.value.indexOf('\\n', area.value.indexOf('3. Update'));
     if (at < 0) throw Error('Dijkstra note no longer has the "3. Update" step');
     area.setSelectionRange(at, at);
     document.execCommand('insertText', false, '\\n\\n');
     document.execCommand('insertText', false, '/');
     await until(() => one('.snippet-menu'), 'snippet menu'); await pause(400);`,
  );
  await shot(window, 'desktop-snippets');
}

const SCENES = { welcome: welcomeScene, vault: vaultScene };

async function prepare(window) {
  const profile = fs.realpathSync(app.commandLine.getSwitchValue('user-data-dir'));
  if (fs.realpathSync(app.getPath('userData')) !== profile) {
    throw new Error('The app is not using the isolated profile');
  }
  window.setResizable(true);
  const bounds = window.getContentBounds();
  window.setContentBounds({ x: bounds.x, y: 60, ...CONTENT });
  window.setResizable(false);
  await sleep(400);
  const [width, height] = window.getContentSize();
  if (width !== CONTENT.width || height !== CONTENT.height) {
    throw new Error(
      `Window content is ${width}x${height}; the display is too small for ${CONTENT.width}x${CONTENT.height}`,
    );
  }
}

const scene = SCENES[settings.scene];
if (scene === undefined) {
  console.error(`Unknown scene ${settings.scene}`);
  process.exit(2);
}

const guard = setTimeout(() => {
  console.error(`Capture timed out after ${TIMEOUT_MS / 1000} s`);
  app.exit(1);
}, TIMEOUT_MS);

app.once('browser-window-created', (_event, window) => {
  window.setResizable(false);
  window.webContents.setBackgroundThrottling(false);
  window.webContents.once('did-finish-load', async () => {
    try {
      await prepare(window);
      await scene(window);
      clearTimeout(guard);
      console.log(`scene ${settings.scene}: ${written.length} image(s)`);
      window.destroy();
      app.exit(0);
    } catch (error) {
      console.error(`scene ${settings.scene} failed: ${error.message}`);
      app.exit(1);
    }
  });
});

require(settings.main);
