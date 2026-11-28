"use client";

import { useId } from "react";

/** Brand mark: a house outline with a pine tree, bright green gradient. */
export function Logo({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7cf5ae" />
          <stop offset="1" stopColor="#1fbf62" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g filter={`url(#${id}-glow)`}>
        <path d="M5 23 L24 7 L43 23" fill="none" stroke={`url(#${id}-g)`} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M10 21 V41 H38 V21" fill="none" stroke={`url(#${id}-g)`} strokeWidth="4.2" strokeLinejoin="round" />
        <path d="M24 17 L31 27 H28 L33 34 H26 V40 H22 V34 H15 L20 27 H17 Z" fill={`url(#${id}-g)`} />
        <path d="M36 9 V16" stroke={`url(#${id}-g)`} strokeWidth="4" strokeLinecap="round" />
      </g>
    </svg>
  );
}
