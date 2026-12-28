import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { copiedText } from '../src/components/CodeBlock.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

describe('code block language and copied text', () => {
  it('reads the language from the code block node, not the fence text (MD-04b.5)', () => {
    const label = (text: string) =>
      /<span class="md-code-language">([^<]*)<\/span>/.exec(
        renderToStaticMarkup(<MarkdownView text={text} />),
      )?.[1];
    expect(label('```ts\nx\n```')).toBe('ts');
    expect(label('a\n  ~~~ python\nx\n~~~')).toBe('python');
    expect(label('````js title="a"\nx\n````')).toBe('js');
    expect(label('```\nx\n```')).toBe('Plain text');
    expect(label('```')).toBe('Plain text');
  });

  it('copies the code without the final line ending of the block', () => {
    expect(copiedText('a\nb\n')).toBe('a\nb');
    expect(copiedText('')).toBe('');
    expect(copiedText('a\n\n')).toBe('a\n');
  });
});

describe('MarkdownView: code block header', () => {
  it('labels a fenced block with its language and offers copying', () => {
    const html = renderToStaticMarkup(<MarkdownView text={'```ts\nconst a = 1;\n```'} />);

    expect(html).toContain('<span class="md-code-language">ts</span>');
    expect(html).toContain('aria-label="Copy code"');
    expect(html).toContain('<pre class="md-code"><code>const a = 1;\n</code></pre>');
    expect(html).not.toContain('```');
  });

  it('says Plain text without a language and leaves indented code and inline code alone', () => {
    expect(renderToStaticMarkup(<MarkdownView text={'```\nx\n```'} />)).toContain(
      '<span class="md-code-language">Plain text</span>',
    );
    const indented = renderToStaticMarkup(<MarkdownView text={'    x = 1'} />);
    expect(indented).toBe(
      '<div class="markdown"><pre class="md-code"><code>x = 1\n</code></pre></div>',
    );
    expect(renderToStaticMarkup(<MarkdownView text="a `b` c" />)).not.toContain('md-code-header');
  });
});
