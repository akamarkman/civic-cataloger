import React from "react";

export function BayAreaLogo({ size = 38 }: { size?: number }) {
  const clipId = `bayLogoClip-${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <circle cx="24" cy="24" r="21" />
        </clipPath>
      </defs>
      <circle cx="24" cy="24" r="21.5" fill="#F9EFE0" stroke="#1B6B54" strokeWidth="1.6" />
      <g clipPath={`url(#${clipId})`}>
        <circle cx="24" cy="23" r="10" fill="#F3D8A8" />
        <g stroke="#E3BC82" strokeWidth="1.2" strokeLinecap="round" opacity="0.65">
          <line x1="24" y1="6" x2="24" y2="10" />
          <line x1="15" y1="9" x2="17" y2="12" />
          <line x1="33" y1="9" x2="31" y2="12" />
          <line x1="9" y1="15" x2="12" y2="17" />
          <line x1="39" y1="15" x2="36" y2="17" />
        </g>
        <path d="M2 31 Q13 24 24 28 T46 29 L46 46 L2 46 Z" fill="#89AE9F" />
        <g stroke="#B86B43" strokeWidth="1.6" strokeLinecap="round" fill="none">
          <line x1="15" y1="15" x2="15" y2="33" />
          <line x1="33" y1="15" x2="33" y2="33" />
          <line x1="13.5" y1="19" x2="16.5" y2="19" strokeWidth="1.2" />
          <line x1="31.5" y1="19" x2="34.5" y2="19" strokeWidth="1.2" />
          <line x1="13.5" y1="24" x2="16.5" y2="24" strokeWidth="1.2" />
          <line x1="31.5" y1="24" x2="34.5" y2="24" strokeWidth="1.2" />
          <path d="M2 27 Q8.5 27 15 16 Q24 29 33 16 Q39.5 27 46 27" strokeWidth="1.4" />
          <line x1="2" y1="28.5" x2="46" y2="28.5" strokeWidth="1.8" />
        </g>
        <rect x="2" y="32" width="44" height="14" fill="#1B6B54" />
        <path d="M8 36 Q14 34.5 20 36 T32 36 T42 36" stroke="#D5EAE2" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
        <path d="M12 40 Q18 38.8 24 40 T36 40" stroke="#D5EAE2" strokeWidth="1.1" strokeLinecap="round" opacity="0.55" />
      </g>
    </svg>
  );
}
