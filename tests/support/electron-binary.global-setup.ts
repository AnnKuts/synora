import { createRequire } from 'node:module';

export default function setup(): void {
  createRequire(import.meta.url)('electron');
}
