// Run with Electron after build:desktop. Only the OS pickers and Trash are substituted.
const { app, dialog, shell } = require('electron');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const root = fs.mkdtempSync(join(tmpdir(), 'synora-e2e-'));
const first = join(root, 'First');
const second = join(root, 'Second');
for (const dir of [first, second]) fs.mkdirSync(dir);
fs.writeFileSync(join(second, 'Root copy.md'), 'other vault');
app.setPath('userData', join(root, 'profile'));
app.setPath('documents', root);
delete process.env.SYNORA_VIEWER_URL;
const choices = [first, second];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [choices.shift()] });
dialog.showMessageBox = async () => ({ response: 0 });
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

let activeWindow = null;
const cleanup = () => {
  if (activeWindow && !activeWindow.isDestroyed()) activeWindow.destroy();
  fs.rmSync(root, { recursive: true, force: true });
};
const guard = setTimeout(() => {
  console.error('Electron E2E timed out after 45s');
  cleanup();
  app.exit(1);
}, 45_000);

app.once('browser-window-created', (_, window) => {
  activeWindow = window;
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
