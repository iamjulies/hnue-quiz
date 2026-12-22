import React from 'react';

export const GutsTornPaperEdge: React.FC<{
  className?: string;
  flip?: boolean;
  fill?: string;
}> = ({ className = '', flip = false, fill = '#ede9fe' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 1200 28"
    preserveAspectRatio="none"
    className={`pointer-events-none select-none ${flip ? 'rotate-180' : ''} ${className}`}
  >
    <path
      d="M0,18 L18,12 L34,20 L55,9 L76,17 L102,7 L124,19 L148,10 L175,18 L205,6 L232,16 L260,8 L286,21 L314,11 L344,17 L370,7 L398,19 L425,9 L454,16 L484,6 L510,18 L538,10 L566,19 L594,8 L624,17 L652,6 L682,18 L710,9 L738,20 L768,11 L798,17 L828,7 L858,19 L888,8 L918,16 L948,10 L978,19 L1008,7 L1038,18 L1068,9 L1098,17 L1128,8 L1158,18 L1182,11 L1200,15 L1200,28 L0,28 Z"
      fill={fill}
      fillOpacity="0.92"
    />
    <path
      d="M0,22 L20,17 L44,23 L70,15 L96,21 L126,14 L154,23 L184,16 L216,22 L248,14 L278,23 L310,16 L342,21 L376,15 L408,23 L440,16 L472,22 L506,15 L538,23 L572,16 L604,22 L638,14 L670,22 L702,16 L736,23 L770,16 L802,22 L836,15 L868,23 L902,16 L934,22 L968,14 L1000,22 L1034,16 L1066,23 L1100,15 L1132,22 L1166,16 L1200,21 L1200,28 L0,28 Z"
      fill="#c4b5fd"
      fillOpacity="0.45"
    />
  </svg>
);

export const GutsWashiTape: React.FC<{
  className?: string;
  variant?: 'lavender' | 'checker';
}> = ({ className = '', variant = 'lavender' }) => (
  <div
    aria-hidden="true"
    className={`pointer-events-none select-none shadow-[0_2px_8px_rgba(0,0,0,0.35)] ${
      variant === 'checker'
        ? 'border border-white/25 bg-[repeating-conic-gradient(rgba(15,23,42,0.72)_0%_25%,rgba(226,232,240,0.68)_0%_50%)] bg-[length:8px_8px] opacity-75'
        : 'border border-purple-200/40 bg-gradient-to-r from-purple-400/55 via-violet-300/60 to-purple-500/50 backdrop-blur-[1px]'
    } ${className}`}
    style={{
      clipPath:
        'polygon(0% 8%, 4% 0%, 8% 12%, 12% 0%, 92% 0%, 96% 12%, 100% 0%, 100% 92%, 96% 100%, 92% 88%, 8% 100%, 4% 88%, 0% 98%)',
    }}
  />
);

export const GutsPaperclip: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 28 54"
    fill="none"
    className={`pointer-events-none select-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] ${className}`}
  >
    <path
      d="M8,16 L8,39 C8,45 12,49 17,49 C22,49 25,45 25,39 L25,11 C25,6 21,3 16,3 C11,3 7,7 7,12 L7,34 C7,38 10,41 13.5,41 C17,41 20,38 20,34 L20,15"
      stroke="url(#guts-metal-clip)"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <defs>
      <linearGradient id="guts-metal-clip" x1="0" y1="0" x2="28" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#f8fafc" />
        <stop offset="45%" stopColor="#94a3b8" />
        <stop offset="80%" stopColor="#e2e8f0" />
        <stop offset="100%" stopColor="#64748b" />
      </linearGradient>
    </defs>
  </svg>
);

export const GutsSafetyPin: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 56 24"
    fill="none"
    className={`pointer-events-none select-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)] ${className}`}
  >
    <path
      d="M12,12 C7,12 4,9 4,6.5 C4,4 7,3 11,4.5 L45,10 C49,10.5 52,13 52,16 C52,19.5 48.5,21 43.5,20.5 L12,18.5"
      stroke="#e2e8f0"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <circle cx="9" cy="14.5" r="4.2" stroke="#cbd5e1" strokeWidth="2.1" />
    <path d="M40,6.5 L50.5,8.5 C53,9 54,11 53.5,13.5 L42,12.5 Z" fill="#cbd5e1" />
    <path d="M41.5,8 L49.5,9.6" stroke="#475569" strokeWidth="1" opacity="0.6" />
  </svg>
);

export const GutsSparkleStar: React.FC<{
  className?: string;
  style?: React.CSSProperties;
}> = ({ className = '', style }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="currentColor"
    style={style}
    className={`pointer-events-none select-none ${className}`}
  >
    <path d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
  </svg>
);

export const GutsDoodleScribble: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 88 20"
    fill="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M2,14 Q10,2 14,14 T28,12 T42,15 T58,6 T70,14 T86,8"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GutsLightningDoodle: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 28 40"
    fill="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M17,2 L4,22 L13,22 L10,38 L24,17 L15,17 Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>
);

export const GutsPadlockDoodle: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 36 44"
    fill="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M10,18 L10,12 C10,7 14,3 18,3 C22,3 26,7 26,12 L26,18"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <rect x="6" y="18" width="24" height="21" rx="4" stroke="currentColor" strokeWidth="2.2" />
    <circle cx="18" cy="27" r="2.2" fill="currentColor" />
    <path d="M18,29 L18,33.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const GutsChalkDoodles: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 220 220"
    fill="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M36,42 L44,58 L62,60 L48,72 L52,90 L36,80 L20,90 L24,72 L10,60 L28,58 Z"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinejoin="round"
      opacity="0.45"
    />
    <ellipse
      cx="148"
      cy="148"
      rx="50"
      ry="24"
      transform="rotate(-24 148 148)"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeDasharray="6 4"
      opacity="0.4"
    />
    <ellipse
      cx="148"
      cy="148"
      rx="44"
      ry="19"
      transform="rotate(-18 148 148)"
      stroke="currentColor"
      strokeWidth="1"
      opacity="0.3"
    />
    <path
      d="M140,42 L143,51 L152,54 L143,57 L140,66 L137,57 L128,54 L137,51 Z"
      stroke="currentColor"
      strokeWidth="1.1"
      opacity="0.35"
    />
  </svg>
);
