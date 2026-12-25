interface AutoCadMeasureIconProps {
  className?: string;
}

/** AutoCAD-inspired two-point distance & ruler icon for the Measure tool. */
export function AutoCadMeasureIcon({ className = 'h-4 w-4' }: AutoCadMeasureIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Dimension extension lines & double-headed distance arrow */}
      <path d="M4 3v7.5" />
      <path d="M20 3v7.5" />
      <path d="M4.5 6.75h15" />
      <path d="M7.5 4.25L4.5 6.75l3 2.5" />
      <path d="M16.5 4.25l3 2.5-3 2.5" />
      {/* Ruler bar with graduation ticks */}
      <rect x="3" y="13.5" width="18" height="7" rx="1.4" />
      <path d="M7 13.5v3.2" />
      <path d="M10.5 13.5v2.2" />
      <path d="M14 13.5v3.2" />
      <path d="M17.5 13.5v2.2" />
    </svg>
  );
}
