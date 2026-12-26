import type { Snippet } from './definitions.js';

export function filterSnippets(snippets: readonly Snippet[], query: string): Snippet[] {
  const needle = query.trim().toLowerCase().replace(/^[;/]/, '');
  const prefixed: Snippet[] = [];
  const others: Snippet[] = [];
  for (const snippet of snippets) {
    const { name, description, abbreviation } = snippet;
    if (abbreviation.toLowerCase().startsWith(`;${needle}`)) {
      prefixed.push(snippet);
    } else if (
      [name, description, abbreviation].some((field) => field.toLowerCase().includes(needle))
    ) {
      others.push(snippet);
    }
  }
  return [...prefixed, ...others];
}

export type MenuKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp';

export const MENU_PAGE = 5;

export function firstEnabled(disabled: readonly boolean[]): number {
  const index = disabled.indexOf(false);
  return index === -1 ? 0 : index;
}

function nearestEnabled(disabled: readonly boolean[], from: number, step: 1 | -1): number | null {
  for (let index = from; index >= 0 && index < disabled.length; index += step) {
    if (disabled[index] === false) {
      return index;
    }
  }
  return null;
}

export function moveActive(disabled: readonly boolean[], current: number, key: MenuKey): number {
  const count = disabled.length;
  if (!disabled.includes(false)) {
    return Math.min(Math.max(current, 0), Math.max(count - 1, 0));
  }
  switch (key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const step = key === 'ArrowDown' ? 1 : -1;
      for (let offset = 1; offset <= count; offset += 1) {
        const index = (((current + step * offset) % count) + count) % count;
        if (disabled[index] === false) {
          return index;
        }
      }
      return current;
    }
    case 'Home':
      return nearestEnabled(disabled, 0, 1) ?? current;
    case 'End':
      return nearestEnabled(disabled, count - 1, -1) ?? current;
    case 'PageDown': {
      const target = Math.min(current + MENU_PAGE, count - 1);
      const backward = nearestEnabled(disabled, target, -1);
      return backward !== null && backward > current
        ? backward
        : (nearestEnabled(disabled, target + 1, 1) ?? backward ?? current);
    }
    case 'PageUp': {
      const target = Math.max(current - MENU_PAGE, 0);
      return nearestEnabled(disabled, target, 1) ?? nearestEnabled(disabled, target, -1) ?? current;
    }
    default: {
      const unexpected: never = key;
      return unexpected;
    }
  }
}

export interface MenuPlacementInput {
  caret: { top: number; left: number; lineHeight: number };
  viewport: { width: number; height: number };
  menu: { width: number; height: number };
  gap: number;
}

export interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  maxWidth?: number;
  maxHeight?: number;
}

export function menuPlacement({ caret, viewport, menu, gap }: MenuPlacementInput): MenuPosition {
  const lineBottom = Math.min(Math.max(caret.top, caret.lineHeight), viewport.height);
  const lineTop = Math.max(lineBottom - caret.lineHeight, 0);
  const below = Math.max(viewport.height - lineBottom - gap, 0);
  const above = Math.max(lineTop - gap, 0);
  const width = Math.min(menu.width, viewport.width);
  const left = Math.max(0, Math.min(caret.left, viewport.width - width));
  if (below >= menu.height || below >= above) {
    return { top: lineBottom + gap, left, maxWidth: viewport.width, maxHeight: below };
  }
  return {
    bottom: viewport.height - lineTop + gap,
    left,
    maxWidth: viewport.width,
    maxHeight: above,
  };
}
