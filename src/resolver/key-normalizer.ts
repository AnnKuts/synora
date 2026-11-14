export type KeyNormalizer = (key: string) => string;

export const exactKey: KeyNormalizer = (key) => key;
