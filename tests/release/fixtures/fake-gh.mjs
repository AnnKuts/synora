import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_GH_DIR;
const args = process.argv.slice(2);
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify(args)}\n`);

const releasesFile = join(dir, 'releases.json');
const releases = JSON.parse(readFileSync(releasesFile, 'utf8'));
const tags = JSON.parse(readFileSync(join(dir, 'tags.json'), 'utf8'));

if (args[0] !== 'api') {
  process.stderr.write(`fake gh: unsupported command ${args[0]}\n`);
  process.exit(2);
}
let method = 'GET';
let jq;
const positional = [];
const fields = {};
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
  } else if (arg === '-H' || arg === '--input') index += 1;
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
  if (found === undefined) {
    process.stderr.write('gh: Not Found (HTTP 404)\n');
    process.exit(1);
  }
  emit(found);
} else if (single !== null && method === 'DELETE') {
  const index = releases.findIndex((release) => String(release.id) === single[1]);
  if (index === -1) {
    process.stderr.write('gh: Not Found (HTTP 404)\n');
    process.exit(1);
  }
  releases.splice(index, 1);
  writeFileSync(releasesFile, JSON.stringify(releases));
} else {
  process.stderr.write(`fake gh: unsupported ${method} ${path}\n`);
  process.exit(2);
}
