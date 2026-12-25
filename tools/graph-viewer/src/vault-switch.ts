import type { UnsavedChoice, VaultOpenResult } from './desktop-api.js';
import type { LaunchView, OpenRequest } from './open-request.js';
import type { GraphSnapshot } from './snapshot.js';

export async function mayLeaveVault(
  dirty: boolean,
  confirm: () => Promise<UnsavedChoice>,
  save: () => Promise<boolean>,
): Promise<boolean> {
  if (!dirty) {
    return true;
  }
  const choice = await confirm();
  if (choice === 'cancel') {
    return false;
  }
  return choice === 'discard' ? true : save();
}

export interface Flag {
  current: boolean;
}

export interface OpenRequestContext {
  busy: Flag;
  left: Flag;
  dirty: boolean;
  confirm: () => Promise<UnsavedChoice>;
  save: () => Promise<boolean>;
  openAt: (directory: string) => Promise<VaultOpenResult>;
  isOpenVault?: ((directory: string) => Promise<boolean>) | undefined;
  showView: (view: LaunchView | null) => void;
  onChange: (snapshot: GraphSnapshot, view: LaunchView | null) => void;
  finish: () => void;
}

export type OpenRequestOutcome = 'busy' | 'shown' | 'stayed' | 'opened' | 'failed';

export async function handleOpenRequest(
  request: OpenRequest,
  context: OpenRequestContext,
): Promise<OpenRequestOutcome> {
  if (context.busy.current) {
    return 'busy';
  }
  context.busy.current = true;
  try {
    if (!context.left.current) {
      const isOpen = context.isOpenVault;
      if (isOpen !== undefined && (await isOpen(request.directory).catch(() => false))) {
        context.showView(request.view);
        return 'shown';
      }
      if (!(await mayLeaveVault(context.dirty, context.confirm, context.save))) {
        return 'stayed';
      }
    }
    const result = await context.openAt(request.directory).catch(() => null);
    if (result === null || !result.ok) {
      return 'failed';
    }
    context.left.current = true;
    context.onChange(result.snapshot, request.view);
    return 'opened';
  } finally {
    context.finish();
  }
}
