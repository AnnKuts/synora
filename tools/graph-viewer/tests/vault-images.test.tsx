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
    expect(vaultImageRequest('synora://evil@app/vault/a.png')).toBeNull();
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

describe('MarkdownView: image nodes from the parser (MD-01a)', () => {
  function html(text: string, source = 'CS/N.md'): string {
    return renderToStaticMarkup(<MarkdownView text={text} source={source} />);
  }

  it('draws an image with a title like one without, and keeps the alt text of code, escapes and wiki-like text', () => {
    expect(html('![A cat](pics/cat.png "Title")')).toBe(
      '<div class="markdown"><p><img class="md-image" src="/vault/CS/pics/cat.png" alt="A cat" loading="lazy"/></p></div>',
    );
    expect(html('![a `c` \\* [[W]]](p.png)')).toBe(
      '<div class="markdown"><p><img class="md-image" src="/vault/CS/p.png" alt="a c * [[W]]" loading="lazy"/></p></div>',
    );
  });

  it('flattens a link nested in alt text into the alt and joins lines like the legacy link alt', () => {
    expect(html('![a [b](c) d\ne](p.png)')).toBe(
      '<div class="markdown"><p><img class="md-image" src="/vault/CS/p.png" alt="a b de" loading="lazy"/></p></div>',
    );
  });

  it('keeps the missing-image fallback with its alt text for remote and escaping destinations with a title', () => {
    expect(html("![web](https://x.org/a.png 't') ![up](../../a.png (t))", 'N.md')).toBe(
      '<div class="markdown"><p><span class="md-image-missing" title="https://x.org/a.png">web</span> <span class="md-image-missing" title="../../a.png">up</span></p></div>',
    );
  });

  it('draws an image inside link text and leaves malformed images as text', () => {
    expect(html('[![a](p.png)](u) ![b]( ![c](<d)')).toBe(
      '<div class="markdown"><p><span class="md-link" title="u"><img class="md-image" src="/vault/CS/p.png" alt="a" loading="lazy"/></span> ![b]( ![c](&lt;d)</p></div>',
    );
  });
});
