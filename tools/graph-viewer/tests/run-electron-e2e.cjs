const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const electron = require('electron');

const root = fs.mkdtempSync(join(tmpdir(), 'synora-e2e-'));
const child = spawn(electron, [join(__dirname, 'note-management.electron.cjs')], {
  env: { ...process.env, SYNORA_E2E_ROOT: root },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
const forward = (signal) => child.kill(signal);
process.on('SIGINT', forward);
process.on('SIGTERM', forward);
child.on('error', (error) => {
  process.exitCode = 1;
  console.error(`Electron E2E could not start: ${error.message}`);
});
child.on('close', (code) => {
  process.exitCode = Number.isInteger(code) && code >= 0 ? code : 1;
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch (error) {
    console.error(`Electron E2E cleanup failed for ${root}: ${error.message}`);
  }
});
