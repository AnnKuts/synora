#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const PRELOAD = '/app.asar/dist/viewer/electron/preload.cjs';
const DEADLINE_MS = 90_000;

if (process.argv.length !== 4) {
  console.error('usage: verify-renderer-sandbox.mjs <executable> <resources folder>');
  process.exit(2);
}
const executable = resolve(process.argv[2]);
const resources = resolve(process.argv[3]).normalize('NFC');
const started = Date.now();

function remaining() {
  const left = DEADLINE_MS - (Date.now() - started);
  if (left <= 0) throw new Error(`no result within ${DEADLINE_MS / 1000} s`);
  return left;
}

async function poll(label, attempt) {
  let last = null;
  while (Date.now() - started < DEADLINE_MS) {
    try {
      const value = await attempt();
      if (value !== undefined) return value;
    } catch (error) {
      last = error;
      if (exitedEarly) throw error;
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}${last === null ? '' : ` (${last.message})`}`);
}

function connect(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  const listeners = new Set();
  const scripts = new Map();
  let next = 0;
  socket.addEventListener('message', (message) => {
    const data = JSON.parse(String(message.data));
    if (data.id !== undefined) {
      const entry = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) entry?.reject(new Error(`${entry.method}: ${data.error.message}`));
      else entry?.resolve(data.result);
    } else {
      if (data.method === 'Debugger.scriptParsed') scripts.set(data.params.scriptId, data.params.url);
      for (const listener of listeners) listener(data);
    }
  });
  const opened = new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', () => rejectOpen(new Error(`cannot connect to ${url}`)), {
      once: true,
    });
  });
  return {
    opened,
    send: (method, params = {}) =>
      new Promise((resolveSend, rejectSend) => {
        next += 1;
        pending.set(next, { resolve: resolveSend, reject: rejectSend, method });
        socket.send(JSON.stringify({ id: next, method, params }));
      }),
    next: (predicate) =>
      new Promise((resolveNext, rejectNext) => {
        const timer = setTimeout(() => {
          listeners.delete(listener);
          rejectNext(new Error('timed out waiting for a DevTools event'));
        }, remaining());
        const listener = (event) => {
          if (!predicate(event)) return;
          clearTimeout(timer);
          listeners.delete(listener);
          resolveNext(event);
        };
        listeners.add(listener);
      }),
    scriptUrl: (id) => scripts.get(id),
    close: () => socket.close(),
  };
}

const workdir = await mkdtemp(join(tmpdir(), 'synora-sandbox-'));
const vault = join(workdir, 'vault');
const profile = join(workdir, 'profile');
const home = join(workdir, 'home');
await mkdir(vault);
await mkdir(home);
await writeFile(join(vault, 'Alpha.md'), '# Alpha\n\nSee [[Beta]].\n');
await writeFile(join(vault, 'Beta.md'), '# Beta\n\nBack to [[Alpha]].\n');

const env = { HOME: home, PATH: '/usr/bin:/bin' };
for (const name of ['DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR']) {
  if (process.env[name] !== undefined) env[name] = process.env[name];
}
const child = spawn(
  executable,
  [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--dir', vault],
  { cwd: workdir, env, stdio: ['ignore', 'pipe', 'pipe'] },
);
let log = '';
child.stdout.on('data', (chunk) => (log += chunk));
child.stderr.on('data', (chunk) => (log += chunk));
const exited = new Promise((resolveExit) => child.once('exit', resolveExit));
let exitedEarly = false;
exited.then(() => (exitedEarly = true));

let session = null;
let failure = null;
try {
  const port = await poll('DevToolsActivePort', async () => {
    if (exitedEarly) throw new Error('the app exited before DevTools started');
    const text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8');
    const value = Number(text.split('\n')[0]);
    return Number.isInteger(value) && value > 0 ? value : undefined;
  });
  const page = await poll('the app window', async () => {
    if (exitedEarly) throw new Error('the app exited before its window opened');
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    return targets.find((target) => target.type === 'page' && target.url.startsWith('synora://'));
  });
  session = connect(page.webSocketDebuggerUrl);
  await session.opened;
  const loaded = async () => {
    const result = await session.send('Runtime.evaluate', {
      expression: "document.readyState === 'complete' && location.protocol === 'synora:'",
      returnByValue: true,
    });
    return result.result.value === true ? true : undefined;
  };
  await poll('the first page load', loaded);
  await session.send('Debugger.enable');
  await session.send('Debugger.setBreakpointByUrl', {
    urlRegex: `${PRELOAD.replace(/[.]/g, '\\.')}$`,
    lineNumber: 0,
  });
  const paused = session.next((event) => event.method === 'Debugger.paused');
  await session.send('Page.reload', { ignoreCache: true });
  const { params } = await paused;
  const frame = params.callFrames[0];
  const pausedIn = String(session.scriptUrl(frame?.location.scriptId) ?? 'nothing').normalize(
    'NFC',
  );
  if (pausedIn.toLowerCase() !== `${resources}${PRELOAD}`.toLowerCase()) {
    throw new Error(`paused in ${pausedIn}, expected ${resources}${PRELOAD}`);
  }
  const preload = await session.send('Debugger.evaluateOnCallFrame', {
    callFrameId: frame.callFrameId,
    expression:
      'JSON.stringify({ sandboxed: process.sandboxed, contextIsolated: process.contextIsolated, type: process.type })',
    returnByValue: true,
  });
  await session.send('Debugger.setBreakpointsActive', { active: false });
  await session.send('Debugger.resume');
  const preloadValues = JSON.parse(preload.result.value);
  console.log(`preload ${pausedIn}: ${JSON.stringify(preloadValues)}`);
  await poll('the reloaded page', loaded);
  const renderer = (
    await session.send('Runtime.evaluate', {
      expression:
        'JSON.stringify({ process: typeof process, require: typeof require, url: location.href })',
      returnByValue: true,
    })
  ).result.value;
  const rendererValues = JSON.parse(renderer);
  console.log(`renderer main world: ${JSON.stringify(rendererValues)}`);
  if (preloadValues.sandboxed !== true) {
    throw new Error(`process.sandboxed in the preload is ${String(preloadValues.sandboxed)}`);
  }
  if (preloadValues.contextIsolated !== true || preloadValues.type !== 'renderer') {
    throw new Error('the preload does not run in an isolated renderer context');
  }
  if (rendererValues.process !== 'undefined' || rendererValues.require !== 'undefined') {
    throw new Error('the renderer main world can reach Node.js');
  }
  console.log('renderer sandbox: process.sandboxed === true in the packaged preload');
} catch (error) {
  failure = error;
} finally {
  session?.close();
  if (!exitedEarly) child.kill('SIGTERM');
  const stopped = await Promise.race([exited.then(() => true), sleep(10_000).then(() => false)]);
  if (!stopped) {
    child.kill('SIGKILL');
    await exited;
  }
  await rm(workdir, { recursive: true, force: true });
}
if (failure !== null) {
  console.error(log);
  console.error(`renderer sandbox check failed: ${failure.message}`);
  process.exit(1);
}
