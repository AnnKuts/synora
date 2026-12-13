import { faTag, faXmark } from '@fortawesome/free-solid-svg-icons';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fitChips } from '../tags.js';
import { Icon } from './Icon.js';

const CHIP_GAP = 4;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface TagChipsProps {
  tags: readonly string[];
  activeTag: string | null;
  onTag: (tag: string) => void;
}

export function TagChips({ tags, activeTag, onTag }: TagChipsProps) {
  const [expanded, setExpanded] = useState(false);
  const [fitting, setFitting] = useState(tags.length);
  const container = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLUListElement>(null);

  useBrowserLayoutEffect(() => {
    const element = container.current;
    const ruler = measure.current;
    if (element === null || ruler === null) {
      return undefined;
    }
    const update = () => {
      const items = [...ruler.children] as HTMLElement[];
      const more = items.pop();
      setFitting(
        fitChips(
          items.map((item) => item.getBoundingClientRect().width),
          element.clientWidth,
          more?.getBoundingClientRect().width ?? 0,
          CHIP_GAP,
        ),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tags]);

  if (tags.length === 0) {
    return null;
  }
  const shown = expanded ? tags.length : fitting;
  const hidden = tags.length - shown;
  return (
    <div className="note-tags" ref={container}>
      <ul className={expanded ? 'tag-row expanded' : 'tag-row'} aria-label="Tags">
        {tags.slice(0, shown).map((tag) => {
          const active = tag === activeTag;
          return (
            <li key={tag}>
              <button
                type="button"
                className={active ? 'tag active' : 'tag'}
                aria-pressed={active}
                title={active ? `Clear the tag filter ${tag}` : `Show notes tagged ${tag}`}
                onClick={() => onTag(tag)}
              >
                {tag}
              </button>
            </li>
          );
        })}
        {hidden > 0 && (
          <li>
            <button
              type="button"
              className="tag more"
              aria-expanded={false}
              onClick={() => setExpanded(true)}
            >
              +{hidden} more
            </button>
          </li>
        )}
        {expanded && fitting < tags.length && (
          <li>
            <button
              type="button"
              className="tag more"
              aria-expanded={true}
              onClick={() => setExpanded(false)}
            >
              Show less
            </button>
          </li>
        )}
      </ul>
      <ul className="tag-row tag-measure" ref={measure} aria-hidden="true">
        {tags.map((tag) => (
          <li key={tag} className="tag">
            {tag}
          </li>
        ))}
        <li className="tag more">+{tags.length} more</li>
      </ul>
    </div>
  );
}

export function ActiveTagChip({ tag, onClear }: { tag: string; onClear: () => void }) {
  return (
    <span className="graph-filter" title={`Notes tagged ${tag}`}>
      <Icon icon={faTag} />
      <span className="graph-filter-label">{tag}</span>
      <button
        type="button"
        className="icon-button"
        aria-label="Clear the tag filter"
        title="Clear the tag filter"
        onClick={onClear}
      >
        <Icon icon={faXmark} />
      </button>
    </span>
  );
}
