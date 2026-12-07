import { toNFC } from '../unicode/normalization.js';

export type KeyNormalizer = (key: string) => string;

export const nfcKey: KeyNormalizer = toNFC;
