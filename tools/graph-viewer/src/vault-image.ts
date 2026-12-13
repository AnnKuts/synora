export const VAULT_IMAGE_ROUTE = '/vault/';

export const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function vaultImagePath(noteId: string, destination: string): string | null {
  let target: string;
  try {
    target = decodeURIComponent(destination.split(/[?#]/)[0] ?? '');
  } catch {
    return null;
  }
  if (target === '' || SCHEME.test(target) || target.startsWith('/') || target.includes('\\')) {
    return null;
  }
  const segments = noteId.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') {
      if (segments.pop() === undefined) {
        return null;
      }
    } else if (segment !== '.' && segment !== '') {
      segments.push(segment);
    }
  }
  const path = segments.join('/');
  return IMAGE_EXTENSION.test(path) ? path : null;
}
