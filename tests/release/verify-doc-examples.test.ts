import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

interface MarkerOptions {
  skip: boolean;
  id: string | undefined;
  after: string | undefined;
  output: boolean;
  values: boolean;
  cli: boolean;
}

interface Example {
  id: string;
  file: string;
  line: number;
  codeLine: number;
  language: 'js' | 'ts' | 'cli';
  lines: string[];
  after: string | undefined;
  output: boolean;
  values: boolean;
}

interface Expectation {
  kind: 'exact' | 'includes';
  text: string;
  location: string;
}

interface Segment {
  start: number;
  count: number;
  file: string;
  line: number;
}

interface TranscriptCommand {
  location: string;
  line: number;
  args: string[];
  expected: string[];
}

interface DocExamplesModule {
  DOC_FILES: readonly string[];
  parseMarker(body: string, location: string): { options: MarkerOptions; errors: string[] };
  extractExamples(markdown: string, file: string): { examples: Example[]; errors: string[] };
  findLineComment(line: string): number;
  parseExpectations(example: Example): Expectation[];
  applyValues(example: Example): { lines: string[]; wrapped: number };
  validateExamples(examples: Example[]): { errors: string[]; byId: Map<string, Example> };
  buildProgram(
    example: Example,
    byId: Map<string, Example>,
  ): { source: string; segments: Segment[]; expectations: Expectation[] };
  mapLine(segments: Segment[], line: number): string | undefined;
  remapLocations(text: string, generated: Map<string, Segment[]>): string;
  formatDocValue(value: unknown, nested?: boolean): string;
  formatDocLine(values: unknown[]): string;
  compareOutput(expectations: Expectation[], stdout: string, location: string): string[];
  parseTranscript(example: Example): { commands: TranscriptCommand[]; errors: string[] };
  compareTranscript(command: TranscriptCommand, stdout: string): string[];
  collectExamples(root?: string): { examples: Example[]; byId: Map<string, Example>; errors: string[] };
}

let tool: DocExamplesModule;

beforeAll(async () => {
  const url = new URL('../../tools/release/verify-doc-examples.mjs', import.meta.url).href;
  tool = (await import(url)) as DocExamplesModule;
});

const fence = '```';

function doc(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

function extractOne(markdown: string): Example {
  const { examples, errors } = tool.extractExamples(markdown, 'guide.md');
  expect(errors).toEqual([]);
  expect(examples).toHaveLength(1);
  return examples[0] as Example;
}

describe('doc-example markers', () => {
  it('parses flags and named options and rejects unknown or malformed ones', () => {
    expect(tool.parseMarker(' id=quick-start output ', 'a.md:3')).toEqual({
      options: { skip: false, id: 'quick-start', after: undefined, output: true, values: false, cli: false },
      errors: [],
    });
    expect(tool.parseMarker('after=base output values', 'a.md:3').options).toMatchObject({
      after: 'base',
      output: true,
      values: true,
    });
    expect(tool.parseMarker('outptu', 'a.md:3').errors).toEqual(['a.md:3: unknown doc-example option "outptu"']);
    expect(tool.parseMarker('name=x', 'a.md:3').errors).toEqual(['a.md:3: unknown doc-example option "name"']);
    expect(tool.parseMarker('id=Bad_Id', 'a.md:4').errors).toEqual([
      'a.md:4: doc-example id "Bad_Id" must match /^[a-z0-9][a-z0-9-]*$/',
    ]);
    expect(tool.parseMarker('values', 'a.md:5').errors).toEqual(['a.md:5: doc-example values requires output']);
    expect(tool.parseMarker('skip output', 'a.md:6').errors).toEqual(['a.md:6: doc-example skip takes no other options']);
    expect(tool.parseMarker('cli output', 'a.md:7').errors).toEqual(['a.md:7: doc-example cli takes only id']);
  });

  it('extracts only marked blocks, with the fence line, code line, language and default id', () => {
    const markdown = doc(
      '# Guide',
      '',
      '<!-- doc-example output -->',
      '',
      `${fence}ts`,
      "import { SynoraEngine } from 'synora';",
      'console.log(1); // 1',
      fence,
      '',
      `${fence}sh`,
      'npm install synora',
      fence,
      '',
      '<!-- doc-example skip -->',
      `${fence}js`,
      "console.log('prose');",
      fence,
    );
    const { examples, errors } = tool.extractExamples(markdown, 'docs/guides/Guide.md');

    expect(errors).toEqual([]);
    expect(examples).toEqual([
      {
        id: 'guide-5',
        file: 'docs/guides/Guide.md',
        line: 5,
        codeLine: 6,
        language: 'ts',
        lines: ["import { SynoraEngine } from 'synora';", 'console.log(1); // 1'],
        after: undefined,
        output: true,
        values: false,
      },
    ]);
  });

  it('reports an unmarked js or ts block, a marker without a block and a marker on a non-code block', () => {
    const markdown = doc(
      `${fence}js`,
      'run();',
      fence,
      '<!-- doc-example -->',
      'Some prose.',
      '<!-- doc-example -->',
      `${fence}sh`,
      'ls',
      fence,
      '<!-- doc-example cli -->',
      `${fence}ts`,
      'x;',
      fence,
      '<!-- doc-example missing end',
      '<!-- doc-example -->',
    );
    const { examples, errors } = tool.extractExamples(markdown, 'g.md');

    expect(examples).toEqual([]);
    expect(errors).toEqual([
      'g.md:1: js code block has no marker; add <!-- doc-example --> (runnable) or <!-- doc-example skip --> before it',
      'g.md:4: doc-example marker is not followed by a fenced code block (found text at line 5)',
      'g.md:7: doc-example needs a js or ts block, found "sh"',
      'g.md:11: doc-example cli needs a text, console or shell-session block, found "ts"',
      'g.md:14: doc-example marker must be a single-line HTML comment',
      'g.md:15: doc-example marker is not followed by a fenced code block',
    ]);
  });

  it('keeps fence contents verbatim, including marker-like text and shorter inner fences', () => {
    const example = extractOne(
      doc(
        '<!-- doc-example -->',
        '````js',
        '// <!-- doc-example -->',
        fence,
        'done();',
        '````',
      ),
    );

    expect(example.lines).toEqual(['// <!-- doc-example -->', fence, 'done();']);
    expect(tool.extractExamples(doc('~~~ts', 'unmarked();', '```'), 'h.md').errors).toEqual([
      'h.md:1: code block is not closed',
    ]);
  });

  it('validates ids, after references and output comments across examples', () => {
    const base = extractOne(doc('<!-- doc-example id=base -->', `${fence}js`, 'const a = 1;', fence));
    const chained = { ...base, id: 'chained', line: 20, after: 'base' };
    const errors = tool.validateExamples([
      base,
      { ...base, line: 9 },
      { ...base, id: 'b', line: 30, after: 'nope' },
      { ...chained, id: 'c', line: 40, after: 'chained' },
      chained,
      { ...base, id: 'd', line: 50, output: true },
      { ...base, id: 'e', line: 60, output: true, lines: ['f(); // 1', '// Includes: 2'] },
      { ...base, id: 'f', line: 70, output: true, values: true, lines: ['console.log(1); // 1'] },
      { ...base, id: 'g', line: 80, language: 'js', after: 'h' },
      { ...base, id: 'h', line: 90, language: 'ts' },
    ]).errors;

    expect(errors).toEqual([
      'guide.md:9: duplicate doc-example id "base" (first at guide.md:2)',
      'guide.md:30: after=nope names no doc-example',
      'guide.md:40: after=chained must name an example without after',
      'guide.md:50: output is set but the block has no // comment to compare',
      'guide.md:60: output mixes exact comments with "Includes:" comments',
      'guide.md:70: values is set but no call statement is followed by a // comment',
      'guide.md:80: after=h must name a js example (or a ts example for a ts block)',
    ]);
  });
});

describe('expected output comments', () => {
  it('finds line comments outside string literals only', () => {
    expect(tool.findLineComment("console.log('a // b'); // c")).toBe(23);
    expect(tool.findLineComment('const url = "https://x"; ')).toBe(-1);
    expect(tool.findLineComment('const t = `it\\`s // no`;')).toBe(-1);
    expect(tool.findLineComment("const s = 'it\\'s'; // yes")).toBe(19);
    expect(tool.findLineComment('// whole line')).toBe(0);
  });

  it('turns trailing and standalone comments into expectations with their doc line', () => {
    const example = extractOne(
      doc(
        '<!-- doc-example output -->',
        `${fence}js`,
        'console.log(engine.size); // 7',
        'console.log(path);',
        "// ['a.md', 'b.md']",
        'for (const x of xs) console.log(x);',
        '// Includes: a.md A',
        fence,
      ),
    );

    expect(tool.parseExpectations(example)).toEqual([
      { kind: 'exact', text: '7', location: 'guide.md:3' },
      { kind: 'exact', text: "['a.md', 'b.md']", location: 'guide.md:5' },
      { kind: 'includes', text: 'a.md A', location: 'guide.md:7' },
    ]);
    expect(tool.parseExpectations({ ...example, output: false })).toEqual([]);
  });

  it('wraps only bare call statements that are followed by a comment when values is set', () => {
    const example = extractOne(
      doc(
        '<!-- doc-example output values -->',
        `${fence}ts`,
        "engine.findShortestPath('A.md', 'B.md');",
        "// ['A.md', 'B.md']",
        'engine.build(dir);',
        'const x = f();',
        '// 1',
        '  g.h(1); // 2',
        '  g.h(2);',
        '  // 3',
        fence,
      ),
    );

    expect(tool.applyValues(example)).toEqual({
      lines: [
        "console.log(engine.findShortestPath('A.md', 'B.md'));",
        "// ['A.md', 'B.md']",
        'engine.build(dir);',
        'const x = f();',
        '// 1',
        '  g.h(1); // 2',
        '  console.log(g.h(2));',
        '  // 3',
      ],
      wrapped: 2,
    });
    expect(tool.applyValues({ ...example, values: false }).wrapped).toBe(0);
  });

  it('formats logged values in the style the docs use', () => {
    expect(tool.formatDocLine([7, 'plain text', true, null, undefined, 10n])).toBe('7 plain text true null undefined 10n');
    expect(tool.formatDocLine([['Graph.md', "it's", 'a\\b'], []])).toBe("['Graph.md', 'it\\'s', 'a\\\\b'] []");
    expect(tool.formatDocValue({ inDegree: 1, 'out-degree': [2, { x: 'y' }] })).toBe(
      "{ inDegree: 1, 'out-degree': [2, { x: 'y' }] }",
    );
    expect(tool.formatDocValue({})).toBe('{}');
    expect(tool.formatDocValue(new Map([['k', 1]]))).toBe("Map(1) { 'k' => 1 }");
  });

  it('compares exact expectations in order, ignoring only whitespace, and names the failing line', () => {
    const expectations: Expectation[] = [
      { kind: 'exact', text: '8 5', location: 'api.md:10' },
      { kind: 'exact', text: "['a', 'b']", location: 'api.md:12' },
      { kind: 'exact', text: "['c']", location: 'api.md:13' },
    ];

    expect(tool.compareOutput(expectations, "8 5\n['a',\n  'b'] ['c']\n", 'api.md:8')).toEqual([]);
    expect(tool.compareOutput(expectations, "8 6\n['a', 'b']\n['c']\n", 'api.md:8')).toEqual([
      'api.md:10: expected output "8 5", actual output continues with "8 6 [\'a\', \'b\'] [\'c\']"',
    ]);
    expect(tool.compareOutput(expectations, '8 5\n', 'api.md:8')).toEqual([
      'api.md:12: expected output "[\'a\', \'b\']", actual output continues with "(no more output)"',
    ]);
    expect(tool.compareOutput(expectations, "8 5\n['a', 'b']\n['c']\nextra\n", 'api.md:8')).toEqual([
      'api.md:8: unexpected extra output "extra"',
    ]);
    expect(tool.compareOutput(expectations.slice(0, 1), '8 55\n', 'api.md:8')).toEqual([
      'api.md:10: expected output "8 5", actual output continues with "8 55"',
    ]);
  });

  it('checks Includes expectations against whole output lines', () => {
    const includes: Expectation[] = [{ kind: 'includes', text: 'Graph.md Graph Theory', location: 'api.md:20' }];

    expect(tool.compareOutput(includes, 'Index.md Index\nGraph.md  Graph Theory\n', 'api.md:18')).toEqual([]);
    expect(tool.compareOutput(includes, 'Graph.md Graph Theory 2\n', 'api.md:18')).toEqual([
      'api.md:20: expected an output line "Graph.md Graph Theory", got:\nGraph.md Graph Theory 2\n',
    ]);
  });
});

describe('programs and locations', () => {
  const markdown = doc(
    '<!-- doc-example id=start output -->',
    `${fence}js`,
    "import { SynoraEngine } from 'synora';",
    'console.log(1); // 1',
    fence,
    '',
    '<!-- doc-example after=start output values -->',
    `${fence}ts`,
    'engine.findCycle();',
    '// null',
    fence,
    '',
    '<!-- doc-example after=start output -->',
    `${fence}ts`,
    'for (const n of notes) console.log(n);',
    '// Includes: a',
    fence,
    '',
    '<!-- doc-example after=start -->',
    `${fence}ts`,
    'run();',
    fence,
  );

  it('prefixes the base example, maps generated lines back to the docs and keeps expectations consistent', () => {
    const { examples } = tool.extractExamples(markdown, 'api.md');
    const { byId, errors } = tool.validateExamples(examples);
    expect(errors).toEqual([]);
    const [start, values, includes, plain] = examples as [Example, Example, Example, Example];
    const program = tool.buildProgram(values, byId);

    expect(start.id).toBe('start');
    expect(program.source).toBe(
      "import { SynoraEngine } from 'synora';\nconsole.log(1); // 1\nconsole.log(engine.findCycle());\n// null\n",
    );
    expect(program.segments).toEqual([
      { start: 1, count: 2, file: 'api.md', line: 3 },
      { start: 3, count: 2, file: 'api.md', line: 9 },
    ]);
    expect(program.expectations.map((entry) => `${entry.location} ${entry.text}`)).toEqual([
      'api.md:4 1',
      'api.md:10 null',
    ]);
    expect(tool.buildProgram(includes, byId).expectations.map((entry) => entry.location)).toEqual(['api.md:16']);
    expect(tool.buildProgram(plain, byId).expectations).toEqual([]);
    expect(tool.mapLine(program.segments, 3)).toBe('api.md:9');
    expect(tool.mapLine(program.segments, 5)).toBeUndefined();
  });

  it('rewrites tsc and Node stack locations of generated files to doc locations', () => {
    const generated = new Map([
      [
        'api-9.mts',
        [
          { start: 1, count: 2, file: 'api.md', line: 3 },
          { start: 3, count: 2, file: 'api.md', line: 9 },
        ],
      ],
    ]);

    expect(
      tool.remapLocations(
        "runs/api-9/api-9.mts(3,8): error TS2322: x\n    at file:///tmp/c/runs/api-9/api-9.mts:2:5\nother.mts(3,1)\napi-9.mts:99",
        generated,
      ),
    ).toBe('api.md:9:8: error TS2322: x\n    at api.md:4:5\nother.mts(3,1)\napi-9.mts:99');
  });
});

describe('CLI transcripts', () => {
  const transcript = (): Example =>
    extractOne(
      doc(
        '<!-- doc-example cli -->',
        `${fence}text`,
        '$ synora build ./examples/notes',
        'Notes: 7',
        'Edges:  5',
        '',
        '$ synora path ./examples/notes A.md B.md',
        'A.md -> B.md',
        fence,
      ),
    );

  it('splits commands and their exact expected lines', () => {
    expect(tool.parseTranscript(transcript())).toEqual({
      commands: [
        { location: 'guide.md:3', line: 3, args: ['build', './examples/notes'], expected: ['Notes: 7', 'Edges:  5'] },
        { location: 'guide.md:7', line: 7, args: ['path', './examples/notes', 'A.md', 'B.md'], expected: ['A.md -> B.md'] },
      ],
      errors: [],
    });
    expect(
      tool.parseTranscript({ ...transcript(), lines: ['output first', '$ npx other', "$ synora path 'a b'"] }).errors,
    ).toEqual([
      'guide.md:3: transcript output before the first "$ synora" command',
      'guide.md:4: transcript command must start with "synora"',
      'guide.md:5: transcript arguments cannot be quoted',
    ]);
    expect(tool.parseTranscript({ ...transcript(), lines: [] }).errors).toEqual([
      'guide.md:2: transcript has no "$ synora" command',
    ]);
  });

  it('compares transcript output exactly, including inner whitespace, and names the doc line', () => {
    const [build] = tool.parseTranscript(transcript()).commands as [TranscriptCommand];

    expect(tool.compareTranscript(build, 'Notes: 7\nEdges:  5\n')).toEqual([]);
    expect(tool.compareTranscript(build, 'Notes: 7\nEdges: 5\n')).toEqual([
      'guide.md:5: synora build ./examples/notes output line 2 differs\n  expected: "Edges:  5"\n  actual:   "Edges: 5"',
    ]);
    expect(tool.compareTranscript(build, 'Notes: 7\nEdges:  5\nLinks: 7\n')).toEqual([
      'guide.md:6: synora build ./examples/notes output line 3 differs\n  expected: null\n  actual:   "Links: 7"',
    ]);
    expect(tool.compareTranscript(build, '')).toEqual([
      'guide.md:4: synora build ./examples/notes output line 1 differs\n  expected: "Notes: 7"\n  actual:   null',
    ]);
  });
});

describe('the repository documentation', () => {
  it('has valid markers and marks every js and ts block of the checked docs', () => {
    const { examples, errors } = tool.collectExamples();

    expect(errors).toEqual([]);
    expect(tool.DOC_FILES).toEqual(['README.md', 'docs/reference/api.md', 'docs/guides/getting-started.md']);
    expect(examples.find((example) => example.id === 'quick-start')?.output).toBe(true);
    expect(examples.filter((example) => example.language === 'cli').map((example) => example.file)).toEqual([
      'README.md',
    ]);
    const marked = tool.DOC_FILES.reduce(
      (count, file) => count + (readFileSync(file, 'utf8').match(/^<!-- doc-example\b/gm) ?? []).length,
      0,
    );
    expect(examples.length).toBe(marked);
  });
});
