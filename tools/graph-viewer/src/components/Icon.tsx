import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

export function Icon({
  icon,
  className,
}: {
  icon: IconDefinition;
  className?: string | undefined;
}) {
  const [width, height, , , path] = icon.icon;
  return (
    <svg
      className={className === undefined ? 'icon' : `icon ${className}`}
      data-icon={icon.iconName}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      {(Array.isArray(path) ? path : [path]).map((d) => (
        <path key={d} fill="currentColor" d={d} />
      ))}
    </svg>
  );
}
