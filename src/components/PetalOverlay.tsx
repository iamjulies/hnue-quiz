import React from 'react';
import { useTheme } from '../lib/theme';

const PETAL_SPECS = [
  { left: '6%', delay: '0s', duration: '16s', size: 13, rotate: '18deg', tone: 'rose' },
  { left: '14%', delay: '6s', duration: '19s', size: 10, rotate: '-24deg', tone: 'pearl' },
  { left: '23%', delay: '3s', duration: '17.5s', size: 12, rotate: '30deg', tone: 'rose' },
  { left: '34%', delay: '9.5s', duration: '21s', size: 11, rotate: '-14deg', tone: 'pearl' },
  { left: '44%', delay: '1.5s', duration: '15.5s', size: 14, rotate: '22deg', tone: 'rose' },
  { left: '53%', delay: '7.5s', duration: '18.5s', size: 10, rotate: '-32deg', tone: 'pearl' },
  { left: '62%', delay: '4s', duration: '16.5s', size: 13, rotate: '15deg', tone: 'rose' },
  { left: '72%', delay: '11s', duration: '20s', size: 11, rotate: '-20deg', tone: 'pearl' },
  { left: '81%', delay: '2.5s', duration: '17s', size: 14, rotate: '28deg', tone: 'rose' },
  { left: '89%', delay: '8s', duration: '19.5s', size: 10, rotate: '-16deg', tone: 'pearl' },
  { left: '95%', delay: '5s', duration: '18s', size: 12, rotate: '24deg', tone: 'rose' },
];

export const PetalOverlay: React.FC = () => {
  const { theme } = useTheme();
  if (theme !== 'petal') return null;

  return (
    <div
      aria-hidden="true"
      className="petal-overlay pointer-events-none fixed inset-0 z-[5] overflow-hidden print:hidden"
    >
      {PETAL_SPECS.map((p, idx) => (
        <svg
          key={idx}
          viewBox="0 0 24 24"
          width={p.size}
          height={p.size}
          style={{
            left: p.left,
            animationDelay: p.delay,
            animationDuration: p.duration,
            ['--petal-rot' as string]: p.rotate,
          }}
          className="petal-fall-item absolute -top-6 opacity-55"
        >
          <path
            d="M12 2C15.8 5.2 18.5 9.6 17.5 14.3C16.7 18.1 13.7 21 10.6 21.5C7.9 21.9 5.5 19.6 5.4 16.4C5.3 12.1 8.5 6.4 12 2Z"
            fill={p.tone === 'rose' ? '#f472b6' : '#ffffff'}
            fillOpacity={p.tone === 'rose' ? '0.68' : '0.88'}
            stroke={p.tone === 'rose' ? '#d93870' : '#a1a1aa'}
            strokeOpacity="0.45"
            strokeWidth="0.9"
          />
        </svg>
      ))}
    </div>
  );
};
