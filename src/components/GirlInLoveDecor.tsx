import React from 'react';

export const GirlInLovePinkBow: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 40 28"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M20,14 C14,6 4,4 3,11 C2,17 11,18 20,14 Z"
      fill="#fbcfe8"
      stroke="#ec4899"
      strokeOpacity="0.6"
      strokeWidth="1.2"
    />
    <path
      d="M20,14 C26,6 36,4 37,11 C38,17 29,18 20,14 Z"
      fill="#fbcfe8"
      stroke="#ec4899"
      strokeOpacity="0.6"
      strokeWidth="1.2"
    />
    <path
      d="M18,15 L10,25 L15,24 L19,16 Z"
      fill="#f9a8d4"
      stroke="#ec4899"
      strokeOpacity="0.55"
      strokeWidth="1"
    />
    <path
      d="M22,15 L30,25 L25,24 L21,16 Z"
      fill="#f9a8d4"
      stroke="#ec4899"
      strokeOpacity="0.55"
      strokeWidth="1"
    />
    <circle
      cx="20"
      cy="14"
      r="3.2"
      fill="#f472b6"
      stroke="#be185d"
      strokeOpacity="0.45"
      strokeWidth="0.9"
    />
  </svg>
);

export const GirlInLoveWashiTape: React.FC<{
  className?: string;
  variant?: 'gingham' | 'lavender' | 'sky';
}> = ({ className = '', variant = 'gingham' }) => {
  const bg =
    variant === 'lavender'
      ? 'rgba(233, 213, 255, 0.78)'
      : variant === 'sky'
        ? 'rgba(186, 230, 253, 0.78)'
        : 'rgba(251, 207, 232, 0.8)';
  const stripe =
    variant === 'lavender'
      ? 'rgba(192, 132, 252, 0.25)'
      : variant === 'sky'
        ? 'rgba(56, 189, 248, 0.22)'
        : 'rgba(244, 114, 182, 0.26)';
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none rounded-[2px] border border-white/65 shadow-2xs ${className}`}
      style={{
        backgroundColor: bg,
        backgroundImage: `repeating-linear-gradient(45deg, ${stripe} 0 4px, transparent 4px 8px)`,
      }}
    />
  );
};

export const GirlInLoveDaisy: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 28 28"
    className={`pointer-events-none select-none ${className}`}
  >
    <g transform="translate(14,14)">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <ellipse
          key={deg}
          cx="0"
          cy="-7.2"
          rx="2.6"
          ry="5"
          transform={`rotate(${deg})`}
          fill="#ffffff"
          stroke="#f9a8d4"
          strokeWidth="0.7"
        />
      ))}
      <circle cx="0" cy="0" r="3.4" fill="#fde047" stroke="#f59e0b" strokeWidth="0.6" />
    </g>
  </svg>
);

export const GirlInLoveMoonStars: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 32 28"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M16,4 A10,10 0 1,0 25,18 A8,8 0 1,1 16,4 Z"
      fill="#f9a8d4"
      stroke="#ec4899"
      strokeOpacity="0.45"
      strokeWidth="0.8"
    />
    <path d="M24,6 L25,8.5 L27.5,9.5 L25,10.5 L24,13 L23,10.5 L20.5,9.5 L23,8.5 Z" fill="#a855f7" opacity="0.65" />
    <circle cx="8" cy="7" r="1.2" fill="#f472b6" opacity="0.7" />
  </svg>
);
