import { stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { NoteService } from '../note-service.js';
import { type LaunchView, launchView, VIEW_QUERY } from '../src/open-request.js';
import { VAULT_IMAGE_ROUTE } from '../src/vault-image.js';
import type { GraphSnapshot } from '../src/snapshot.js';
import type { WebGL2Status } from '../src/webgl-status.js';

export const APP_SCHEME = 'synora';
export const APP_ORIGIN = `${APP_SCHEME}://app`;
export const RENDERER_ENTRY = `${APP_ORIGIN}/desktop.html`;
export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const LAUNCH_PROTOCOL = 1;
export const LAUNCH_PROTOCOL_FILE = 'launch-protocol.json';
export const DEVELOPMENT_PROFILE = 'synora-dev';

export function launchProtocolFile(version: string): string {
  return `${JSON.stringify({ protocol: LAUNCH_PROTOCOL, version })}\n`;
}

export interface LaunchRequest {
  directory: string | null;
  view: LaunchView | null;
}

function argumentAfter(argv: readonly string[], flag: string): string | null {
  const index = argv.indexOf(flag);
  const value = index === -1 ? undefined : argv[index + 1];
  return value === undefined || value.startsWith('--') ? null : value;
}

export function directoryArgument(argv: readonly string[]): string | null {
  const value = argumentAfter(argv, '--dir');
  return value === null ? null : resolve(value);
}

export interface IncompatibleLaunch {
  directory: null;
  view: null;
  incompatibleProtocol: number;
}

export function launchRequest(source: readonly string[]): LaunchRequest;
export function launchRequest(source: unknown): LaunchRequest | IncompatibleLaunch;
export function launchRequest(source: unknown): LaunchRequest | IncompatibleLaunch {
  if (Array.isArray(source)) {
    const argv = source.filter((item): item is string => typeof item === 'string');
    return { directory: directoryArgument(argv), view: launchView(argumentAfter(argv, '--view')) };
  }
  if (typeof source !== 'object' || source === null) {
    return { directory: null, view: null };
  }
  const record = source as Record<string, unknown>;
  const directory = record['directory'];
  const protocol = record['protocol'];
  if (typeof protocol === 'number' && Number.isFinite(protocol) && protocol !== LAUNCH_PROTOCOL) {
    return { directory: null, view: null, incompatibleProtocol: protocol };
  }
  if (protocol !== LAUNCH_PROTOCOL || typeof directory !== 'string') {
    return { directory: null, view: null };
  }
  return {
    directory: isAbsolute(directory) ? directory : null,
    view: launchView(record['view']),
  };
}

export function secondInstanceRequest(_argv: readonly string[], additionalData: unknown) {
  return launchRequest(additionalData);
}

export function incompatibleLaunchNotice(protocol: number) {
  return {
    type: 'warning' as const,
    message: `A request from another synora version (launch protocol ${protocol}) was ignored.`,
    detail: 'Quit synora and run the command again.',
  };
}

export type LaunchNotice = ReturnType<typeof incompatibleLaunchNotice>;

export interface LaunchTargets {
  showNotice: (notice: LaunchNotice) => void;
  open: (request: { directory: string; view: LaunchView | null }) => void;
}

export function routeLaunch(
  request: LaunchRequest | IncompatibleLaunch,
  targets: LaunchTargets,
): void {
  if ('incompatibleProtocol' in request) {
    targets.showNotice(incompatibleLaunchNotice(request.incompatibleProtocol));
    return;
  }
  if (request.directory !== null) {
    targets.open({ directory: request.directory, view: request.view });
  }
}

async function directoryIdentity(path: string) {
  const info = await stat(path, { bigint: true });
  return info.isDirectory() ? { dev: info.dev, ino: info.ino } : null;
}

export async function isOpenVaultRoot(root: string | null, directory: string): Promise<boolean> {
  if (root === null) {
    return false;
  }
  try {
    const [open, requested] = await Promise.all([
      directoryIdentity(root),
      directoryIdentity(resolve(directory)),
    ]);
    return (
      open !== null &&
      requested !== null &&
      open.dev === requested.dev &&
      open.ino === requested.ino
    );
  } catch {
    return false;
  }
}

export function singleInstanceData(request: LaunchRequest) {
  return { protocol: LAUNCH_PROTOCOL, directory: request.directory, view: request.view };
}

export interface ProfileLocation {
  packaged: boolean;
  explicit: boolean;
  appData: string;
  userData: string;
  defaultNames: readonly string[];
}

export function developmentUserData(location: ProfileLocation): string | null {
  const atDefault = location.defaultNames.some(
    (name) => location.userData === join(location.appData, name),
  );
  return location.packaged || location.explicit || !atDefault
    ? null
    : join(location.appData, DEVELOPMENT_PROFILE);
}

export function rendererUrl(base: string, view: LaunchView | null): string {
  if (view === null) {
    return base;
  }
  const url = new URL(base);
  url.searchParams.set(VIEW_QUERY, view);
  return url.toString();
}

function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.username !== '' || parsed.password !== '') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function rendererFile(root: string, requestUrl: string): string | null {
  if (originOf(requestUrl) !== APP_ORIGIN) {
    return null;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  const file = resolve(root, `.${pathname}`);
  const inside = relative(root, file);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : file;
}

export function vaultImageRequest(requestUrl: string): string | null {
  if (originOf(requestUrl) !== APP_ORIGIN) {
    return null;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  return pathname.startsWith(VAULT_IMAGE_ROUTE) ? pathname.slice(VAULT_IMAGE_ROUTE.length) : null;
}

export function isTrustedSender(
  frameUrl: string | undefined,
  developmentUrl: string | undefined,
): boolean {
  const origin = frameUrl === undefined ? null : originOf(frameUrl);
  if (origin === null) {
    return false;
  }
  return (
    origin === APP_ORIGIN || (developmentUrl !== undefined && origin === originOf(developmentUrl))
  );
}

export interface GraphRequest {
  senderFrame?: { url: string } | null;
}

function checkSender(event: GraphRequest, developmentUrl: string | undefined, what: string): void {
  if (!isTrustedSender(event.senderFrame?.url, developmentUrl)) {
    throw new Error(`${what} requested by an untrusted page`);
  }
}

export function graphRequestHandler(
  snapshot: () => GraphSnapshot | null,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => GraphSnapshot | null {
  return (event, ...args) => {
    checkSender(event, developmentUrl, 'Graph');
    if (args.length !== 0) {
      throw new Error('The graph request takes no arguments');
    }
    return snapshot();
  };
}

export function webgl2StatusRequestHandler(
  status: () => WebGL2Status,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => WebGL2Status {
  return (event, ...args) => {
    checkSender(event, developmentUrl, 'Graphics status');
    if (args.length !== 0) {
      throw new Error('The graphics status request takes no arguments');
    }
    return status();
  };
}

export function vaultRequestHandler<T>(
  action: () => Promise<T>,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => Promise<T> {
  return async (event, ...args) => {
    checkSender(event, developmentUrl, 'Vault');
    if (args.length !== 0) {
      throw new Error('The vault request takes no arguments');
    }
    return action();
  };
}

function strings(args: unknown[], count: number): args is string[] {
  return args.length === count && args.every((arg) => typeof arg === 'string');
}

export function noteRequestHandlers(
  service: Pick<NoteService, 'read' | 'save'>,
  developmentUrl: string | undefined,
) {
  return {
    read: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'Note');
      if (!strings(args, 1)) {
        throw new Error('The note request takes one note id');
      }
      return service.read(args[0] as string);
    },
    save: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'Save');
      if (!strings(args, 3)) {
        throw new Error('The save request takes a note id, a text and a baseline');
      }
      const [id, text, baseline] = args as [string, string, string];
      return service.save(id, text, baseline);
    },
  };
}

export function entryRequestHandlers(
  service: Pick<NoteService, 'folders' | 'createNote' | 'createFolder'>,
  developmentUrl: string | undefined,
) {
  return {
    folders: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'Folders');
      if (args.length !== 0) {
        throw new Error('The folder request takes no arguments');
      }
      return service.folders();
    },
    createNote: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'New note');
      if (!strings(args, 2)) {
        throw new Error('The new note request takes a folder and a name');
      }
      const [folder, name] = args as [string, string];
      return service.createNote(folder, name);
    },
    createFolder: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'New folder');
      if (!strings(args, 2)) {
        throw new Error('The new folder request takes a parent folder and a name');
      }
      const [parent, name] = args as [string, string];
      return service.createFolder(parent, name);
    },
  };
}

export function pathRequestHandler<T>(
  action: (path: string) => Promise<T>,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => Promise<T> {
  return async (event, ...args) => {
    checkSender(event, developmentUrl, 'File');
    if (!strings(args, 1)) {
      throw new Error('The request takes one path');
    }
    return action(args[0] as string);
  };
}

export function duplicateRequestHandler<T>(
  action: (id: string, folder?: string) => Promise<T>,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => Promise<T> {
  return async (event, ...args) => {
    checkSender(event, developmentUrl, 'Duplicate');
    if (strings(args, 1)) {
      return action(args[0] as string);
    }
    if (strings(args, 2)) {
      return action(args[0] as string, args[1] as string);
    }
    throw new Error('The duplicate request takes a note id and an optional folder');
  };
}

export function directoryRequestHandler<T>(
  action: (directory: string) => Promise<T>,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => Promise<T> {
  return async (event, ...args) => {
    checkSender(event, developmentUrl, 'Vault');
    if (!strings(args, 1) || !isAbsolute(args[0] as string)) {
      throw new Error('The vault request takes one absolute directory');
    }
    return action(args[0] as string);
  };
}

export function fileRequestHandlers(
  service: Pick<NoteService, 'renameNote'>,
  reveal: (path: string) => Promise<void>,
  developmentUrl: string | undefined,
) {
  return {
    rename: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'Rename');
      if (!strings(args, 2)) {
        throw new Error('The rename request takes a note id and a name');
      }
      const [id, name] = args as [string, string];
      return service.renameNote(id, name);
    },
    reveal: (event: GraphRequest, ...args: unknown[]) => {
      checkSender(event, developmentUrl, 'Reveal');
      if (!strings(args, 1)) {
        throw new Error('The reveal request takes one path');
      }
      return reveal(args[0] as string);
    },
  };
}
