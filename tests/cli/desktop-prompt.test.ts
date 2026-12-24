import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { askYesNo, parseAnswer } from '../../src/cli/desktop/prompt.js';

const QUESTION = 'Download Synora Desktop? (Y/n) ';

function streams(terminal = false) {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = '';
  output.on('data', (chunk: Buffer) => {
    written += chunk.toString('utf8');
  });
  return { input, output, terminal, written: () => written };
}

describe('prompt answers (AC-27.1, AC-27.2)', () => {
  it.each([
    ['y', 'yes'],
    ['Y', 'yes'],
    ['', 'yes'],
    ['  ', 'yes'],
    ['yes', 'yes'],
    ['YES', 'yes'],
    ['n', 'no'],
    ['N', 'no'],
    ['no', 'no'],
    ['No', 'no'],
    ['maybe', null],
    ['yy', null],
    ['0', null],
  ])('parses %j as %s', (text, answer) => {
    expect(parseAnswer(text)).toBe(answer);
  });

  it.each([
    ['y\n', 'yes'],
    ['Y\n', 'yes'],
    ['\n', 'yes'],
    ['n\n', 'no'],
    ['N\n', 'no'],
  ])('answers %j with %s and asks on the output stream', async (typed, answer) => {
    const io = streams();
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write(typed);
    expect(await pending).toBe(answer);
    expect(io.written()).toBe(QUESTION);
  });

  it('treats end of input (Ctrl+D) as no', async () => {
    const io = streams();
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.end();
    expect(await pending).toBe('no');
    expect(io.written()).toBe(`${QUESTION}\n`);
  });

  it('treats Ctrl+D on a terminal as no', async () => {
    const io = streams(true);
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write('\u0004');
    expect(await pending).toBe('no');
  });

  it('reports Ctrl+C on a terminal as interrupted', async () => {
    const io = streams(true);
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write('\u0003');
    expect(await pending).toBe('interrupted');
  });

  it('ends the prompt line after Ctrl+C on a terminal', async () => {
    const io = streams(true);
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write('\u0003');
    expect(await pending).toBe('interrupted');
    expect(io.written()).toContain(QUESTION);
    expect(io.written().endsWith('\n')).toBe(true);
  });

  it('writes nothing more once answered, even if the signal aborts later', async () => {
    const io = streams();
    const controller = new AbortController();
    const pending = askYesNo(QUESTION, io, controller.signal);
    io.input.write('y\n');
    expect(await pending).toBe('yes');
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));
    expect(io.written()).toBe(QUESTION);
  });

  it('reports a SIGINT that aborts the signal as interrupted', async () => {
    const io = streams();
    const controller = new AbortController();
    const pending = askYesNo(QUESTION, io, controller.signal);
    controller.abort();
    expect(await pending).toBe('interrupted');
    io.input.write('y\n');
    expect(io.written()).toBe(`${QUESTION}\n`);
  });

  it('returns interrupted at once when the signal is already aborted', async () => {
    const io = streams();
    const controller = new AbortController();
    controller.abort();
    expect(await askYesNo(QUESTION, io, controller.signal)).toBe('interrupted');
    expect(io.written()).toBe('');
  });

  it('asks again after an unclear answer, then accepts the next one', async () => {
    const io = streams();
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write('maybe\n');
    await new Promise((resolve) => setImmediate(resolve));
    io.input.write('n\n');
    expect(await pending).toBe('no');
    expect(io.written()).toBe(`${QUESTION}Please answer y or n. Download Synora Desktop? (Y/n) `);
  });

  it('stops reading the input after the answer', async () => {
    const io = streams();
    const pending = askYesNo(QUESTION, io, new AbortController().signal);
    io.input.write('n\n');
    expect(await pending).toBe('no');
    expect(io.input.isPaused()).toBe(true);
  });
});
