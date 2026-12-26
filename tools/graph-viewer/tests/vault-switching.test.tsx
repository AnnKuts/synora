import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { menuPosition } from '../src/components/ContextMenu.js';
import { Toolbar } from '../src/components/Toolbar.js';
import type { UnsavedChoice, VaultOpenResult } from '../src/desktop-api.js';
import type { NoteContent } from '../src/note-source.js';
import {
  INITIAL_SESSION,
  isDirty,
  type NoteAction,
  noteSession,
  type NoteSession,
} from '../src/note-session.js';
import { latestRequest, type OpenRequest } from '../src/open-request.js';
import { type GraphSnapshot, NO_TAG_RELATIONS } from '../src/snapshot.js';
import { handleOpenRequest, mayLeaveVault, type OpenRequestContext } from '../src/vault-switch.js';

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

const other: GraphSnapshot = {
  vaultName: 'Other',
  notes: [],
  edges: [],
  tagRelations: NO_TAG_RELATIONS,
};

function harness(
  options: {
    dirty?: boolean;
    choices?: Array<UnsavedChoice | Promise<UnsavedChoice>>;
    saved?: boolean;
    open?: string | null;
    isOpenFails?: boolean;
    opened?: VaultOpenResult;
    left?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const choices = [...(options.choices ?? [])];
  const slot = latestRequest<OpenRequest>();
  const outcomes: string[] = [];
  const context: OpenRequestContext = {
    busy: { current: false },
    left: { current: options.left ?? false },
    dirty: options.dirty ?? false,
    confirm: vi.fn(async () => {
      calls.push('confirm');
      return (await choices.shift()) ?? 'cancel';
    }),
    save: vi.fn(async () => {
      calls.push('save');
      return options.saved ?? true;
    }),
    openAt: vi.fn(async (directory: string) => {
      calls.push(`openAt ${directory}`);
      return options.opened ?? { ok: true as const, snapshot: other };
    }),
    isOpenVault:
      options.open === undefined
        ? undefined
        : vi.fn(async (directory: string) => {
            calls.push(`isOpenVault ${directory}`);
            if (options.isOpenFails === true) throw new Error('ipc gone');
            return directory === options.open;
          }),
    showView: vi.fn((view) => {
      calls.push(`showView ${view}`);
    }),
    onChange: vi.fn((snapshot, view) => {
      calls.push(`onChange ${snapshot.vaultName} ${view}`);
    }),
    finish: () => {
      calls.push('finish');
      context.busy.current = false;
      slot.drain(deliver);
    },
  };
  function deliver(request: OpenRequest) {
    void handleOpenRequest(request, context).then((outcome) => outcomes.push(outcome));
  }
  const offer = (request: OpenRequest) => slot.offer(request, context.busy.current, deliver);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { calls, context, outcomes, offer, settle };
}

const toB: OpenRequest = { directory: '/vaults/B', view: 'graph' };

describe('open request on an open vault: unsaved changes (AC-25.5, CP-B finding 4)', () => {
  it('opens at once without changes and hands the requested view to the new vault', async () => {
    const { calls, context } = harness();

    expect(await handleOpenRequest(toB, context)).toBe('opened');
    expect(calls).toEqual(['openAt /vaults/B', 'onChange Other graph', 'finish']);
    expect(context.left.current).toBe(true);
    expect(context.busy.current).toBe(false);
  });

  it('saves and then opens when the user picks Save', async () => {
    const { calls, context } = harness({ dirty: true, choices: ['save'], saved: true });

    expect(await handleOpenRequest(toB, context)).toBe('opened');
    expect(calls).toEqual([
      'confirm',
      'save',
      'openAt /vaults/B',
      'onChange Other graph',
      'finish',
    ]);
  });

  it('opens without saving when the user picks Discard', async () => {
    const { calls, context } = harness({ dirty: true, choices: ['discard'] });

    expect(await handleOpenRequest(toB, context)).toBe('opened');
    expect(calls).toEqual(['confirm', 'openAt /vaults/B', 'onChange Other graph', 'finish']);
  });

  it('keeps the vault on Cancel: nothing is opened, saved or replaced', async () => {
    const { calls, context } = harness({ dirty: true, choices: ['cancel'] });

    expect(await handleOpenRequest(toB, context)).toBe('stayed');
    expect(calls).toEqual(['confirm', 'finish']);
    expect(context.left.current).toBe(false);
    expect(context.busy.current).toBe(false);
  });

  it('keeps the vault, the edit and the save error when saving fails', async () => {
    const typed: NoteAction[] = [
      { type: 'navigate', navigation: { kind: 'open', id: 'A.md' } },
      { type: 'loaded', id: 'A.md', result: { ok: true, note: noteA } },
      { type: 'edit' },
      { type: 'change', text: '# A\nunsaved' },
    ];
    let session: NoteSession = typed.reduce(noteSession, INITIAL_SESSION);
    const { calls, context } = harness({ dirty: isDirty(session.panel), choices: ['save'] });
    context.save = async () => {
      calls.push('save');
      session = noteSession(session, { type: 'saveStarted' });
      session = noteSession(session, { type: 'saveFailed', message: 'Cannot write A.md: EACCES' });
      return false;
    };

    expect(await handleOpenRequest(toB, context)).toBe('stayed');
    expect(calls).toEqual(['confirm', 'save', 'finish']);
    expect(context.left.current).toBe(false);
    expect(session.selectedId).toBe('A.md');
    expect(session.panel).toMatchObject({
      kind: 'editing',
      text: '# A\nunsaved',
      saving: false,
      error: 'Cannot write A.md: EACCES',
    });
    expect(isDirty(session.panel)).toBe(true);
  });

  it('keeps the vault when the directory cannot be opened', async () => {
    const { calls, context } = harness({
      opened: { ok: false, cancelled: false, message: 'gone' },
    });

    expect(await handleOpenRequest(toB, context)).toBe('failed');
    expect(calls).toEqual(['openAt /vaults/B', 'finish']);
    expect(context.left.current).toBe(false);
  });

  it('keeps the vault and reports failure when opening the directory is rejected', async () => {
    const { calls, context } = harness({ dirty: true, choices: ['discard'] });
    context.openAt = vi.fn(async (directory: string) => {
      calls.push(`openAt ${directory}`);
      throw new Error('open request expired');
    });

    await expect(handleOpenRequest(toB, context)).resolves.toBe('failed');
    expect(calls).toEqual(['confirm', 'openAt /vaults/B', 'finish']);
    expect(context.left.current).toBe(false);
    expect(context.busy.current).toBe(false);
    expect(context.onChange).not.toHaveBeenCalled();
  });

  it('does not ask again once the vault was left, and ignores a request while busy', async () => {
    const left = harness({ dirty: true, left: true, open: '/vaults/B' });

    expect(await handleOpenRequest(toB, left.context)).toBe('opened');
    expect(left.calls).toEqual(['openAt /vaults/B', 'onChange Other graph', 'finish']);

    const busy = harness({ dirty: true });
    busy.context.busy.current = true;
    expect(await handleOpenRequest(toB, busy.context)).toBe('busy');
    expect(busy.calls).toEqual([]);
    expect(busy.context.busy.current).toBe(true);
  });
});

const noteA: NoteContent = {
  id: 'A.md',
  title: 'A',
  path: 'A.md',
  content: '# A',
  bodyStart: 0,
  readOnly: null,
  baseline: 'hash-A',
};

describe('open request for the vault that is already open (CP-B finding 2)', () => {
  it('only shows the requested view: no prompt, save, reopen or replacement', async () => {
    const { calls, context } = harness({ dirty: true, choices: ['save'], open: '/vaults/A' });

    expect(await handleOpenRequest({ directory: '/vaults/A', view: 'graph' }, context)).toBe(
      'shown',
    );
    expect(calls).toEqual(['isOpenVault /vaults/A', 'showView graph', 'finish']);
    expect(context.left.current).toBe(false);
  });

  it('keeps the unsaved edit, the selected note and the history', async () => {
    let session: NoteSession = [
      { type: 'navigate', navigation: { kind: 'open', id: 'B.md' } },
      { type: 'loaded', id: 'B.md', result: { ok: true, note: { ...noteA, id: 'B.md' } } },
      { type: 'navigate', navigation: { kind: 'open', id: 'A.md' } },
      { type: 'loaded', id: 'A.md', result: { ok: true, note: noteA } },
      { type: 'edit' },
      { type: 'change', text: '# A\nunsaved' },
    ].reduce((state, action) => noteSession(state, action as NoteAction), INITIAL_SESSION);
    const before = session;
    const { context } = harness({ dirty: isDirty(session.panel), open: '/vaults/A' });
    context.onChange = () => {
      session = INITIAL_SESSION;
    };

    await handleOpenRequest({ directory: '/vaults/A', view: null }, context);

    expect(session).toBe(before);
    expect(session.selectedId).toBe('A.md');
    expect(session.history).toEqual(['B.md']);
    expect(session.panel).toMatchObject({ kind: 'editing', text: '# A\nunsaved' });
  });

  it('passes no view on when the request has none, so only the window is focused', async () => {
    const { calls, context } = harness({ open: '/vaults/A' });

    expect(await handleOpenRequest({ directory: '/vaults/A', view: null }, context)).toBe('shown');
    expect(calls).toEqual(['isOpenVault /vaults/A', 'showView null', 'finish']);
  });

  it('falls back to the reopen path for another spelling or a failed check', async () => {
    const nfd = harness({ open: '/vaults/Caf\u00e9' });
    expect(
      await handleOpenRequest({ directory: '/vaults/Cafe\u0301', view: null }, nfd.context),
    ).toBe('opened');
    expect(nfd.calls).toEqual([
      'isOpenVault /vaults/Cafe\u0301',
      'openAt /vaults/Cafe\u0301',
      'onChange Other null',
      'finish',
    ]);

    const failing = harness({
      dirty: true,
      choices: ['cancel'],
      open: '/vaults/A',
      isOpenFails: true,
    });
    expect(
      await handleOpenRequest({ directory: '/vaults/A', view: 'graph' }, failing.context),
    ).toBe('stayed');
    expect(failing.calls).toEqual(['isOpenVault /vaults/A', 'confirm', 'finish']);
  });
});

describe('queued open requests on an open vault (AC-25.5, CP-B finding 4)', () => {
  it('holds requests while the prompt is open, keeps only the latest and runs it afterwards', async () => {
    let answer: (choice: UnsavedChoice) => void = () => undefined;
    const first = new Promise<UnsavedChoice>((resolve) => {
      answer = resolve;
    });
    const { calls, context, outcomes, offer, settle } = harness({
      dirty: true,
      choices: [first, 'discard'],
    });

    offer({ directory: '/vaults/B', view: null });
    await settle();
    expect(context.busy.current).toBe(true);
    offer({ directory: '/vaults/C', view: null });
    offer({ directory: '/vaults/D', view: 'graph' });
    offer({ directory: '/vaults/E', view: 'graph' });
    expect(calls).toEqual(['confirm']);

    answer('cancel');
    await settle();
    await settle();

    expect(outcomes).toEqual(['stayed', 'opened']);
    expect(calls).toEqual([
      'confirm',
      'finish',
      'confirm',
      'openAt /vaults/E',
      'onChange Other graph',
      'finish',
    ]);
    expect(context.busy.current).toBe(false);
  });

  it('runs a held request after an unrelated vault task ends', async () => {
    const { calls, context, offer, settle } = harness();
    context.busy.current = true;
    offer({ directory: '/vaults/B', view: null });
    offer({ directory: '/vaults/C', view: null });
    expect(calls).toEqual([]);

    context.finish();
    await settle();

    expect(calls).toEqual(['finish', 'openAt /vaults/C', 'onChange Other null', 'finish']);
  });
});
