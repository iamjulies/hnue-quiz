import React from 'react';

export const TetLanternIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <path d="M12 2.5V4.5" stroke="#fbbf24" strokeWidth="1.6" strokeLinecap="round" />
    <rect x="8.5" y="4.5" width="7" height="2" rx="1" fill="#fbbf24" />
    <rect
      x="5.5"
      y="6.5"
      width="13"
      height="10.5"
      rx="5.2"
      fill="#dc2626"
      stroke="#fbbf24"
      strokeWidth="1.4"
    />
    <path
      d="M12 6.5C10.1 8.8 10.1 14.7 12 17M12 6.5C13.9 8.8 13.9 14.7 12 17"
      stroke="#fde68a"
      strokeWidth="1"
      strokeOpacity="0.85"
    />
    <rect x="8.5" y="17" width="7" height="2" rx="1" fill="#fbbf24" />
    <path
      d="M10.5 19V22M12 19V22.5M13.5 19V22"
      stroke="#fbbf24"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

export const TetEnvelopeIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <rect
      x="5"
      y="3"
      width="14"
      height="18"
      rx="2.6"
      fill="#dc2626"
      stroke="#fbbf24"
      strokeWidth="1.3"
    />
    <path
      d="M5.5 5.2L12 10.5L18.5 5.2"
      stroke="#fde68a"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="13.5" r="2.6" fill="#fbbf24" />
    <rect x="11.2" y="12.7" width="1.6" height="1.6" rx="0.2" fill="#991b1b" />
  </svg>
);

export const TetMinimalBlossomBranch: React.FC<{
  side?: 'left' | 'right';
  variant?: 'dao' | 'mai';
  className?: string;
}> = ({ side = 'left', variant = 'dao', className = '' }) => {
  const petalStroke = variant === 'dao' ? '#fda4af' : '#fbbf24';
  const petalFill = variant === 'dao' ? 'rgba(253, 164, 175, 0.16)' : 'rgba(251, 191, 36, 0.16)';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 130"
      className={`pointer-events-none select-none ${side === 'right' ? '-scale-x-100' : ''} ${className}`}
      fill="none"
    >
      {/* Nhánh mảnh vàng kim mờ */}
      <path
        d="M-6,122 Q44,86 102,74 Q142,66 196,34"
        stroke="#fbbf24"
        strokeWidth="1.35"
        strokeLinecap="round"
        opacity="0.72"
      />
      <path
        d="M64,84 Q90,52 126,28"
        stroke="#fbbf24"
        strokeWidth="1"
        strokeLinecap="round"
        opacity="0.58"
      />
      <path
        d="M126,64 Q154,82 184,88"
        stroke="#fbbf24"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.5"
      />
      {/* Các bông hoa nét mảnh tối giản */}
      {[
        { cx: 56, cy: 76, r: 8.5 },
        { cx: 96, cy: 52, r: 9.5 },
        { cx: 128, cy: 27, r: 7.5 },
        { cx: 158, cy: 52, r: 9 },
        { cx: 188, cy: 35, r: 7 },
        { cx: 176, cy: 86, r: 6.5 },
      ].map((b, idx) => (
        <g key={idx} transform={`translate(${b.cx}, ${b.cy})`}>
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="0"
              cy={-b.r * 0.56}
              rx={b.r * 0.34}
              ry={b.r * 0.48}
              fill={petalFill}
              stroke={petalStroke}
              strokeWidth="0.9"
              transform={`rotate(${deg})`}
            />
          ))}
          <circle r={b.r * 0.18} fill="#fbbf24" opacity="0.8" />
        </g>
      ))}
    </svg>
  );
};

export const TetMinimalLantern: React.FC<{
  className?: string;
  swayDelay?: string;
}> = ({ className = '', swayDelay = '0s' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 44 68"
    fill="none"
    style={{ animationDelay: swayDelay, transformOrigin: '22px 2px' }}
    className={`tet-lantern-sway pointer-events-none select-none ${className}`}
  >
    <line x1="22" y1="0" x2="22" y2="12" stroke="#fbbf24" strokeOpacity="0.65" strokeWidth="1" />
    <rect
      x="16.5"
      y="12"
      width="11"
      height="3"
      rx="1.2"
      stroke="#fbbf24"
      strokeOpacity="0.7"
      strokeWidth="1"
      fill="rgba(251, 191, 36, 0.18)"
    />
    <rect
      x="11"
      y="15"
      width="22"
      height="26"
      rx="10.5"
      fill="rgba(220, 38, 38, 0.24)"
      stroke="#fbbf24"
      strokeOpacity="0.68"
      strokeWidth="1.15"
    />
    <path
      d="M22,15 C17.5,21 17.5,35 22,41 M22,15 C26.5,21 26.5,35 22,41"
      stroke="#fde68a"
      strokeOpacity="0.45"
      strokeWidth="0.9"
    />
    <line x1="12" y1="28" x2="32" y2="28" stroke="#fbbf24" strokeOpacity="0.3" strokeWidth="0.8" />
    <rect
      x="16.5"
      y="41"
      width="11"
      height="3"
      rx="1.2"
      stroke="#fbbf24"
      strokeOpacity="0.7"
      strokeWidth="1"
      fill="rgba(251, 191, 36, 0.18)"
    />
    <path
      d="M19.5,44 L19,58 M22,44 L22,61 M24.5,44 L25,58"
      stroke="#fbbf24"
      strokeOpacity="0.6"
      strokeWidth="1"
      strokeLinecap="round"
    />
  </svg>
);

export const TetCoinCloudWatermark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 240 120"
    className={`pointer-events-none select-none ${className}`}
    fill="none"
  >
    {/* Lưới đồng tiền cổ & mây cách điệu siêu mảnh */}
    {[48, 120, 192].map((cx) => (
      <g key={cx} transform={`translate(${cx}, 60)`}>
        <circle cx="0" cy="0" r="24" stroke="#fbbf24" strokeWidth="1" />
        <circle cx="0" cy="0" r="19" stroke="#fbbf24" strokeWidth="0.6" strokeDasharray="3 3" />
        <rect x="-7" y="-7" width="14" height="14" rx="1" stroke="#fbbf24" strokeWidth="1" />
      </g>
    ))}
    <path
      d="M18,28 C28,18 44,18 52,26 C60,20 74,22 80,30"
      stroke="#fbbf24"
      strokeWidth="1"
      strokeLinecap="round"
    />
    <path
      d="M160,92 C170,82 186,82 194,90 C202,84 216,86 222,94"
      stroke="#fbbf24"
      strokeWidth="1"
      strokeLinecap="round"
    />
  </svg>
);
