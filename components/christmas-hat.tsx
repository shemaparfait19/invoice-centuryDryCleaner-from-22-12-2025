// A small Santa hat that sits on the round logo in the top nav.
// Shown in December only, so it comes off by itself after the season.

export function ChristmasHat({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 52"
      aria-hidden="true"
      className={`pointer-events-none absolute ${className}`}
    >
      {/* hat body */}
      <path
        d="M8 40 C12 22 26 6 44 6 C52 6 57 12 58 20 C55 16 50 15 47 18 C44 24 44 32 46 40 Z"
        fill="#C8102E"
      />
      {/* shadow fold */}
      <path d="M44 6 C52 6 57 12 58 20 C55 16 50 15 47 18 C46 12 45 9 44 6 Z" fill="#9B0B22" />
      {/* fur brim */}
      <rect x="4" y="37" width="46" height="11" rx="5.5" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1" />
      {/* pompom */}
      <circle cx="57" cy="22" r="6" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1" />
    </svg>
  );
}

export const isChristmasSeason = (d = new Date()) => d.getMonth() === 11;
