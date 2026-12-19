import * as React from "react";

export function WattMark({ className }: { className?: string }) {
  const gid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 1024 1024" className={className} aria-hidden="true">
      <defs>
        <linearGradient
          id={`watt-${gid}`}
          x1="246"
          y1="318"
          x2="778"
          y2="726"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#22C55E" />
          <stop offset="0.55" stopColor="#4ADE80" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="240" fill="#0C0F14" />
      <circle cx="512" cy="512" r="330" fill="#22C55E" opacity="0.1" />
      <path
        d="M246 318 L362 726 L512 438 L662 726 L778 318"
        fill="none"
        stroke={`url(#watt-${gid})`}
        strokeWidth="94"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="778" cy="300" r="38" fill="#F59E0B" />
    </svg>
  );
}
