import type { Writable } from 'node:stream';
import type { CliOutput } from './cli.js';

export function isBrokenPipe(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'EPIPE';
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
