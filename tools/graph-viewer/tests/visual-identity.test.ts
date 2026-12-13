import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GRAPH_TOKENS } from '../src/graph-style.js';

const viewer = join(import.meta.dirname, '..');
const read = (path: string) => readFile(join(viewer, path), 'utf8');

function rootTokens(css: string): Map<string, string> {
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  return new Map(
    [...root.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]),
  );
}

describe('visual identity (VI-1 … VI-7)', () => {
  it('defines the agreed palette as tokens', async () => {
    const tokens = rootTokens(await read('src/styles.css'));

    expect(
      Object.fromEntries([...tokens].filter(([name]) => !name.startsWith('--space'))),
    ).toMatchObject({
      '--bg': '#151419',
      '--surface': '#1e1c25',
      '--border': '#302d38',
      '--text': '#e0dce9',
      '--muted': '#9690a3',
      '--accent': '#b5a5d6',
      '--accent-2': '#9b9bcb',
      '--rose': '#d5a1b8',
      '--incoming': '#91b5dc',
      '--outgoing': '#91bdb0',
      '--warning': '#d9b477',
      '--danger': '#d48b95',
      '--selected': '#353044',
    });
  });

  it('gives the canvas the same colours as the stylesheet', async () => {
    const tokens = rootTokens(await read('src/styles.css'));

    for (const [property, fallback] of Object.values(GRAPH_TOKENS)) {
      expect(tokens.get(property)).toBe(fallback);
    }
  });

  it('keeps colours in the tokens: no hex colour in components or modules, the window uses --bg', async () => {
    const files = [
      ...(await readdir(join(viewer, 'src', 'components'))).map((name) => `src/components/${name}`),
      ...(await readdir(join(viewer, 'src')))
        .filter((name) => /\.tsx?$/.test(name) && name !== 'graph-style.ts')
        .map((name) => `src/${name}`),
    ];
    for (const file of files) {
      expect(await read(file), file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
    const css = await read('src/styles.css');
    const outsideRoot = css.slice(css.indexOf('}', css.indexOf(':root {')));
    expect(outsideRoot).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const tokens = rootTokens(css);
    expect(await read('electron/main.ts')).toContain(`backgroundColor: '${tokens.get('--bg')}'`);
  });

  it('uses IBM Plex Sans and Mono with system fallbacks, no italics and only weights 400 to 600', async () => {
    const tokens = rootTokens(await read('src/styles.css'));
    const fonts = await read('src/fonts.css');
    const faces = [
      ...fonts.matchAll(/font-family: '([^']+)';\s*font-style: (\w+);\s*font-weight: (\d+);/g),
    ].map((m) => `${m[1]} ${m[2]} ${m[3]}`);

    expect(tokens.get('--font')).toMatch(/^'IBM Plex Sans', .*sans-serif$/s);
    expect(tokens.get('--mono')).toMatch(/^'IBM Plex Mono', .*monospace$/);
    expect(new Set(faces)).toEqual(
      new Set([
        'IBM Plex Sans normal 400',
        'IBM Plex Sans normal 500',
        'IBM Plex Sans normal 600',
        'IBM Plex Mono normal 400',
      ]),
    );
    expect(faces).toHaveLength(12);
    expect(fonts).not.toMatch(/https?:|\.woff['"]|italic/);
    for (const subset of ['latin', 'latin-ext', 'cyrillic']) {
      expect(fonts.match(new RegExp(`-${subset}-\\d00-normal\\.woff2`, 'g'))).toHaveLength(4);
    }
  });

  it('has no uppercase labels, gradients, glows or weights above 600 in the stylesheet', async () => {
    const css = await read('src/styles.css');
    const weights = [...css.matchAll(/font-weight: (\d+)/g)].map((m) => Number(m[1]));

    expect(css).not.toMatch(/uppercase|gradient|box-shadow|text-shadow|999px/);
    expect(Math.max(...weights)).toBeLessThanOrEqual(600);
  });

  it('uses the provided brand files for the favicon and the application icon, without copying them', async () => {
    const html = await read('index.html');

    expect(html).toContain(
      '<link rel="icon" type="image/svg+xml" href="../../assets/brand/logo.svg" />',
    );
    expect(await read('electron/vite.config.ts')).toContain("'assets', 'brand', 'app-icon.png'");
    expect(await read('src/components/Toolbar.tsx')).toContain(
      "from '../../../../assets/brand/logo.svg'",
    );
  });

  it('crops the logo canvas to the symbol by CSS only: the frame holds the 104 x 104 square of the 118 canvas', async () => {
    const css = await read('src/styles.css');
    const svg = await readFile(join(viewer, '..', '..', 'assets', 'brand', 'logo.svg'), 'utf8');
    const circles = [...svg.matchAll(/cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map((m) =>
      m.slice(1).map(Number),
    );
    const extent = Math.max(
      ...circles.flatMap(([x = 0, y = 0, r = 0]) => [Math.abs(x - 59) + r, Math.abs(y - 59) + r]),
    );

    expect(svg).toContain('viewBox="0 0 118 118"');
    expect(extent).toBeLessThanOrEqual(52);
    expect(css).toContain('width: calc(var(--mark) * 118 / 104);');
    expect(css).toContain('margin: calc(var(--mark) * -7 / 104);');
    expect(css).toMatch(/--mark: 3[0-4]px;/);
  });

  it('uses no bold text in the details panel: title and section titles are regular weight', async () => {
    const css = await read('src/styles.css');
    const rule = (selector: string) => {
      const start = css.indexOf(`\n${selector} {`);
      return css.slice(start, css.indexOf('}', start));
    };

    expect(rule('.details-title')).toContain('font-weight: 400;');
    expect(rule('.section-title')).toContain('font-weight: 400;');
  });
});
