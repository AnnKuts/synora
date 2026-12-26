const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { join, relative, resolve } = require('node:path');
const { tmpdir } = require('node:os');

const repo = resolve(__dirname, '..', '..');
const main = join(repo, 'dist', 'viewer', 'electron', 'main.cjs');
const vaultSource = join(repo, 'examples', 'atlas');
const capture = join(__dirname, 'capture.cjs');

function options(argv) {
  const parsed = { out: join(repo, 'docs', 'assets'), only: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if ((flag === '--out' || flag === '--only') && value !== undefined) {
      if (flag === '--out') parsed.out = resolve(value);
      else parsed.only.push(...value.split(',').map((name) => name.replace(/\.png$/, '')));
      i += 1;
    } else {
      console.error(
        'Usage: npm run screenshots -- [--out <dir>] [--only desktop-welcome,desktop-editor]',
      );
      process.exit(2);
    }
  }
  return parsed;
}

const SCENES = [
  { name: 'welcome', images: ['desktop-welcome'], vault: false },
  {
    name: 'vault',
    images: [
      'desktop-split-view',
      'desktop-file-explorer',
      'desktop-graph-2d',
      'desktop-graph-3d',
      'desktop-editor',
      'desktop-snippets',
    ],
    vault: true,
  },
];

function runScene(electron, scene, settings) {
  const root = fs.mkdtempSync(join(tmpdir(), 'synora-shots-'));
  const real = fs.realpathSync(root);
  const hide = (text) => text.split(real).join('<tmp>').split(root).join('<tmp>');
  try {
    const profile = join(root, 'profile');
    const home = join(root, 'home');
    fs.mkdirSync(profile);
    fs.mkdirSync(home);
    const args = [capture, `--user-data-dir=${profile}`];
    if (scene.vault) {
      const vault = join(root, 'atlas');
      fs.cpSync(vaultSource, vault, { recursive: true });
      args.push('--dir', vault);
    }
    const env = { ...process.env };
    delete env.SYNORA_VIEWER_URL;
    delete env.ELECTRON_RUN_AS_NODE;
    Object.assign(env, {
      SYNORA_SHOTS_MAIN: main,
      SYNORA_SHOTS_OUT: settings.out,
      SYNORA_SHOTS_HOME: home,
      SYNORA_SHOTS_SCENE: scene.name,
      SYNORA_SHOTS_ONLY: settings.only.join(','),
    });
    const result = spawnSync(electron, args, { env, encoding: 'utf8', timeout: 240_000 });
    const log = hide(`${result.stdout ?? ''}${result.stderr ?? ''}`)
      .split('\n')
      .filter((line) => /^(captured|scene|Capture|Refusing|Start|Unknown|Window)/.test(line));
    for (const line of log) console.log(line);
    if (result.error) throw new Error(`Electron could not start: ${result.error.message}`);
    if (result.status !== 0)
      throw new Error(`scene ${scene.name} exited with ${result.status ?? result.signal}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

function runAll() {
  const settings = options(process.argv.slice(2));
  if (!fs.existsSync(main)) {
    console.error('dist/viewer is missing: run npm run build:desktop first');
    return 1;
  }
  if (!fs.existsSync(join(vaultSource, 'Start Here.md'))) {
    console.error('examples/atlas is missing');
    return 1;
  }
  const known = SCENES.flatMap((scene) => scene.images);
  const unknown = settings.only.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    console.error(`Unknown image(s): ${unknown.join(', ')}; known: ${known.join(', ')}`);
    return 2;
  }
  fs.mkdirSync(settings.out, { recursive: true });
  const electron = require('electron');
  const wanted = SCENES.filter(
    (scene) =>
      settings.only.length === 0 || scene.images.some((name) => settings.only.includes(name)),
  );
  try {
    for (const scene of wanted) runScene(electron, scene, settings);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const count = settings.only.length === 0 ? known.length : settings.only.length;
  const where = relative(repo, settings.out);
  console.log(
    `Wrote ${count} image(s) to ${where.startsWith('..') ? 'the --out directory' : where || '.'}`,
  );
  return 0;
}

process.exitCode = runAll();
