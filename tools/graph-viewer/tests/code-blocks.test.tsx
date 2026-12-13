import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { copiedText, fenceLanguage } from '../src/components/CodeBlock.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

describe('code block language and copied text', () => {
  it('reads the language from the opening fence of the source', () => {
    expect(fenceLanguage('```ts\nx\n```', 0)).toBe('ts');
    expect(fenceLanguage('a\n  ~~~ python\nx\n~~~', 2)).toBe('python');
    expect(fenceLanguage('````js title="a"\nx\n````', 0)).toBe('js');
    expect(fenceLanguage('```\nx\n```', 0)).toBe('');
    expect(fenceLanguage('```', 0)).toBe('');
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
