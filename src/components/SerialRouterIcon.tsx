interface SerialRouterIconProps {
  className?: string;
}

export function SerialRouterIcon({ className = 'w-6 h-6' }: SerialRouterIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Dual-color simplified serial router mark: Indigo (#5B6EE1) + Cool Sky (#38BDF8) */}
      <path
        d="M3 12H9L13.5 7H19"
        stroke="#5B6EE1"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 12L13.5 17H19"
        stroke="#38BDF8"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="3.5" cy="12" r="2" fill="#5B6EE1" />
      <circle cx="19.5" cy="7" r="2" fill="#5B6EE1" />
      <circle cx="19.5" cy="17" r="2" fill="#38BDF8" />
    </svg>
  );
}
