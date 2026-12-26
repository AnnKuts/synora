import type { MenuItemConstructorOptions } from 'electron';
import { isTrustedSender } from './protocol.js';

export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

export function permissionAllowed(
  permission: string,
  requestingUrl: string | undefined,
  developmentUrl: string | undefined,
): boolean {
  return ALLOWED_PERMISSIONS.has(permission) && isTrustedSender(requestingUrl, developmentUrl);
}

export function permissionHandlers(developmentUrl: string | undefined) {
  return {
    request: (
      _webContents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
      details: { requestingUrl?: string },
    ): void => callback(permissionAllowed(permission, details.requestingUrl, developmentUrl)),
    check: (_webContents: unknown, permission: string, requestingOrigin: string): boolean =>
      permissionAllowed(permission, requestingOrigin, developmentUrl),
    device: (): boolean => false,
  };
}

export interface OpenGrants {
  grant(directory: string): void;
  consume(directory: string): boolean;
}

export const OPEN_GRANT_LIMIT = 8;

export function openGrants(limit = OPEN_GRANT_LIMIT): OpenGrants {
  const granted: string[] = [];
  return {
    grant(directory) {
      granted.push(directory);
      if (granted.length > limit) {
        granted.shift();
      }
    },
    consume(directory) {
      const index = granted.indexOf(directory);
      if (index === -1) {
        return false;
      }
      granted.splice(index, 1);
      return true;
    },
  };
}

export const UNREQUESTED_VAULT_MESSAGE =
  'The vault was not requested by a launch, an open request or the open vault';

export function authorizedOpen<T>(
  grants: OpenGrants,
  isOpenVault: (directory: string) => Promise<boolean>,
  open: (directory: string) => Promise<T>,
): (directory: string) => Promise<T> {
  return async (directory) => {
    if (!grants.consume(directory) && !(await isOpenVault(directory))) {
      throw new Error(UNREQUESTED_VAULT_MESSAGE);
    }
    return open(directory);
  };
}

export function openVaultCheck(
  grants: OpenGrants,
  isOpenVault: (directory: string) => Promise<boolean>,
): (directory: string) => Promise<boolean> {
  return async (directory) => {
    const open = await isOpenVault(directory);
    if (open) {
      grants.consume(directory);
    }
    return open;
  };
}

export function viewMenu(packaged: boolean): MenuItemConstructorOptions {
  if (!packaged) {
    return { role: 'viewMenu' };
  }
  return {
    label: 'View',
    submenu: [
      { role: 'reload' },
      { role: 'forceReload' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  };
}
