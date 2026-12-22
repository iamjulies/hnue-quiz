import React from 'react';

export const GutsPaintDripsSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 1440 110"
    preserveAspectRatio="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <defs>
      <linearGradient id="guts-drip-grad" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#9f1239" />
        <stop offset="16%" stopColor="#6d28d9" />
        <stop offset="34%" stopColor="#a21caf" />
        <stop offset="52%" stopColor="#be123c" />
        <stop offset="70%" stopColor="#7e22ce" />
        <stop offset="86%" stopColor="#e11d48" />
        <stop offset="100%" stopColor="#6d28d9" />
      </linearGradient>
      <linearGradient id="guts-drip-shine" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.48" />
        <stop offset="45%" stopColor="#f5d0fe" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
      <filter id="guts-drip-shadow" x="-5%" y="-10%" width="110%" height="140%">
        <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#090312" floodOpacity="0.65" />
      </filter>
    </defs>
    <g filter="url(#guts-drip-shadow)">
      <path
        d="M0,0 L1440,0 L1440,26 C1422,26 1416,58 1404,58 C1392,58 1390,22 1370,22 C1352,22 1350,82 1338,82 C1325,82 1323,28 1300,26 C1272,24 1266,46 1252,46 C1238,46 1235,18 1210,18 C1185,18 1184,72 1170,72 C1156,72 1152,22 1126,20 C1094,18 1086,40 1072,40 C1058,40 1054,14 1024,14 C994,14 990,56 978,56 C966,56 962,16 930,15 C892,14 888,36 874,36 C860,36 856,12 818,12 C780,12 778,50 764,50 C750,50 746,12 712,12 C678,12 674,38 660,38 C646,38 642,14 606,14 C570,14 566,64 552,64 C538,64 534,18 498,18 C462,18 456,42 442,42 C428,42 424,16 388,16 C352,16 346,74 332,74 C318,74 314,22 280,22 C246,22 240,48 226,48 C212,48 206,20 174,20 C142,20 136,88 122,88 C108,88 102,26 70,26 C42,26 36,60 22,60 C10,60 8,28 0,28 Z"
        fill="url(#guts-drip-grad)"
      />
      <path
        d="M0,0 L1440,0 L1440,12 C1418,14 1398,10 1372,12 C1346,14 1320,8 1296,12 C1268,14 1236,8 1208,10 C1176,12 1148,8 1118,10 C1084,12 1052,8 1020,8 C986,8 956,12 924,8 C890,6 854,10 818,8 C780,6 746,10 712,8 C674,6 640,10 606,8 C568,8 532,12 496,10 C458,8 422,12 388,10 C350,8 314,14 280,12 C244,10 206,12 172,12 C136,12 102,16 68,14 C38,12 18,16 0,14 Z"
        fill="url(#guts-drip-shine)"
      />
      {/* Wet specular highlights on long drips */}
      <ellipse cx="122" cy="70" rx="2.8" ry="8" fill="#fce7f3" fillOpacity="0.65" />
      <ellipse cx="332" cy="58" rx="2.6" ry="7" fill="#f5d0fe" fillOpacity="0.62" />
      <ellipse cx="552" cy="50" rx="2.4" ry="6" fill="#fecdd3" fillOpacity="0.6" />
      <ellipse cx="1170" cy="56" rx="2.6" ry="7" fill="#f5d0fe" fillOpacity="0.6" />
      <ellipse cx="1338" cy="64" rx="2.8" ry="8" fill="#fecdd3" fillOpacity="0.65" />
      {/* Detached falling droplets */}
      <circle cx="122" cy="99" r="3.6" fill="#9333ea" />
      <circle cx="332" cy="86" r="3" fill="#be123c" />
      <circle cx="1170" cy="84" r="3.2" fill="#e11d48" />
      <circle cx="1338" cy="95" r="3.8" fill="#a21caf" />
    </g>
  </svg>
);

export const GutsTornPaperEdge: React.FC<{
  className?: string;
  flip?: boolean;
  fill?: string;
}> = ({ className = '', flip = false, fill = '#ede9fe' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 1200 38"
    preserveAspectRatio="none"
    className={`pointer-events-none select-none ${flip ? 'rotate-180' : ''} ${className}`}
    style={{
      filter: flip
        ? 'drop-shadow(0 3px 6px rgba(19, 6, 36, 0.55))'
        : 'drop-shadow(0 -3px 6px rgba(19, 6, 36, 0.5))',
    }}
  >
    {/* Outer fibrous torn edge shadow layer */}
    <path
      d="M0,25 C14,24 22,19 31,21 C43,23 50,15 62,17 C75,19 88,12 103,18 C116,23 129,14 146,16 C164,18 171,22 184,15 C197,8 214,19 231,17 C248,15 262,9 278,19 C294,26 308,13 324,16 C339,18 352,11 368,20 C384,26 398,16 414,14 C432,12 444,21 462,17 C479,13 495,8 511,18 C525,25 538,14 556,16 C573,18 589,22 605,13 C620,6 636,19 652,18 C668,17 683,10 698,21 C713,27 729,15 746,15 C763,15 777,9 794,18 C811,24 826,13 843,16 C860,19 875,23 891,14 C908,6 925,18 941,17 C958,16 972,11 989,20 C1006,26 1020,14 1037,16 C1054,18 1068,12 1085,19 C1102,24 1117,13 1134,16 C1151,19 1168,11 1184,18 C1191,21 1196,20 1200,19 L1200,38 L0,38 Z"
      fill="#8b5cf6"
      fillOpacity="0.28"
    />
    {/* Mid torn paper ply */}
    <path
      d="M0,28 C16,25 25,22 36,24 C49,26 57,17 70,20 C83,22 94,16 109,21 C124,26 135,17 152,19 C168,21 177,25 190,18 C203,12 220,22 238,20 C254,18 269,13 284,22 C299,28 314,16 330,19 C345,21 359,15 375,23 C391,28 405,19 421,17 C437,15 450,24 467,20 C485,16 501,12 517,21 C531,27 545,17 562,19 C579,21 595,24 611,17 C626,10 642,22 658,21 C674,20 689,14 704,24 C719,29 735,18 752,18 C769,18 783,13 800,21 C817,27 832,16 849,19 C866,22 881,26 897,17 C914,10 931,21 947,20 C964,19 978,15 995,23 C1012,28 1026,17 1043,19 C1060,21 1074,16 1091,22 C1108,27 1123,16 1140,19 C1157,22 1174,15 1190,21 C1195,23 1198,22 1200,22 L1200,38 L0,38 Z"
      fill="#c4b5fd"
      fillOpacity="0.58"
    />
    {/* Crisp main white-lavender torn paper */}
    <path
      d="M0,31 C18,28 28,25 40,27 C54,29 64,21 78,24 C91,26 102,20 116,25 C131,29 144,21 160,23 C176,25 186,28 199,22 C212,17 228,26 246,24 C262,22 276,17 291,26 C306,31 321,21 337,23 C352,25 366,19 382,27 C398,31 412,23 428,21 C444,19 457,27 474,24 C492,20 508,16 524,25 C538,30 552,21 569,23 C586,25 602,28 618,21 C633,15 649,26 665,25 C681,24 696,18 711,27 C726,32 742,22 759,22 C776,22 790,18 807,25 C824,30 839,21 856,23 C873,26 888,29 904,21 C921,15 938,25 954,24 C971,23 985,19 1002,27 C1019,31 1033,21 1050,23 C1067,25 1081,20 1098,26 C1115,30 1130,21 1147,23 C1164,26 1180,20 1195,25 L1200,26 L1200,38 L0,38 Z"
      fill={fill}
      fillOpacity="0.95"
    />
  </svg>
);

export const GutsSilverChain: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 260 64"
    fill="none"
    className={`pointer-events-none select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)] ${className}`}
  >
    <defs>
      <linearGradient id="guts-chain-grad" x1="0" y1="0" x2="260" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#f8fafc" />
        <stop offset="35%" stopColor="#94a3b8" />
        <stop offset="68%" stopColor="#e2e8f0" />
        <stop offset="100%" stopColor="#64748b" />
      </linearGradient>
    </defs>
    {Array.from({ length: 13 }, (_, i) => {
      const x = 10 + i * 20;
      const y = 32 + Math.sin((i / 12) * Math.PI) * 14;
      const tilt = i % 2 === 0 ? -18 : 18;
      return (
        <g key={i} transform={`translate(${x}, ${y}) rotate(${tilt})`}>
          <rect
            x="-12"
            y="-6"
            width="24"
            height="12"
            rx="6"
            stroke="#1e1b2e"
            strokeWidth="5.2"
            opacity="0.55"
          />
          <rect
            x="-12"
            y="-6"
            width="24"
            height="12"
            rx="6"
            stroke="url(#guts-chain-grad)"
            strokeWidth="3.2"
          />
          <line
            x1="-5"
            y1="-4"
            x2="5"
            y2="-4"
            stroke="#ffffff"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      );
    })}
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
    viewBox="0 0 92 20"
    fill="none"
    className={`pointer-events-none select-none ${className}`}
  >
    <path
      d="M2,11 C8,3 14,3 20,11 C26,18 32,18 38,10 C44,3 50,3 56,11 C62,18 68,18 74,10 C80,3 86,5 90,11"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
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
