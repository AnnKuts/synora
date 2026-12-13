import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { menuPosition } from '../src/components/ContextMenu.js';
import { Toolbar } from '../src/components/Toolbar.js';
import type { UnsavedChoice } from '../src/desktop-api.js';
import { mayLeaveVault } from '../src/vault-switch.js';

describe('leaving a vault with unsaved changes', () => {
  const run = async (dirty: boolean, choice: UnsavedChoice, saved: boolean) => {
    const confirm = vi.fn(async () => choice);
    const save = vi.fn(async () => saved);
    const leaves = await mayLeaveVault(dirty, confirm, save);
    return [leaves, confirm.mock.calls.length, save.mock.calls.length];
  };

  it('leaves at once without changes, and asks only when there are some', async () => {
    expect(await run(false, 'cancel', false)).toEqual([true, 0, 0]);
    expect(await run(true, 'discard', false)).toEqual([true, 1, 0]);
  });

  it('stays on cancel and when saving fails, and leaves after a successful save', async () => {
    expect(await run(true, 'cancel', true)).toEqual([false, 1, 0]);
    expect(await run(true, 'save', false)).toEqual([false, 1, 1]);
    expect(await run(true, 'save', true)).toEqual([true, 1, 1]);
  });
});

describe('vault menu placement', () => {
  const viewport = { width: 1000, height: 700 };
  const size = { width: 220, height: 100 };

  it('opens at the cursor when it fits', () => {
    expect(menuPosition({ x: 100, y: 200 }, size, viewport)).toEqual({ x: 100, y: 200 });
  });

  it('stays inside the window near the right and bottom edges', () => {
    expect(menuPosition({ x: 950, y: 200 }, size, viewport)).toEqual({ x: 772, y: 200 });
    expect(menuPosition({ x: 100, y: 680 }, size, viewport)).toEqual({ x: 100, y: 580 });
    expect(menuPosition({ x: -5, y: -5 }, size, viewport)).toEqual({ x: 8, y: 8 });
  });
});

describe('toolbar brand', () => {
  const base = {
    graphMode: 'split' as const,
    onGraphMode: () => undefined,
    infoOpen: false,
    onToggleInfo: () => undefined,
  };

  it('is a menu button with a chevron in the desktop app', () => {
    const html = renderToStaticMarkup(<Toolbar {...base} onBrandMenu={() => undefined} />);
    expect(html).toContain('class="brand brand-button"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('data-icon="chevron-down"');
  });

  it('stays plain text without vault switching', () => {
    const html = renderToStaticMarkup(<Toolbar {...base} />);
    expect(html).toContain('<span class="brand">');
    expect(html).not.toContain('aria-haspopup');
  });
});
