import React from 'react';

export const PetalTopGarlandSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 1440 76"
    preserveAspectRatio="none"
    className={`pointer-events-none select-none ${className}`}
  >
    {/* Champagne / rose-gold curved botanical vine */}
    <path
      d="M0,18 Q360,52 720,26 T1440,18"
      fill="none"
      stroke="#d8b8c0"
      strokeWidth="1.6"
      opacity="0.85"
    />
    <path
      d="M0,24 Q360,56 720,30 T1440,24"
      fill="none"
      stroke="#e6ced4"
      strokeWidth="0.9"
      strokeDasharray="4 6"
      opacity="0.7"
    />
    {/* Left & right eucalyptus leaves along the vine */}
    {[
      { x: 110, y: 26, rot: -18, flip: false },
      { x: 240, y: 36, rot: 14, flip: true },
      { x: 410, y: 39, rot: -12, flip: false },
      { x: 560, y: 32, rot: 16, flip: true },
      { x: 880, y: 32, rot: -16, flip: false },
      { x: 1030, y: 39, rot: 12, flip: true },
      { x: 1200, y: 36, rot: -14, flip: false },
      { x: 1330, y: 26, rot: 18, flip: true },
    ].map((leaf, i) => (
      <g
        key={i}
        transform={`translate(${leaf.x}, ${leaf.y}) rotate(${leaf.rot}) scale(${leaf.flip ? -1 : 1}, 1)`}
      >
        <ellipse
          cx="10"
          cy="0"
          rx="10"
          ry="4.5"
          fill="#c4d6c8"
          fillOpacity="0.65"
          stroke="#8fa896"
          strokeWidth="0.8"
        />
        <line x1="0" y1="0" x2="18" y2="0" stroke="#7d9885" strokeWidth="0.6" opacity="0.7" />
      </g>
    ))}
    {/* Center rose blossom */}
    <g transform="translate(720, 27)">
      <circle cx="0" cy="0" r="14" fill="#fdf2f6" fillOpacity="0.9" />
      <path
        d="M0,-11 C5,-11 9,-6 7,0 C11,4 6,10 0,9 C-6,10 -11,4 -7,0 C-9,-6 -5,-11 0,-11 Z"
        fill="#eab8c6"
        stroke="#c97b91"
        strokeWidth="0.9"
      />
      <path
        d="M0,-6 C3,-6 5,-3 4,0 C5,3 2,6 0,5 C-2,6 -5,3 -4,0 C-5,-3 -3,-6 0,-6 Z"
        fill="#d9879e"
      />
      <circle cx="0" cy="0" r="2.2" fill="#f7e6c4" />
    </g>
  </svg>
);

export const PetalPressedLeft: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 280 220"
    className={`pointer-events-none select-none ${className}`}
  >
    {/* Soft blush silk ribbon along bottom-left */}
    <path
      d="M-10,206 Q72,172 156,198 T268,214"
      fill="none"
      stroke="#f2cbd6"
      strokeWidth="12"
      strokeLinecap="round"
      opacity="0.62"
    />
    <path
      d="M-10,206 Q72,172 156,198 T268,214"
      fill="none"
      stroke="#d8b8c0"
      strokeWidth="1.2"
      opacity="0.7"
    />

    {/* Sage eucalyptus stem & leaves */}
    <g transform="translate(18, 36) rotate(-8)">
      <path
        d="M18,164 Q44,98 76,22"
        fill="none"
        stroke="#7b9682"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {[
        { x: 28, y: 136, r: -42 },
        { x: 40, y: 118, r: 28 },
        { x: 44, y: 94, r: -36 },
        { x: 58, y: 74, r: 25 },
        { x: 64, y: 48, r: -30 },
        { x: 75, y: 24, r: 12 },
      ].map((lf, i) => (
        <g key={i} transform={`translate(${lf.x}, ${lf.y}) rotate(${lf.r})`}>
          <ellipse
            cx="14"
            cy="0"
            rx="15"
            ry="7.5"
            fill="#bfd1c3"
            fillOpacity="0.82"
            stroke="#7d9784"
            strokeWidth="0.9"
          />
          <line x1="1" y1="0" x2="26" y2="0" stroke="#6c8773" strokeWidth="0.7" opacity="0.65" />
        </g>
      ))}
    </g>

    {/* Pressed rose flower */}
    <g transform="translate(116, 128) rotate(12)">
      <path d="M0,12 Q-4,42 -12,68" fill="none" stroke="#7d9784" strokeWidth="2.2" />
      <path
        d="M0,-24 C12,-24 22,-13 17,0 C24,9 15,22 0,19 C-15,22 -24,9 -17,0 C-22,-13 -12,-24 0,-24 Z"
        fill="#f3c6d3"
        stroke="#c97b91"
        strokeWidth="1.1"
      />
      <path
        d="M0,-14 C7,-14 13,-7 10,0 C13,6 7,12 0,11 C-7,12 -13,6 -10,0 C-13,-7 -7,-14 0,-14 Z"
        fill="#e39bb0"
      />
      <circle cx="0" cy="0" r="4" fill="#f7e5be" />
    </g>

    {/* Translucent vellum tape */}
    <g transform="translate(82, 134) rotate(-26)">
      <rect
        x="0"
        y="0"
        width="64"
        height="18"
        rx="2"
        fill="#fffdfb"
        fillOpacity="0.68"
        stroke="#d8cfd3"
        strokeWidth="0.9"
      />
      <line x1="4" y1="4" x2="60" y2="4" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="0.8" />
    </g>
  </svg>
);

export const PetalPressedRight: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 280 220"
    className={`pointer-events-none select-none ${className}`}
  >
    {/* Soft petal bokeh circles */}
    <circle cx="218" cy="54" r="22" fill="#f5c6d6" opacity="0.22" />
    <circle cx="164" cy="96" r="14" fill="#ffffff" opacity="0.45" />
    <circle cx="242" cy="112" r="18" fill="#e9a8ba" opacity="0.2" />
    <circle cx="132" cy="166" r="10" fill="#f5c6d6" opacity="0.28" />

    {/* Baby's-breath (gypsophila) white sprigs */}
    <g transform="translate(154, 48)">
      <path d="M88,162 Q64,104 38,34" fill="none" stroke="#8fa896" strokeWidth="1.5" />
      <path d="M68,118 Q44,96 22,82" fill="none" stroke="#8fa896" strokeWidth="1.1" />
      <path d="M56,82 Q72,60 88,46" fill="none" stroke="#8fa896" strokeWidth="1.1" />
      {[
        [38, 34],
        [22, 82],
        [88, 46],
        [28, 56],
        [62, 42],
        [48, 66],
      ].map(([cx, cy], i) => (
        <g key={i}>
          <circle
            cx={cx}
            cy={cy}
            r="4.5"
            fill="#ffffff"
            stroke="#d8cfd3"
            strokeWidth="0.8"
          />
          <circle cx={cx} cy={cy} r="1.4" fill="#f2d6a7" />
        </g>
      ))}
    </g>

    {/* Blush pink rose branch */}
    <g transform="translate(198, 128) rotate(-14)">
      <path d="M10,16 Q26,56 44,96" fill="none" stroke="#7d9784" strokeWidth="2.1" />
      <ellipse
        cx="28"
        cy="48"
        rx="14"
        ry="6.5"
        transform="rotate(34 28 48)"
        fill="#bfd1c3"
        fillOpacity="0.8"
        stroke="#7d9784"
        strokeWidth="0.8"
      />
      <path
        d="M0,-22 C11,-22 20,-12 16,0 C22,8 14,20 0,17 C-14,20 -22,8 -16,0 C-20,-12 -11,-22 0,-22 Z"
        fill="#f2bfd0"
        stroke="#c97b91"
        strokeWidth="1.1"
      />
      <path
        d="M0,-12 C6,-12 11,-6 9,0 C11,5 6,11 0,10 C-6,11 -11,5 -9,0 C-11,-6 -6,-12 0,-12 Z"
        fill="#df92a8"
      />
      <circle cx="0" cy="0" r="3.6" fill="#f7e5be" />
    </g>

    {/* Floating loose petals */}
    <path
      d="M114,142 C120,136 128,140 125,148 C122,154 112,152 114,142 Z"
      fill="#f4b8cb"
      opacity="0.65"
    />
    <path
      d="M148,186 C155,181 161,187 156,194 C151,199 144,194 148,186 Z"
      fill="#e9a4ba"
      opacity="0.58"
    />
  </svg>
);

export const PetalColumnWatermark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 220 240"
    className={`pointer-events-none select-none ${className}`}
  >
    <g fill="none" stroke="#8c5a69" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M110,224 Q108,164 112,110" />
      <path d="M110,174 Q82,158 70,136 Q96,142 110,164" />
      <path d="M111,150 Q140,134 154,114 Q126,120 111,142" />
      <path d="M112,32 C136,32 154,52 146,78 C160,96 142,122 112,116 C82,122 64,96 78,78 C70,52 88,32 112,32 Z" />
      <path d="M112,50 C125,50 135,62 130,76 C137,86 126,100 112,97 C98,100 87,86 94,76 C89,62 99,50 112,50 Z" />
      <circle cx="112" cy="75" r="7" />
    </g>
  </svg>
);

export const PetalBudDivider: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 28 20"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M14,2 C18,6 19,12 14,17 C9,12 10,6 14,2 Z"
      fill="#eab8c6"
      stroke="#c97b91"
      strokeWidth="1"
    />
    <path
      d="M14,17 C9,14 5,11 4,6 C8,7 11,11 14,17 Z"
      fill="#f5d5df"
      stroke="#c97b91"
      strokeWidth="0.9"
    />
    <path
      d="M14,17 C19,14 23,11 24,6 C20,7 17,11 14,17 Z"
      fill="#f5d5df"
      stroke="#c97b91"
      strokeWidth="0.9"
    />
  </svg>
);
