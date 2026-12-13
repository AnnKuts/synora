import type { UnsavedChoice } from './desktop-api.js';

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
