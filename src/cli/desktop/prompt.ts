import { createInterface } from 'node:readline/promises';

export type Answer = 'yes' | 'no' | 'interrupted';

export interface PromptStreams {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
  terminal: boolean;
}

const YES = new Set(['', 'y', 'yes']);
const NO = new Set(['n', 'no']);

export function parseAnswer(text: string): Answer | null {
  const answer = text.trim().toLowerCase();
  if (YES.has(answer)) return 'yes';
  if (NO.has(answer)) return 'no';
  return null;
}

export function askYesNo(
  question: string,
  streams: PromptStreams,
  signal: AbortSignal,
): Promise<Answer> {
  return new Promise((resolvePromise) => {
    const rl = createInterface({
      input: streams.input,
      output: streams.output,
      terminal: streams.terminal,
    });
    let settled = false;
    const finish = (answer: Answer): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      rl.close();
      resolvePromise(answer);
    };
    const onAbort = (): void => {
      streams.output.write('\n');
      finish('interrupted');
    };
    if (signal.aborted) {
      finish('interrupted');
      return;
    }
    signal.addEventListener('abort', onAbort);
    rl.on('SIGINT', () => {
      streams.output.write('\n');
      finish('interrupted');
    });
    rl.on('close', () => {
      if (!settled) streams.output.write('\n');
      finish('no');
    });
    const ask = (prompt: string): void => {
      rl.question(prompt).then(
        (text) => {
          const answer = parseAnswer(text);
          if (answer === null) {
            ask('Please answer y or n. Download Synora Desktop? (Y/n) ');
          } else {
            finish(answer);
          }
        },
        () => finish('no'),
      );
    };
    ask(question);
  });
}
