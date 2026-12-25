import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { SynoraEngine } from '../engine/synora-engine.js';
import { UnknownNoteError } from '../graph/errors.js';
import { ScanError } from '../scanner/markdown-scanner.js';
import type { LinkInfo } from '../types/index.js';
import { UnicodeDataNotFoundError } from '../unicode/ucd-reader.js';
import { launchFailure, readCliVersion, unavailableDiagnostic } from './desktop/diagnostics.js';
import { type DesktopUnavailable, detectDesktop, platformAdapter } from './desktop/discover.js';
import type { DownloadDependencies, DownloadOffer } from './desktop/download.js';
import {
  type DesktopDependencies,
  type DesktopRequest,
  launchDetached,
  systemDesktop,
} from './desktop/launch.js';
import {
  checkDirectory,
  defaultViewerLauncher,
  type ViewerLauncher,
  viewerMainScript,
} from './visualize.js';

export interface CliOutput {
  out(line: string): void;
  error(line: string): void;
}

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const EXIT_UNAVAILABLE = 69;

export interface TerminalStreams {
  stdin: { isTTY?: boolean };
  stdout: { isTTY?: boolean };
  stderr: { isTTY?: boolean };
}

export interface CliDependencies {
  launchViewer?: ViewerLauncher;
  desktop?: Partial<DesktopDependencies>;
  cliVersion?: () => string;
  terminal?: TerminalStreams;
  download?: Partial<DownloadDependencies>;
}

export const HELP = `synora - knowledge graph engine for Markdown notes

Usage:
  synora <command> <directory> [arguments]

Commands:
  build <directory>                  build the graph and print a summary
  notes <directory>                  list notes with title, aliases and tags
  edges <directory>                  list directed edges
  links <directory>                  list every wiki-link occurrence and its status
  problems <directory>               list unresolved and ambiguous links
  path <directory> <from> <to>       shortest directed path between two notes
  isolated <directory>               list notes without links
  components <directory>             list weakly connected components
  cycles <directory>                 show one directed cycle, if any
  visualize <directory>              open <directory> in Synora Desktop, in Graph View
  open [directory]                   open <directory> as the vault in Synora Desktop
                                     (also: open --dir <directory>); without a directory,
                                     show the welcome screen, or bring a running Synora
                                     Desktop to the front

Notes are identified by their path relative to <directory>, e.g. CS/Algorithms.md.
Every command builds the graph from <directory> again; nothing is stored between runs.

Synora Desktop is taken from SYNORA_DESKTOP_PATH (an app or executable), a built
repository checkout, or the first compatible app of /Applications/synora.app and
~/Applications/synora.app on macOS, or /opt/synora/synora-desktop on Linux.
open and visualize return once Synora Desktop has started or the request has been
passed to the running Synora Desktop. Exit 0 does not mean the folder was opened:
the app may ask about unsaved changes and reports problems in its own window.

Options:
  -h, --help                         show this help

Exit codes: 0 success, 1 error, 2 usage error, 69 Synora Desktop not available.`;

type Command = (engine: SynoraEngine, output: CliOutput, args: string[]) => void;

function describeLink(link: LinkInfo): string {
  const head = `[${link.status}] ${link.source}  ${link.text}`;
  if (link.status === 'resolved') return `${head} -> ${link.target}`;
  if (link.status === 'ambiguous') return `${head}  candidates: ${link.candidates.join(', ')}`;
  return head;
}

function printList(output: CliOutput, lines: string[], empty: string): void {
  if (lines.length === 0) {
    output.out(empty);
  } else {
    lines.forEach((line) => output.out(line));
  }
}

const COMMANDS: Record<string, { arity: number; run: Command }> = {
  build: {
    arity: 0,
    run: (engine, output) => {
      output.out(`Notes: ${engine.getNotes().length}`);
      output.out(`Edges: ${engine.getEdges().length}`);
      output.out(`Links: ${engine.getLinks().length}`);
      output.out(`Problem links: ${engine.getProblemLinks().length}`);
      output.out(`Diagnostics: ${engine.getDiagnostics().length}`);
    },
  },
  notes: {
    arity: 0,
    run: (engine, output) =>
      printList(
        output,
        engine
          .getNotes()
          .map(
            (note) =>
              `${note.id}  title: ${note.title}  aliases: ${note.aliases.join(', ') || '-'}  tags: ${note.tags.join(', ') || '-'}`,
          ),
        'No notes.',
      ),
  },
  edges: {
    arity: 0,
    run: (engine, output) =>
      printList(
        output,
        engine.getEdges().map((edge) => `${edge.from} -> ${edge.to}`),
        'No edges.',
      ),
  },
  links: {
    arity: 0,
    run: (engine, output) => printList(output, engine.getLinks().map(describeLink), 'No links.'),
  },
  problems: {
    arity: 0,
    run: (engine, output) =>
      printList(output, engine.getProblemLinks().map(describeLink), 'No problem links.'),
  },
  path: {
    arity: 2,
    run: (engine, output, [from, to]) => {
      const path = engine.findShortestPath(from as string, to as string);
      output.out(path === null ? `No path from ${from} to ${to}.` : path.join(' -> '));
    },
  },
  isolated: {
    arity: 0,
    run: (engine, output) => printList(output, engine.getIsolatedNotes(), 'No isolated notes.'),
  },
  components: {
    arity: 0,
    run: (engine, output) =>
      printList(
        output,
        engine
          .getWeaklyConnectedComponents()
          .map((component, index) => `${index + 1}: ${component.join(', ')}`),
        'No components.',
      ),
  },
  cycles: {
    arity: 0,
    run: (engine, output) => {
      const cycle = engine.findCycle();
      output.out(cycle === null ? 'No cycle found.' : `Cycle: ${cycle.join(' -> ')}`);
    },
  },
};

function usageError(output: CliOutput, message: string): number {
  output.error(`Error: ${message}`);
  output.error('Run "synora --help" for usage.');
  return EXIT_USAGE;
}

const OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  dir: { type: 'string' },
} as const;

export function withAbsoluteDirectory(argv: readonly string[], absolute: string): string[] {
  const { tokens } = parseArgs({
    args: [...argv],
    options: OPTIONS,
    allowPositionals: true,
    tokens: true,
  });
  const result = [...argv];
  const option = tokens.filter((token) => token.kind === 'option' && token.name === 'dir').at(-1);
  if (option?.kind === 'option') {
    if (option.inlineValue === true) {
      result[option.index] = `${option.rawName}=${absolute}`;
    } else {
      result[option.index + 1] = absolute;
    }
    return result;
  }
  const directory = tokens.filter((token) => token.kind === 'positional')[1];
  if (directory !== undefined) {
    result[directory.index] = absolute;
  }
  return result;
}

async function visualize(
  directory: string,
  view: DesktopRequest['view'],
  output: CliOutput,
  dependencies: CliDependencies,
  argv: readonly string[],
): Promise<number> {
  const absolute = resolve(directory);
  const problem = checkDirectory(absolute);
  if (problem !== null) {
    output.error(`Error: cannot read directory ${absolute} (${problem})`);
    return EXIT_FAILURE;
  }
  return launch(
    { directory: absolute, view },
    output,
    dependencies,
    withAbsoluteDirectory(argv, absolute),
  );
}

async function runViewer(
  launchViewer: ViewerLauncher,
  request: DesktopRequest,
  output: CliOutput,
): Promise<number> {
  try {
    return await (request.view === null
      ? launchViewer(request.directory)
      : launchViewer(request.directory, request.view));
  } catch (error) {
    output.error(`Error: ${(error as Error).message}`);
    return EXIT_FAILURE;
  }
}

export function offersDownload(
  detection: DesktopUnavailable,
  env: NodeJS.ProcessEnv,
  terminal: TerminalStreams,
): detection is DownloadOffer['detection'] {
  const fixable =
    detection.status === 'missing' ||
    (detection.status === 'incompatible' &&
      detection.candidates.every(({ location }) => location.kind === 'installed'));
  return (
    fixable &&
    env['CI'] === undefined &&
    env['SYNORA_NO_DOWNLOAD'] === undefined &&
    terminal.stdin.isTTY === true &&
    terminal.stdout.isTTY === true &&
    terminal.stderr.isTTY === true
  );
}

async function launch(
  request: DesktopRequest,
  output: CliOutput,
  dependencies: CliDependencies,
  rerunArgs: readonly string[],
): Promise<number> {
  if (dependencies.launchViewer !== undefined) {
    return runViewer(dependencies.launchViewer, request, output);
  }
  const desktop = { ...systemDesktop(viewerMainScript()), ...dependencies.desktop };
  const detection = detectDesktop(desktop);
  switch (detection.status) {
    case 'found': {
      if (detection.location.kind === 'dev') {
        return runViewer(defaultViewerLauncher(), request, output);
      }
      const result = await launchDetached(detection.location, request, desktop);
      if (result.started) {
        return EXIT_OK;
      }
      const { path, executable } = detection.location;
      const hint = platformAdapter(desktop).adapter?.launchHint(path, executable) ?? [];
      launchFailure(detection.location, result.reason, hint).forEach((line) => output.error(line));
      return EXIT_FAILURE;
    }
    case 'invalid-override':
      output.error(`Error: SYNORA_DESKTOP_PATH ${detection.reason}`);
      return EXIT_FAILURE;
    default: {
      const version = (dependencies.cliVersion ?? readCliVersion)();
      let blocker: string[] | null = null;
      if (offersDownload(detection, desktop.env, dependencies.terminal ?? process)) {
        blocker = platformAdapter(desktop).adapter?.downloadBlocker(desktop) ?? null;
        if (blocker === null) {
          const { offerDownload } = await import('./desktop/download.js');
          return offerDownload(
            { detection, version, rerunArgs, output },
            { env: desktop.env, ...dependencies.download },
          );
        }
      }
      unavailableDiagnostic(detection, version, blocker).forEach((line) => output.error(line));
      return EXIT_UNAVAILABLE;
    }
  }
}

export async function runCli(
  argv: string[],
  output: CliOutput,
  dependencies: CliDependencies = {},
): Promise<number> {
  try {
    return await dispatch(argv, output, dependencies);
  } catch (error) {
    if (error instanceof UnicodeDataNotFoundError) {
      output.error(`Error: ${error.message}`);
      return EXIT_FAILURE;
    }
    throw error;
  }
}

async function dispatch(
  argv: string[],
  output: CliOutput,
  dependencies: CliDependencies,
): Promise<number> {
  let positionals: string[];
  let help: boolean;
  let dir: string | undefined;
  try {
    const parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    positionals = parsed.positionals;
    help = parsed.values.help === true;
    dir = parsed.values.dir;
  } catch (error) {
    return usageError(output, (error as Error).message);
  }
  const [name, directory, ...rest] = positionals;
  if (help || argv.length === 0) {
    output.out(HELP);
    return help ? EXIT_OK : EXIT_USAGE;
  }
  if (dir === '' || positionals.slice(1).some((value) => value === '')) {
    return usageError(output, 'a directory or note argument must not be empty');
  }
  if (name === 'open') {
    const targets = [...(dir === undefined ? [] : [dir]), ...positionals.slice(1)];
    if (targets.length > 1) {
      return usageError(output, '"open" takes at most one directory');
    }
    const [target] = targets;
    return target === undefined
      ? launch({ directory: null, view: null }, output, dependencies, argv)
      : visualize(target, null, output, dependencies, argv);
  }
  if (dir !== undefined) {
    return usageError(output, '"--dir" is only used with "open"');
  }
  if (name === 'visualize') {
    if (directory === undefined) {
      return usageError(output, '"visualize" needs a directory');
    }
    if (rest.length !== 0) {
      return usageError(
        output,
        `"visualize" expects 0 argument(s) after the directory, got ${rest.length}`,
      );
    }
    return visualize(directory, 'graph', output, dependencies, argv);
  }
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (command === undefined) {
    return usageError(output, `unknown command "${name ?? ''}"`);
  }
  if (directory === undefined) {
    return usageError(output, `"${name}" needs a directory`);
  }
  if (rest.length !== command.arity) {
    return usageError(
      output,
      `"${name}" expects ${command.arity} argument(s) after the directory, got ${rest.length}`,
    );
  }
  const engine = new SynoraEngine();
  try {
    await engine.build(directory);
    command.run(engine, output, rest);
    return EXIT_OK;
  } catch (error) {
    if (error instanceof ScanError) {
      output.error(`Error: cannot read directory ${error.path} (${error.reason})`);
      return EXIT_FAILURE;
    }
    if (error instanceof UnknownNoteError) {
      output.error(`Error: unknown note "${error.noteId}"`);
      return EXIT_FAILURE;
    }
    throw error;
  }
}
