import React from 'react';
import { useTheme } from '../lib/theme';

const PETAL_SPECS = [
  { left: '8%', delay: '0s', duration: '15s', size: 14, rotate: '18deg' },
  { left: '24%', delay: '4.5s', duration: '18s', size: 11, rotate: '-22deg' },
  { left: '43%', delay: '2s', duration: '16.5s', size: 13, rotate: '32deg' },
  { left: '62%', delay: '7s', duration: '19s', size: 12, rotate: '-15deg' },
  { left: '79%', delay: '1.5s', duration: '15.5s', size: 15, rotate: '26deg' },
  { left: '92%', delay: '5.5s', duration: '17.5s', size: 11, rotate: '-28deg' },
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
            fill={idx % 2 === 0 ? '#e9a8ba' : '#f3c6d3'}
            stroke="#c4637c"
            strokeOpacity="0.35"
            strokeWidth="0.9"
          />
        </svg>
      ))}
    </div>
  );
};
