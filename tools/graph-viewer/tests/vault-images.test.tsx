import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { APP_ORIGIN, vaultImageRequest } from '../electron/protocol.js';
import { NoteService } from '../note-service.js';
import { MarkdownView } from '../src/components/MarkdownView.js';
import { vaultImagePath } from '../src/vault-image.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('image paths in notes', () => {
  it('resolves a relative image against the folder of the note', () => {
    expect(vaultImagePath('CS/Graph.md', 'img/a.png')).toBe('CS/img/a.png');
    expect(vaultImagePath('CS/Graph.md', '../assets/My%20pic.JPG')).toBe('assets/My pic.JPG');
    expect(vaultImagePath('Index.md', './b.svg?x=1#top')).toBe('b.svg');
  });

  it('refuses remote, absolute, escaping and non-image targets', () => {
    for (const target of [
      'https://example.com/a.png',
      'file:///etc/a.png',
      'data:image/png;base64,AA',
      '/abs/a.png',
      '../a.png',
      'a\\b.png',
      'notes.md',
      '%E0%A4%A.png',
    ]) {
      expect([target, vaultImagePath('Index.md', target)]).toEqual([target, null]);
    }
  });
});

describe('MarkdownView: images', () => {
  it('draws ![alt](path) as an image served from the vault and keeps a plain link a link', () => {
    const html = renderToStaticMarkup(
      <MarkdownView
        text={'See ![A cat](pics/cat.png) and [doc](pics/cat.png).'}
        source="CS/N.md"
      />,
    );

    expect(html).toContain(
      '<img class="md-image" src="/vault/CS/pics/cat.png" alt="A cat" loading="lazy"/>',
    );
    expect(html).toContain('<span class="md-link" title="pics/cat.png">doc</span>');
    expect(html).not.toContain('!<');
  });

  it('shows the alt text for remote or escaping images, and keeps an escaped ! as text', () => {
    const html = renderToStaticMarkup(
      <MarkdownView
        text={'![web](https://x.org/a.png) ![up](../../a.png) \\![t](a.png)'}
        source="N.md"
      />,
    );

    expect(html).toContain('<span class="md-image-missing" title="https://x.org/a.png">web</span>');
    expect(html).toContain('<span class="md-image-missing" title="../../a.png">up</span>');
    expect(html).toContain('!<span class="md-link" title="a.png">t</span>');
    expect(html).not.toContain('<img');
  });
});

describe('serving vault images', () => {
  it('reads only app-origin /vault/ requests', () => {
    expect(vaultImageRequest(`${APP_ORIGIN}/vault/CS/My%20pic.png`)).toBe('CS/My pic.png');
    expect(vaultImageRequest(`${APP_ORIGIN}/desktop.html`)).toBeNull();
    expect(vaultImageRequest('https://example.com/vault/a.png')).toBeNull();
  });

  it('serves real image files inside the vault, never through links, traversal or other files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-images-'));
    const outside = await mkdtemp(join(tmpdir(), 'synora-outside-'));
    roots.push(root, outside);
    await mkdir(join(root, 'pics'));
    await writeFile(join(root, 'pics', 'a.png'), 'png');
    await writeFile(join(root, 'N.md'), 'n');
    await writeFile(join(outside, 'secret.png'), 'x');
    await symlink(outside, join(root, 'linked'));
    await symlink(join(outside, 'secret.png'), join(root, 'pics', 'link.png'));
    const engine = new SynoraEngine();
    await engine.build(root);
    const service = new NoteService(engine, root, 'v');

    expect(await service.imageFile('pics/a.png')).toBe(join(root, 'pics', 'a.png'));
    for (const path of [
      'pics/missing.png',
      'pics/link.png',
      'linked/secret.png',
      '../secret.png',
      'pics/../pics/a.png',
      'N.md',
      '',
    ]) {
      expect([path, await service.imageFile(path)]).toEqual([path, null]);
    }
  });
});
