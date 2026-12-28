import { once } from 'node:events';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { isBrokenPipe, processOutput } from '../../src/cli/process-output.js';

function sink(): { stream: Writable; chunks: string[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { stream, chunks };
}

function streamError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`write ${code}`), { code, syscall: 'write' });
}

describe('CLI process output', () => {
  it('writes each line with a newline to stdout and stderr', () => {
    const stdout = sink();
    const stderr = sink();
    const output = processOutput(stdout.stream, stderr.stream);

    output.out('first');
    output.error('problem');
    output.out('second');

    expect(stdout.chunks).toEqual(['first\n', 'second\n']);
    expect(stderr.chunks).toEqual(['problem\n']);
  });

  it('stops writing to stdout after EPIPE without raising, and keeps stderr working', async () => {
    const stdout = sink();
    const stderr = sink();
    const output = processOutput(stdout.stream, stderr.stream);
    output.out('before');

    stdout.stream.destroy(streamError('EPIPE'));
    const [error] = (await once(stdout.stream, 'error')) as [Error];
    output.out('after');
    output.error('still reported');

    expect(isBrokenPipe(error)).toBe(true);
    expect(stdout.chunks).toEqual(['before\n']);
    expect(stderr.chunks).toEqual(['still reported\n']);
  });

  it.each(['EIO', 'ENOSPC', 'EBADF'])('rethrows a %s error on stdout', (code) => {
    const stdout = sink();
    processOutput(stdout.stream, sink().stream);
    const error = streamError(code);

    expect(() => stdout.stream.emit('error', error)).toThrow(error);
  });

  it('rethrows a stdout error without a code', () => {
    const stdout = sink();
    processOutput(stdout.stream, sink().stream);
    const error = new Error('stream failed');

    expect(() => stdout.stream.emit('error', error)).toThrow(error);
  });

  it('leaves stderr errors unhandled', () => {
    const stderr = sink();
    processOutput(sink().stream, stderr.stream);

    expect(stderr.stream.listenerCount('error')).toBe(0);
    expect(() => stderr.stream.emit('error', streamError('EPIPE'))).toThrow('write EPIPE');
  });

  it('recognises only EPIPE and ENOTCONN as a closed reader', () => {
    expect(isBrokenPipe(streamError('EPIPE'))).toBe(true);
    expect(isBrokenPipe(streamError('ENOTCONN'))).toBe(true);
    expect(isBrokenPipe(streamError('ENOTSOCK'))).toBe(false);
    expect(isBrokenPipe(streamError(''))).toBe(false);
    expect(isBrokenPipe(new Error('ENOTCONN'))).toBe(false);
    expect(isBrokenPipe(streamError('ECONNRESET'))).toBe(false);
    expect(isBrokenPipe(new Error('EPIPE'))).toBe(false);
    expect(isBrokenPipe(null)).toBe(false);
    expect(isBrokenPipe(undefined)).toBe(false);
  });
});
