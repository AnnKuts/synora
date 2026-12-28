import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_GH_DIR;
const args = process.argv.slice(2);
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify(args)}\n`);

const releasesFile = join(dir, 'releases.json');
const releases = JSON.parse(readFileSync(releasesFile, 'utf8'));
const tags = JSON.parse(readFileSync(join(dir, 'tags.json'), 'utf8'));
const ghostsFile = join(dir, 'ghosts.json');
const ghosts = existsSync(ghostsFile) ? JSON.parse(readFileSync(ghostsFile, 'utf8')) : [];

if (args[0] !== 'api') {
  process.stderr.write(`fake gh: unsupported command ${args[0]}\n`);
  process.exit(2);
}
let method = 'GET';
let jq;
const positional = [];
const fields = {};
let input;
for (let index = 1; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--method') method = args[++index];
  else if (arg === '--jq') jq = args[++index];
  else if (arg === '--paginate') continue;
  else if (arg === '-f' || arg === '-F') {
    const field = args[++index];
    const split = field.indexOf('=');
    const raw = field.slice(split + 1);
    fields[field.slice(0, split)] = arg === '-F' && (raw === 'true' || raw === 'false') ? raw === 'true' : raw;
  } else if (arg === '--input') input = args[++index];
  else if (arg === '-H') index += 1;
  else positional.push(arg);
}
const path = positional[0] ?? '';

function emit(value) {
  const text = JSON.stringify(value);
  if (jq === undefined) {
    process.stdout.write(`${text}\n`);
    return;
  }
  const result = spawnSync('jq', ['-r', jq], { input: text, encoding: 'utf8' });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exit(result.status ?? 1);
}

const single = /^repos\/[^/]+\/[^/]+\/releases\/(\d+)$/.exec(path);
const upload = /^https:\/\/uploads\.github\.com\/repos\/[^/]+\/[^/]+\/releases\/(\d+)\/assets\?name=([^&]+)$/.exec(path);
if (/^repos\/[^/]+\/[^/]+\/releases\?per_page=100$/.test(path) && method === 'GET') {
  emit(releases);
} else if (/^repos\/[^/]+\/[^/]+\/git\/matching-refs\/tags\/rehearsal-$/.test(path) && method === 'GET') {
  emit(tags.filter((ref) => ref.ref.startsWith('refs/tags/rehearsal-')));
} else if (/^repos\/[^/]+\/[^/]+\/releases$/.test(path) && method === 'POST') {
  const id = process.env.FAKE_GH_POST_ID ?? String(Math.max(0, ...releases.map((release) => Number(release.id))) + 1);
  const created = { id: /^\d+$/.test(id) ? Number(id) : id, assets: [], ...fields };
  releases.push(created);
  writeFileSync(releasesFile, JSON.stringify(releases));
  emit(created);
} else if (single !== null && method === 'GET') {
  const found = releases.find((release) => String(release.id) === single[1]);
  const ghost = ghosts.find((entry) => String(entry.release.id) === single[1] && entry.reads > 0);
  if (found !== undefined) emit(found);
  else if (ghost !== undefined) {
    ghost.reads -= 1;
    writeFileSync(ghostsFile, JSON.stringify(ghosts));
    emit(ghost.release);
  } else {
    process.stderr.write('gh: Not Found (HTTP 404)\n');
    process.exit(1);
  }
} else if (single !== null && method === 'DELETE') {
  const index = releases.findIndex((release) => String(release.id) === single[1]);
  if (index === -1) {
    process.stderr.write('gh: Not Found (HTTP 404)\n');
    process.exit(1);
  }
  if (process.env.FAKE_GH_DELETE_KEEPS !== 'true') {
    const [removed] = releases.splice(index, 1);
    writeFileSync(releasesFile, JSON.stringify(releases));
    const reads = Number(process.env.FAKE_GH_DELETE_STALE_READS ?? '0');
    if (reads > 0) writeFileSync(ghostsFile, JSON.stringify([...ghosts, { release: removed, reads }]));
  }
} else if (upload !== null && method === 'POST' && input !== undefined) {
  const found = releases.find((release) => String(release.id) === upload[1]);
  if (found === undefined) {
    process.stderr.write('gh: Not Found (HTTP 404)\n');
    process.exit(1);
  }
  const bytes = readFileSync(input);
  const asset = {
    id: Math.max(0, ...releases.flatMap((release) => release.assets.map((entry) => Number(entry.id ?? 0)))) + 1,
    name: decodeURIComponent(upload[2]),
    size: bytes.byteLength,
    state: 'uploaded',
    digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
  };
  found.assets.push(asset);
  writeFileSync(releasesFile, JSON.stringify(releases));
  emit(asset);
} else {
  process.stderr.write(`fake gh: unsupported ${method} ${path}\n`);
  process.exit(2);
}
