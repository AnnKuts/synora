// Run through run-electron-e2e.cjs after build:desktop. Only the OS pickers and Trash are substituted; note reads are delayed.
const { app, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const root = process.env.SYNORA_E2E_ROOT;
if (!root || !fs.existsSync(root)) {
  console.error('Start the E2E with npm run test:e2e:electron (SYNORA_E2E_ROOT is missing)');
  process.exit(2);
}
const first = join(root, 'First');
const second = join(root, 'Second');
for (const dir of [first, second]) fs.mkdirSync(dir);
fs.writeFileSync(join(second, 'Root copy.md'), 'other vault');
app.setPath('userData', join(root, 'profile'));
app.setPath('documents', root);
delete process.env.SYNORA_VIEWER_URL;
const choices = [first, second];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [choices.shift()] });
let prompts = 0;
dialog.showMessageBox = async () => {
  prompts += 1;
  return { response: 0 };
};
let scans = 0;
const writeOut = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  if (String(chunk).startsWith('synora: ')) scans += 1;
  return writeOut(chunk, ...rest);
};
const READ_NOTE_CHANNEL = 'synora:read-note';
const UNREQUESTED_VAULT = 'was not requested by a launch';
const READ_LATENCY_MS = 150;
let lateReads = 0;
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  handle(
    channel,
    channel === READ_NOTE_CHANNEL
      ? async (...args) => {
          await new Promise((resolve) => setTimeout(resolve, READ_LATENCY_MS));
          lateReads += 1;
          return listener(...args);
        }
      : listener,
  );
shell.trashItem = async (path) => {
  assert.equal(path, join(first, 'Named.md'));
  fs.unlinkSync(path);
};

async function exercise() {
  const one = (selector) => document.querySelector(selector);
  const button = (text) =>
    Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === text);
  const until = async (fn, description) => {
    const end = performance.now() + 7000;
    while (!fn()) {
      if (performance.now() > end)
        throw Error('Waiting for ' + description + ' in ' + document.body.innerText.slice(0, 280));
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  };
  const check = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const loaded = (id) =>
    one('.note-path')?.textContent === id && button('Edit') && !button('Edit').disabled;
  const click = async (text) => {
    await until(() => button(text) && !button(text).disabled, text);
    button(text).click();
    await until(() => !one('.context-menu'), 'menu close');
  };
  const context = async (selector) => {
    await until(() => one(selector), selector);
    one(selector).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await until(() => one('.context-menu'), 'context menu');
  };
  const key = (element, key, cmd = false) =>
    !element.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: cmd }),
    );
  const input = async (selector, value) => {
    await until(() => one(selector) && !one(selector).disabled, selector);
    const el = one(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  };
  const name = async (value) => {
    await input('.tree-input', value);
    key(one('.tree-input'), 'Enter');
    await until(() => !one('.tree-input'), 'entry commit');
  };
  const active = async (id) => {
    await until(
      () =>
        one('.tree-row.active')?.title === id &&
        one('textarea')?.getAttribute('aria-label') === 'Markdown of ' + id,
      id,
    );
    const snapshot = await window.synora.getGraph();
    check(
      snapshot.notes.some((n) => n.id === id),
      'missing node ' + id,
    );
  };
  const rootMenu = async () => {
    await context('.files');
    check(button('New note') && button('New folder'), 'missing root actions');
  };
  await until(() => one('.welcome'), 'welcome');
  check(
    [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).join('|') ===
      'Open existing vault|Create new vault',
    'Welcome actions',
  );
  await click('Open existing vault');
  await until(() => one('.files'), 'Files');
  check(
    !one('.files button') && !button('New note') && !button('New folder'),
    'permanent controls',
  );
  await rootMenu();
  await click('New note');
  await name('Root');
  await active('Root.md');
  await input('textarea', 'draft [[Root]]');
  // Verify Save is in the bottom-right editor footer (not in the header) and stays accessible.
  check(
    !one('.note-header button[title^="Save"]') &&
      !!one('.note-editor-footer button[title^="Save"]') &&
      !one('.note-editor-footer button[title^="Save"]').disabled,
    'Save button should be enabled in editor footer and absent from header',
  );
  // Explicit Save via footer button switches to View mode with rendered Markdown.
  one('.note-editor-footer button[title^="Save"]').click();
  await until(() => one('.markdown') && !one('.note-editor-footer'), 'view mode after button save');
  check(one('.markdown').textContent.includes('draft'), 'updated markdown rendered after save');
  // Re-enter Edit mode, modify, and save via Ctrl+S -> switches to View mode with updated Markdown.
  await until(() => loaded('Root.md'), 'Root.md loaded before Edit');
  await click('Edit');
  await until(() => one('textarea'), 're-enter edit mode');
  await input('textarea', 'draft **saved** [[Root]]');
  check(!!one('.note-title-row .dirty-mark'), 'unsaved indicator visible');
  key(one('textarea'), 's', true);
  await until(() => one('.markdown') && !one('.note-editor-footer'), 'view mode after Ctrl+S');
  check(one('.markdown strong')?.textContent === 'saved', 'Ctrl+S rendered updated markdown');
  // Narrow Split panel: title must truncate on a single line, never wrap character-by-character.
  const titleRect = one('.note-title').getBoundingClientRect();
  check(titleRect.height <= 36, 'note title wrapped across multiple lines: ' + titleRect.height);
  // Re-enter Edit mode for the duplicate-with-unsaved-draft test below.
  await until(() => loaded('Root.md'), 'Root.md loaded before the second Edit');
  await click('Edit');
  await until(() => one('textarea'), 'edit mode for duplicate test');
  await input('textarea', 'draft [[Root]]');
  for (const k of ['c', 'v', 'd']) check(!key(one('textarea'), k, true), 'text shortcut ' + k);
  await context('.tree-row.active');
  await click('Duplicate');
  check(!key(document.activeElement, 'd', true), 'shortcut blocked during confirm banner');
  await click('Cancel');
  check(one('textarea').value === 'draft [[Root]]', 'lost draft');
  await context('.tree-row.active');
  await click('Duplicate');
  await click('Save and duplicate');
  await active('Root copy.md');
  check(one('textarea').value === 'draft [[Root]]', 'stale copy');
  check(
    (await window.synora.getGraph()).edges.some(
      (e) => e.source === 'Root copy.md' && e.target === 'Root.md',
    ),
    'copy edge',
  );
  await rootMenu();
  await click('New folder');
  await name('Sub');
  await context('[title="Sub"]');
  await click('New note');
  await name('Nested');
  await active('Sub/Nested.md');
  const shortcut = (k) => {
    one('.tree-row.active').focus();
    check(key(document.activeElement, k, true), 'shortcut ' + k);
  };
  shortcut('d');
  await active('Sub/Nested copy.md');
  await context('[title="Root.md"]');
  await click('Copy');
  await context('[title="Root.md"]');
  await click('Rename');
  await name('Named');
  await context('[title="Sub"]');
  await click('Paste');
  await active('Sub/Named.md');
  shortcut('c');
  await until(() => button('Paste') === undefined, 'menu closed');
  await new Promise((resolve) => setTimeout(resolve, 16));
  shortcut('v');
  await active('Named 2.md');
  await context('[title="Named.md"]');
  await click('Copy');
  await context('[title="Named.md"]');
  await click('Delete');
  await until(() => !one('[title="Named.md"]'), 'delete');
  await rootMenu();
  check(button('Paste').disabled, 'clipboard survived deletion');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await context('[title="Root copy.md"]');
  await click('Copy');
  one('.brand-button').click();
  await click('Open another vault');
  await until(() => one('.panel-title')?.textContent === 'Second', 'second vault');
  await rootMenu();
  check(button('Paste').disabled, 'clipboard survived vault switch');
  return (await window.synora.getGraph()).notes.map((n) => n.id);
}

const RENDERER_HELPERS = `
  const one = (selector) => document.querySelector(selector);
  const button = (text) =>
    Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === text);
  const until = async (fn, description) => {
    const end = performance.now() + 7000;
    while (!fn()) {
      if (performance.now() > end) throw Error('Waiting for ' + description);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  };
  const loaded = (id) =>
    one('.note-path')?.textContent === id && button('Edit') && !button('Edit').disabled;
  const pressed = () =>
    Array.from(document.querySelectorAll('[aria-label="View"] button[aria-pressed="true"]'))
      .map((b) => b.textContent.trim())
      .join('|');
  const savedMode = () => JSON.parse(localStorage.getItem('synora.layout.v4') ?? '{}').graphMode;
  const type = (value) => {
    const el = one('textarea');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
`;
const inRenderer = (window, body) =>
  window.webContents.executeJavaScript('(async () => {' + RENDERER_HELPERS + body + '})()');

const handOff = (directory, view) =>
  app.emit('second-instance', { preventDefault() {} }, ['synora'], root, {
    protocol: 1,
    directory,
    view,
  });

async function handOffScenarios(window) {
  const original = await inRenderer(
    window,
    `
    await until(() => one('[title="Root copy.md"]'), 'Root copy row');
    one('[title="Root copy.md"]').click();
    await until(() => loaded('Root copy.md'), 'Root copy.md loaded before Edit');
    button('Edit').click();
    await until(() => one('textarea'), 'editor');
    const original = one('textarea').value;
    type('unsaved hand-off edit');
    await until(() => one('.note-title-row .dirty-mark'), 'dirty mark');
    return { original, mode: savedMode(), pressed: pressed() };
  `,
  );
  assert.equal(original.pressed, 'Split');
  const before = { prompts, scans };
  handOff(second, 'graph');
  const shown = await inRenderer(
    window,
    `
    await until(() => pressed() === 'Graph', 'Graph after same-vault hand-off');
    const saved = savedMode();
    button('Split').click();
    await until(() => one('textarea'), 'editor after Split');
    return {
      saved,
      text: one('textarea').value,
      active: one('.tree-row.active')?.title,
      dirty: !!one('.note-title-row .dirty-mark'),
    };
  `,
  );
  assert.deepEqual(shown, {
    saved: original.mode,
    text: 'unsaved hand-off edit',
    active: 'Root copy.md',
    dirty: true,
  });
  assert.deepEqual({ prompts, scans }, before);
  assert.equal(fs.readFileSync(join(second, 'Root copy.md'), 'utf8'), 'other vault');

  const secondLink = join(root, 'Second link');
  fs.symlinkSync(second, secondLink);
  handOff(secondLink, 'graph');
  const linked = await inRenderer(
    window,
    `
    await until(() => pressed() === 'Graph', 'Graph after a symlinked same-vault hand-off');
    const saved = savedMode();
    button('Split').click();
    await until(() => one('textarea'), 'editor after Split');
    return {
      saved,
      vault: one('.panel-title')?.textContent,
      text: one('textarea').value,
      active: one('.tree-row.active')?.title,
      dirty: !!one('.note-title-row .dirty-mark'),
    };
  `,
  );
  assert.deepEqual(linked, {
    saved: original.mode,
    vault: 'Second',
    text: 'unsaved hand-off edit',
    active: 'Root copy.md',
    dirty: true,
  });
  assert.deepEqual({ prompts, scans }, before);

  await inRenderer(window, `type(${JSON.stringify(original.original)});`);
  window.webContents.send('synora:menu-action', 'close');
  await inRenderer(window, `await until(() => one('.welcome'), 'welcome after close');`);
  assert.deepEqual({ prompts, scans }, before);
  handOff(first, 'graph');
  const welcome = await inRenderer(
    window,
    `
    await until(() => pressed() === 'Graph', 'Graph after hand-off on Welcome');
    return { vault: (await window.synora.getGraph()).vaultName, saved: savedMode() };
  `,
  );
  assert.deepEqual(welcome, { vault: 'First', saved: original.mode });
  assert.equal(scans, before.scans + 1);
  assert.equal(prompts, before.prompts);

  const reopened = await inRenderer(
    window,
    `
    await until(() => one('[title="Root copy.md"]'), 'Root copy row in First');
    one('[title="Root copy.md"]').click();
    one('.toolbar [title="Show the details panel"]')?.click();
    await until(() => button('Open note'), 'Open note in details');
    const during = pressed();
    button('Open note').click();
    await until(() => pressed() !== 'Graph', 'leaving the one-shot Graph View');
    await until(() => loaded('Root copy.md'), 'opened note Root copy.md');
    return {
      during,
      pressed: pressed(),
      saved: savedMode(),
      active: one('.tree-row.active')?.title,
    };
  `,
  );
  assert.deepEqual(reopened, {
    during: 'Graph',
    pressed: 'Split',
    saved: original.mode,
    active: 'Root copy.md',
  });
  assert.equal(original.mode, 'split');
  assert.equal(scans, before.scans + 1);
  assert.equal(prompts, before.prompts);

  const forged = await inRenderer(
    window,
    `
    const attempt = (directory) =>
      window.synora.openVaultAt(directory).then(
        (result) => 'opened: ' + JSON.stringify(result),
        (error) => String(error.message).includes('${UNREQUESTED_VAULT}') ? 'rejected' : error.message,
      );
    return {
      arbitrary: await attempt(${JSON.stringify(root)}),
      replayed: await attempt(${JSON.stringify(second)}),
      replayedLink: await attempt(${JSON.stringify(secondLink)}),
      vault: (await window.synora.getGraph()).vaultName,
    };
  `,
  );
  assert.deepEqual(forged, {
    arbitrary: 'rejected',
    replayed: 'rejected',
    replayedLink: 'rejected',
    vault: 'First',
  });
  assert.equal(scans, before.scans + 1);
  assert.equal(prompts, before.prompts);
}

async function snippetMenuScenario(window) {
  window.setSize(980, 640);
  const viewport = window.getContentSize();
  const lines = Array.from({ length: 48 }, (_, index) => 'line ' + index).join('\n') + '\n';
  const opened = await inRenderer(
    window,
    `
    await until(() => loaded('Root copy.md'), 'Root copy.md before the snippet menu');
    await until(
      () => innerWidth === ${viewport[0]} && innerHeight === ${viewport[1]},
      'the fixed window size in the renderer',
    );
    button('Edit').click();
    await until(() => one('textarea'), 'editor for the snippet menu');
    const original = one('textarea').value;
    type(${JSON.stringify(lines)});
    await new Promise((resolve) => setTimeout(resolve, 32));
    const area = one('textarea');
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    document.execCommand('insertText', false, '/');
    await until(() => one('.snippet-menu'), 'snippet menu');
    const placedIn = [innerWidth, innerHeight];
    await new Promise((resolve) => setTimeout(resolve, 32));
    const menu = one('.snippet-menu').getBoundingClientRect();
    const editor = area.getBoundingClientRect();
    return {
      original,
      value: area.value,
      width: area.clientWidth,
      menu: { top: menu.top, bottom: menu.bottom, left: menu.left, right: menu.right },
      editor: { top: editor.top, bottom: editor.bottom, left: editor.left, right: editor.right },
      above: one('.snippet-menu').style.bottom !== '' && one('.snippet-menu').style.top === '',
      placedIn,
      measuredIn: [innerWidth, innerHeight],
    };
  `,
  );
  assert.deepEqual(
    { placedIn: opened.placedIn, measuredIn: opened.measuredIn, now: window.getContentSize() },
    { placedIn: viewport, measuredIn: viewport, now: viewport },
    'the window was resized around the snippet menu check',
  );
  assert.equal(opened.value, lines + '/');
  assert.ok(opened.width < 560, 'Split editor is not narrow: ' + opened.width);
  assert.ok(opened.above, 'menu near the bottom did not open above the caret');
  assert.ok(
    opened.menu.top >= Math.floor(opened.editor.top) &&
      opened.menu.bottom <= Math.ceil(opened.editor.bottom) &&
      opened.menu.left >= Math.floor(opened.editor.left) &&
      opened.menu.right <= Math.ceil(opened.editor.right) &&
      opened.menu.top >= 0 &&
      opened.menu.left >= 0 &&
      opened.menu.bottom <= viewport[1] &&
      opened.menu.right <= viewport[0],
    'menu not fully visible: ' + JSON.stringify(opened),
  );
  const picked = await inRenderer(
    window,
    `
    const search = one('.snippet-menu input');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(search), 'value').set.call(search, 'table');
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await until(
      () => one('.snippet-item.active .snippet-abbreviation')?.textContent === ';table',
      ';table active',
    );
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    await until(() => !one('.snippet-menu'), 'menu closed after Tab');
    const area = one('textarea');
    const selected = () => area.value.slice(area.selectionStart, area.selectionEnd) + '@' + area.selectionStart;
    const stops = [selected()];
    for (let step = 0; step < 4; step += 1) {
      area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 16));
      stops.push(selected());
    }
    return { value: area.value, stops };
  `,
  );
  const start = lines.length;
  assert.equal(picked.value, lines + '| Column | Column |\n| --- | --- |\n|  |  |\n');
  assert.deepEqual(picked.stops, [
    'Column@' + (start + 2),
    'Column@' + (start + 11),
    '@' + (start + 36),
    '@' + (start + 39),
    '@' + (start + 42),
  ]);
  window.webContents.undo();
  const undone = await inRenderer(
    window,
    `
    await until(() => !one('textarea').value.includes('Column'), 'undo of the snippet');
    const value = one('textarea').value;
    type(${JSON.stringify(opened.original)});
    return value;
  `,
  );
  assert.equal(undone, lines + '/');
  const keys = await inRenderer(
    window,
    `
    const pause = () => new Promise((resolve) => setTimeout(resolve, 32));
    const area = one('textarea');
    const open = async () => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
      document.execCommand('insertText', false, '/');
      await until(() => one('.snippet-menu input'), 'snippet menu');
      await pause();
    };
    const press = (key, shiftKey = false) =>
      one('.snippet-menu input').dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
      );
    const hover = (abbreviation) => {
      const item = [...document.querySelectorAll('.snippet-item')].find(
        (entry) => entry.querySelector('.snippet-abbreviation').textContent === abbreviation,
      );
      item.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      return item;
    };
    const notice = () => ({
      text: one('.snippet-notice').textContent,
      role: one('.snippet-notice').getAttribute('role'),
    });
    await until(() => area.value === ${JSON.stringify(opened.original)}, 'original text restored');
    const original = area.value;
    type(original + '\\n');
    await until(() => area.value === original + '\\n', 'line for the snippet menu');
    const base = area.value;
    await open();
    press('Escape');
    await until(() => !one('.snippet-menu'), 'menu closed after Escape');
    await pause();
    const escaped = area.value;

    await open();
    const withSlash = area.value;
    const note = hover(';note');
    await until(
      () => one('.snippet-item.active .snippet-abbreviation')?.textContent === ';note',
      ';note active',
    );
    const reason = note.querySelector('.snippet-description').textContent;
    const disabled = note.getAttribute('aria-disabled');
    press('Enter');
    await until(() => one('.snippet-notice'), 'notice after Enter');
    const enter = notice();
    const afterEnter = { open: one('.snippet-menu') !== null, value: area.value };
    hover(';link');
    await until(() => !one('.snippet-notice'), 'notice cleared');
    hover(';note');
    await until(
      () => one('.snippet-item.active .snippet-abbreviation')?.textContent === ';note',
      ';note active again',
    );
    press('Tab');
    await until(() => one('.snippet-notice'), 'notice after Tab');
    const tab = notice();
    const afterTab = { open: one('.snippet-menu') !== null, value: area.value };
    press('Tab', true);
    await until(() => !one('.snippet-menu'), 'menu closed after Shift+Tab');
    await pause();
    const shiftTab = area.value;
    type(original);
    return { base, escaped, withSlash, reason, disabled, enter, afterEnter, tab, afterTab, shiftTab };
  `,
  );
  assert.equal(keys.escaped, keys.base);
  assert.equal(keys.withSlash, keys.base + '/');
  assert.equal(keys.disabled, 'true');
  assert.equal(keys.reason, 'Only for an empty note.');
  assert.deepEqual(keys.enter, { text: keys.reason, role: 'status' });
  assert.deepEqual(keys.tab, { text: keys.reason, role: 'status' });
  assert.deepEqual(keys.afterEnter, { open: true, value: keys.withSlash });
  assert.deepEqual(keys.afterTab, { open: true, value: keys.withSlash });
  assert.equal(keys.shiftTab, keys.withSlash);
  await snippetMenuResizeScenario(window, lines, viewport);
}

const SNIPPET_MENU_STATE = `
  const menuState = () => {
    const area = one('textarea');
    const menu = one('.snippet-menu')?.getBoundingClientRect();
    const editor = area.getBoundingClientRect();
    return {
      value: area.value,
      selection: [area.selectionStart, area.selectionEnd],
      query: one('.snippet-menu input')?.value,
      active: one('.snippet-item.active .snippet-abbreviation')?.textContent,
      focused: document.activeElement === one('.snippet-menu input'),
      size: [innerWidth, innerHeight],
      menu: menu && { top: menu.top, bottom: menu.bottom, left: menu.left, right: menu.right },
      editor: { top: editor.top, bottom: editor.bottom, left: editor.left, right: editor.right },
    };
  };
`;

function assertMenuInside(state, size, message) {
  assert.ok(state.menu, message + ': menu closed ' + JSON.stringify(state));
  assert.ok(
    state.menu.top >= Math.floor(state.editor.top) &&
      state.menu.bottom <= Math.ceil(state.editor.bottom) &&
      state.menu.left >= Math.floor(state.editor.left) &&
      state.menu.right <= Math.ceil(state.editor.right) &&
      state.menu.top >= 0 &&
      state.menu.left >= 0 &&
      state.menu.bottom <= size[1] &&
      state.menu.right <= size[0],
    message + ': menu not fully visible: ' + JSON.stringify(state),
  );
}

async function snippetMenuResizeScenario(window, lines, viewport) {
  const before = await inRenderer(
    window,
    SNIPPET_MENU_STATE +
      `
    const pause = () => new Promise((resolve) => setTimeout(resolve, 32));
    const area = one('textarea');
    const original = area.value;
    type(${JSON.stringify(lines)});
    await until(() => area.value === ${JSON.stringify(lines)}, 'lines for the resize check');
    await pause();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    document.execCommand('insertText', false, '/');
    await until(() => one('.snippet-menu input'), 'snippet menu before the resize');
    await pause();
    const search = one('.snippet-menu input');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(search), 'value').set.call(search, 'li');
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => one('.snippet-menu input').value === 'li', 'query before the resize');
    const first = one('.snippet-item.active .snippet-abbreviation')?.textContent;
    search.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    await until(
      () => one('.snippet-item.active .snippet-abbreviation')?.textContent !== first,
      'active item moved before the resize',
    );
    await pause();
    return { original, first, state: menuState() };
  `,
  );
  assert.deepEqual(before.state.size, viewport, 'the window was resized before the resize check');
  assert.equal(before.state.value, lines + '/');
  assert.equal(before.state.query, 'li');
  assert.equal(before.state.focused, true);
  assert.notEqual(before.state.active, before.first);
  assertMenuInside(before.state, viewport, 'before the resize');
  const sizes = [
    [855, 548],
    [viewport[0], viewport[1]],
  ];
  for (const size of sizes) {
    window.setContentSize(size[0], size[1]);
    assert.deepEqual(window.getContentSize(), size, 'setContentSize on the fixed E2E window');
    const after = await inRenderer(
      window,
      SNIPPET_MENU_STATE +
        `
      await until(
        () => innerWidth === ${size[0]} && innerHeight === ${size[1]},
        'the resized window in the renderer',
      );
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      await new Promise((resolve) => setTimeout(resolve, 64));
      return menuState();
    `,
    );
    const message = 'after resizing to ' + size.join('x');
    assertMenuInside(after, size, message);
    assert.deepEqual(
      {
        value: after.value,
        selection: after.selection,
        query: after.query,
        active: after.active,
        focused: after.focused,
      },
      {
        value: before.state.value,
        selection: before.state.selection,
        query: before.state.query,
        active: before.state.active,
        focused: true,
      },
      message + ': menu state or editor text changed',
    );
  }
  const closed = await inRenderer(
    window,
    `
    one('.snippet-menu input').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await until(() => !one('.snippet-menu'), 'menu closed after the resize check');
    type(${JSON.stringify(before.original)});
    await until(() => one('textarea').value === ${JSON.stringify(before.original)}, 'original text');
    return [innerWidth, innerHeight];
  `,
  );
  assert.deepEqual(closed, viewport);
}

const WORKS_IN_2D = 'The 2D graph works normally.';
const VIEW_3D_HINT = 'Show the graph in 3D: drag to rotate, scroll to zoom, right-drag to pan';
const VIEW_3D_UNAVAILABLE = {
  unavailable: "3D view needs WebGL 2, which isn't available on this system. " + WORKS_IN_2D,
  disabled: '3D view needs WebGL 2, which is disabled for this hardware or driver. ' + WORKS_IN_2D,
  software: "3D view needs WebGL 2, which isn't available with software rendering. " + WORKS_IN_2D,
  lost: '3D view stopped because the graphics context was lost. ' + WORKS_IN_2D,
};
const CHROMIUM_WEBGL2 = {
  enabled: 'enabled',
  enabled_on: 'enabled',
  enabled_force: 'enabled',
  enabled_force_on: 'enabled',
  enabled_readback: 'enabled',
  disabled_software: 'software',
  unavailable_software: 'software',
  unavailable_off: 'disabled',
  unavailable_off_ok: 'disabled',
};

async function graphicsScenario(window) {
  const features = app.getGPUFeatureStatus();
  const feature = features.webgl2 ?? features.webgl;
  const before = await inRenderer(
    window,
    `
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    const real = gl !== null && !gl.isContextLost();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    await until(() => one('textarea'), 'editor before the 3D check');
    const original = one('textarea').value;
    type('unsaved 3D edit');
    await until(() => one('.note-title-row .dirty-mark'), 'dirty mark before the 3D check');
    one('[aria-label="Show relations through shared tags"]').click();
    await until(() => one('[aria-label="Hide relations through shared tags"]'), 'tag layer on');
    const toggle = one('[aria-label="Graph view"]');
    const view = (label) =>
      [...toggle.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
    return {
      original,
      real,
      status: await window.synora.webgl2Status(),
      disabled: view('3D').disabled,
      title: view('3D').title,
      pressed: view('2D').getAttribute('aria-pressed'),
      active: one('.tree-row.active')?.title,
      back: one('[aria-label="Back"]').disabled,
    };
  `,
  );
  assert.equal(before.status, CHROMIUM_WEBGL2[feature] ?? 'unavailable', 'status of ' + feature);
  assert.equal(before.pressed, 'true');
  console.log(
    'WebGL 2: probe ' + before.real + ', Chromium ' + feature + ', status ' + before.status,
  );
  console.log('GPU feature keys: ' + Object.keys(features).sort().join(', '));
  if (!before.real) {
    assert.equal(before.disabled, true, '3D offered without WebGL 2');
    assert.equal(
      before.title,
      VIEW_3D_UNAVAILABLE[before.status] ?? VIEW_3D_UNAVAILABLE.unavailable,
    );
    return;
  }
  assert.equal(before.disabled, false, '3D not offered although WebGL 2 works');
  assert.equal(before.title, VIEW_3D_HINT);
  const after = await inRenderer(
    window,
    `
    const toggle = one('[aria-label="Graph view"]');
    const view = (label) =>
      [...toggle.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
    const start3d = async () => {
      view('3D').click();
      const end = performance.now() + 20000;
      while (!one('.graph-canvas-3d canvas') && view('3D').title === ${JSON.stringify(VIEW_3D_HINT)}) {
        if (performance.now() > end) throw Error('Waiting for the 3D canvas');
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      if (!one('.graph-canvas-3d canvas')) throw Error('3D did not start: ' + view('3D').title);
      await new Promise((resolve) => setTimeout(resolve, 300));
    };
    await start3d();
    view('2D').click();
    await until(() => view('2D').getAttribute('aria-pressed') === 'true', '2D after the switch');
    await until(() => !one('.graph-canvas-3d'), '3D canvas removed after the switch');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const switched = {
      notice: one('.graph-notice') !== null,
      disabled: view('3D').disabled,
      title: view('3D').title,
      canvas2d: one('.graph-canvas') !== null,
    };
    await start3d();
    const gl = one('.graph-canvas-3d canvas').getContext('webgl2');
    const kind = gl instanceof WebGL2RenderingContext;
    gl.getExtension('WEBGL_lose_context').loseContext();
    await until(() => view('2D').getAttribute('aria-pressed') === 'true', '2D after context loss');
    await until(() => one('.graph-notice'), 'fallback notice');
    const notice = one('.graph-notice span').textContent;
    const role = one('.graph-notice').getAttribute('role');
    one('.graph-notice [aria-label="Dismiss"]').click();
    await until(() => !one('.graph-notice'), 'notice dismissed');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const state = {
      switched,
      kind,
      notice,
      role,
      pressed: view('2D').getAttribute('aria-pressed'),
      disabled: view('3D').disabled,
      title: view('3D').title,
      canvas3d: one('.graph-canvas-3d') !== null,
      canvas2d: one('.graph-canvas') !== null,
      text: one('textarea')?.value,
      dirty: !!one('.note-title-row .dirty-mark'),
      active: one('.tree-row.active')?.title,
      back: one('[aria-label="Back"]').disabled,
      tags: !!one('[aria-label="Hide relations through shared tags"]'),
    };
    type(${JSON.stringify(before.original)});
    return state;
  `,
  );
  assert.deepEqual(after, {
    switched: { notice: false, disabled: false, title: VIEW_3D_HINT, canvas2d: true },
    kind: true,
    notice: VIEW_3D_UNAVAILABLE.lost,
    role: 'status',
    pressed: 'true',
    disabled: true,
    title: VIEW_3D_UNAVAILABLE.lost,
    canvas3d: false,
    canvas2d: true,
    text: 'unsaved 3D edit',
    dirty: true,
    active: before.active,
    back: before.back,
    tags: true,
  });
}

let activeWindow = null;
const cleanup = () => {
  if (activeWindow && !activeWindow.isDestroyed()) activeWindow.destroy();
};
const guard = setTimeout(() => {
  console.error('Electron E2E timed out after 60s');
  cleanup();
  app.exit(1);
}, 60_000);

app.once('browser-window-created', (_, window) => {
  activeWindow = window;
  window.setResizable(false);
  window.webContents.setBackgroundThrottling(false);
  window.webContents.once('did-finish-load', async () => {
    try {
      assert.deepEqual(
        await window.webContents.executeJavaScript('(' + exercise.toString() + ')()'),
        ['Root copy.md'],
      );
      assert.equal(
        await window.webContents.executeJavaScript(
          "document.querySelector('.panel-title')?.textContent",
        ),
        'Second',
      );
      assert.equal(window.getTitle(), process.platform === 'darwin' ? '' : 'Second');
      assert.equal(fs.readFileSync(join(second, 'Root copy.md'), 'utf8'), 'other vault');
      assert.deepEqual(fs.readdirSync(first).sort(), ['Named 2.md', 'Root copy.md', 'Sub']);
      assert.deepEqual(fs.readdirSync(join(first, 'Sub')).sort(), [
        'Named.md',
        'Nested copy.md',
        'Nested.md',
      ]);
      await handOffScenarios(window);
      await snippetMenuScenario(window);
      await graphicsScenario(window);
      assert.ok(lateReads > 0, 'note reads were not delayed: the read channel name changed');
      console.log('Note management Electron scenarios passed');
      clearTimeout(guard);
      cleanup();
      app.exit(0);
    } catch (error) {
      console.error(error);
      clearTimeout(guard);
      cleanup();
      app.exit(1);
    }
  });
});
require('../../../dist/viewer/electron/main.cjs');
