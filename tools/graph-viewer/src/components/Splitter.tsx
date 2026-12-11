import type { KeyboardEvent, PointerEvent } from 'react';

const KEY_STEP = 16;

interface SplitterProps {
  label: string;
  width: number;
  /** +1 when dragging right (or down) enlarges the panel, -1 when it shrinks it. */
  direction: 1 | -1;
  area?: 's1' | 's3';
  horizontal?: boolean;
  onResize: (width: number) => void;
}

export function Splitter({
  label,
  width,
  direction,
  area,
  horizontal = false,
  onResize,
}: SplitterProps) {
  const [forward, backward] = horizontal ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft'];
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    const start = horizontal ? event.clientY : event.clientX;
    handle.setPointerCapture(event.pointerId);
    const move = (moveEvent: globalThis.PointerEvent) =>
      onResize(width + direction * ((horizontal ? moveEvent.clientY : moveEvent.clientX) - start));
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const sign = event.key === forward ? 1 : event.key === backward ? -1 : 0;
    if (sign !== 0) {
      event.preventDefault();
      onResize(width + direction * sign * KEY_STEP);
    }
  };
  return (
    <div
      className={horizontal ? 'splitter horizontal' : 'splitter'}
      style={area === undefined ? undefined : { gridArea: area }}
      role="separator"
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={startDrag}
      onKeyDown={step}
    />
  );
}
