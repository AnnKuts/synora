import {
  faBold,
  faCode,
  faEllipsis,
  faFileCode,
  faHeading,
  faHighlighter,
  faItalic,
  faListOl,
  faListUl,
  faQuoteLeft,
  faSquareCheck,
  faStrikethrough,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';
import { useState } from 'react';
import type { Format } from '../editor/format.js';
import { Icon } from './Icon.js';

interface Control {
  format: Format;
  icon: IconDefinition;
  label: string;
}

const MOD = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+';

const PRIMARY: Control[] = [
  { format: 'bold', icon: faBold, label: `Bold (${MOD}B)` },
  { format: 'italic', icon: faItalic, label: `Italic (${MOD}I)` },
  { format: 'strike', icon: faStrikethrough, label: `Strikethrough (${MOD}⇧X)` },
  { format: 'highlight', icon: faHighlighter, label: `Highlight (${MOD}⇧H)` },
  { format: 'heading', icon: faHeading, label: 'Heading' },
  { format: 'bullet', icon: faListUl, label: `Bulleted list (${MOD}⇧8)` },
  { format: 'task', icon: faSquareCheck, label: `Checklist (${MOD}⇧9)` },
];

const MORE: Control[] = [
  { format: 'numbered', icon: faListOl, label: `Numbered list (${MOD}⇧7)` },
  { format: 'quote', icon: faQuoteLeft, label: `Quote (${MOD}⇧.)` },
  { format: 'code', icon: faCode, label: `Inline code (${MOD}E)` },
  { format: 'codeBlock', icon: faFileCode, label: 'Code block' },
];

export function FormatBar({
  position,
  disabled,
  onFormat,
}: {
  position: { top: number; left: number };
  disabled: boolean;
  onFormat: (format: Format) => void;
}) {
  const [more, setMore] = useState(false);
  const button = ({ format, icon, label }: Control) => (
    <button
      key={format}
      type="button"
      className="icon-button quiet"
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onFormat(format)}
    >
      <Icon icon={icon} />
    </button>
  );
  return (
    <div className="format-bar" role="toolbar" aria-label="Formatting" style={position}>
      {PRIMARY.map(button)}
      {more && MORE.map(button)}
      <button
        type="button"
        className="icon-button quiet"
        aria-label={more ? 'Fewer formatting options' : 'More formatting options'}
        aria-expanded={more}
        title={more ? 'Fewer formatting options' : 'More formatting options'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setMore((current) => !current)}
      >
        <Icon icon={faEllipsis} />
      </button>
    </div>
  );
}
