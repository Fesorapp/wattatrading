import * as React from "react";

const W_PATH = "M214 286 L348 730 L512 462 L676 730 L810 286";

export function WattMark({ className }: { className?: string }) {
  const gid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 1024 1024" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`wbg-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#141A2E" />
          <stop offset="1" stopColor="#05060C" />
        </linearGradient>
        <linearGradient
          id={`wneon-${gid}`}
          x1="200"
          y1="300"
          x2="820"
          y2="740"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#22D3EE" />
          <stop offset="0.5" stopColor="#A3E635" />
          <stop offset="1" stopColor="#F472B6" />
        </linearGradient>
        <filter id={`wglow-${gid}`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="18" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <mask id={`wmask-${gid}`}>
          <rect width="1024" height="1024" fill="#000" />
          <path d={W_PATH} fill="none" stroke="#fff" strokeWidth="98" strokeLinejoin="miter" />
        </mask>
      </defs>
      <rect width="1024" height="1024" rx="240" fill={`url(#wbg-${gid})`} />
      <circle cx="512" cy="512" r="360" fill="#22D3EE" opacity="0.07" />
      <path
        d="M172 328 L172 172 L328 172"
        fill="none"
        stroke="#22D3EE"
        strokeWidth="22"
        opacity="0.8"
      />
      <path
        d="M852 696 L852 852 L696 852"
        fill="none"
        stroke="#F472B6"
        strokeWidth="22"
        opacity="0.8"
      />
      <path
        d={W_PATH}
        fill="none"
        stroke="#F472B6"
        strokeWidth="76"
        strokeLinejoin="miter"
        opacity="0.5"
        transform="translate(26 0)"
      />
      <path
        d={W_PATH}
        fill="none"
        stroke="#22D3EE"
        strokeWidth="76"
        strokeLinejoin="miter"
        opacity="0.35"
        transform="translate(-22 0)"
      />
      <path
        d={W_PATH}
        fill="none"
        stroke={`url(#wneon-${gid})`}
        strokeWidth="76"
        strokeLinejoin="miter"
        filter={`url(#wglow-${gid})`}
      />
      <g mask={`url(#wmask-${gid})`}>
        <rect x="120" y="500" width="784" height="26" fill="#070812" opacity="0.85" />
        <rect x="120" y="526" width="784" height="9" fill="#22D3EE" opacity="0.95" />
        <rect x="120" y="618" width="784" height="14" fill="#070812" opacity="0.75" />
      </g>
      <circle cx="214" cy="286" r="27" fill="#22D3EE" />
      <circle cx="810" cy="286" r="27" fill="#F472B6" />
      <circle cx="512" cy="462" r="15" fill="#F0ABFC" />
      <path d="M118 286 L187 286" stroke="#22D3EE" strokeWidth="14" opacity="0.75" />
      <path
        d="M837 286 L906 286 L906 356"
        fill="none"
        stroke="#F472B6"
        strokeWidth="14"
        opacity="0.75"
      />
    </svg>
  );
}
