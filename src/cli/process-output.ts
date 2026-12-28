import type { Writable } from 'node:stream';
import type { CliOutput } from './cli.js';

const CLOSED_READER_CODES = new Set(['EPIPE', 'ENOTCONN']);

export function isBrokenPipe(error: unknown): boolean {
  return CLOSED_READER_CODES.has((error as NodeJS.ErrnoException | null)?.code ?? '');
}

export function processOutput(stdout: Writable, stderr: Writable): CliOutput {
  stdout.on('error', (error) => {
    if (!isBrokenPipe(error)) {
      throw error;
    }
  });
  return {
    out: (line) => {
      if (!stdout.destroyed) {
        stdout.write(`${line}\n`);
      }
    },
    error: (line) => {
      stderr.write(`${line}\n`);
    },
  };
}
