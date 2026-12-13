import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useState } from 'react';
import { Icon } from './Icon.js';

const OPENING_FENCE = /^[ \t]*(?:`{3,}|~{3,})[ \t]*([^\s`]*)/;
const COPIED_MS = 1500;

export function fenceLanguage(text: string, start: number): string {
  const newline = text.indexOf('\n', start);
  const line = text.slice(start, newline === -1 ? text.length : newline);
  return OPENING_FENCE.exec(line)?.[1] ?? '';
}

export function copiedText(value: string): string {
  return value.endsWith('\n') ? value.slice(0, -1) : value;
}

export function CodeBlock({ value, language }: { value: string; language: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    navigator.clipboard?.writeText(copiedText(value)).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="md-code-language">{language === '' ? 'Plain text' : language}</span>
        <button
          type="button"
          className="icon-button quiet"
          aria-label={copied ? 'Copied' : 'Copy code'}
          title={copied ? 'Copied' : 'Copy code'}
          onClick={copy}
        >
          <Icon icon={copied ? faCheck : faCopy} />
        </button>
      </div>
      <pre className="md-code">
        <code>{value}</code>
      </pre>
    </div>
  );
}
