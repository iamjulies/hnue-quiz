import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  baseSpeedX: number;
  swayPhase: number;
  swayAmp: number;
  swayFreq: number;
  opacity: number;
  layer: 'far' | 'mid' | 'bokeh';
}

const BULB_POSITIONS = [
  { x: 45, y: 7, color: '#fbbf24', delay: '0s' },
  { x: 115, y: 8, color: '#fb7185', delay: '0.5s' },
  { x: 195, y: 7, color: '#34d399', delay: '1.0s' },
  { x: 265, y: 8, color: '#7dd3fc', delay: '1.5s' },
  { x: 345, y: 7, color: '#fbbf24', delay: '0.3s' },
  { x: 415, y: 8, color: '#fb7185', delay: '0.8s' },
  { x: 495, y: 7, color: '#34d399', delay: '1.3s' },
  { x: 565, y: 8, color: '#7dd3fc', delay: '1.8s' },
  { x: 645, y: 7, color: '#fbbf24', delay: '0.2s' },
  { x: 715, y: 8, color: '#fb7185', delay: '0.7s' },
  { x: 795, y: 7, color: '#34d399', delay: '1.2s' },
  { x: 865, y: 8, color: '#7dd3fc', delay: '1.7s' },
  { x: 945, y: 7, color: '#fbbf24', delay: '0.4s' },
  { x: 1015, y: 8, color: '#fb7185', delay: '0.9s' },
  { x: 1095, y: 7, color: '#34d399', delay: '1.4s' },
  { x: 1160, y: 7, color: '#7dd3fc', delay: '1.9s' },
];

export const ChristmasOverlay: React.FC = () => {
  const { theme } = useTheme();
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isActive = theme === 'christmas' && (Boolean(user) || loading);
  const isQuizTaking = pathname.startsWith('/quiz/');

  useEffect(() => {
    if (!isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const isDesktop = width >= 768;
    const farCount = isDesktop ? 42 : 20;
    const midCount = isDesktop ? 28 : 14;
    const bokehCount = isDesktop ? 7 : 4;

    const flakes: Snowflake[] = [
      ...Array.from({ length: farCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: Math.random() * 0.9 + 0.9,
        speedY: Math.random() * 0.35 + 0.32,
        baseSpeedX: Math.random() * 0.16 - 0.08,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.25 + 0.1,
        swayFreq: Math.random() * 0.012 + 0.008,
        opacity: Math.random() * 0.22 + 0.22,
        layer: 'far' as const,
      })),
      ...Array.from({ length: midCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: Math.random() * 1.3 + 1.9,
        speedY: Math.random() * 0.5 + 0.72,
        baseSpeedX: Math.random() * 0.24 - 0.12,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.45 + 0.2,
        swayFreq: Math.random() * 0.018 + 0.01,
        opacity: Math.random() * 0.3 + 0.48,
        layer: 'mid' as const,
      })),
      ...Array.from({ length: bokehCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: Math.random() * 12 + 12,
        speedY: Math.random() * 0.45 + 0.55,
        baseSpeedX: Math.random() * 0.2 - 0.1,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.35 + 0.15,
        swayFreq: Math.random() * 0.01 + 0.006,
        opacity: Math.random() * 0.09 + 0.09,
        layer: 'bokeh' as const,
      })),
    ];

    let rafId = 0;
    let tick = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      tick += 1;

      for (const f of flakes) {
        if (f.layer === 'bokeh') {
          const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius);
          grad.addColorStop(0, `rgba(240, 249, 255, ${f.opacity})`);
          grad.addColorStop(0.55, `rgba(224, 242, 254, ${f.opacity * 0.45})`);
          grad.addColorStop(1, 'rgba(224, 242, 254, 0)');
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(248, 250, 252, ${f.opacity})`;
          ctx.fill();
        }

        if (!prefersReducedMotion) {
          f.y += f.speedY;
          f.x += f.baseSpeedX + Math.sin(tick * f.swayFreq + f.swayPhase) * f.swayAmp;

          if (f.y > height + f.radius) {
            f.y = -f.radius;
            f.x = Math.random() * width;
          }
          if (f.x > width + f.radius) f.x = -f.radius;
          if (f.x < -f.radius) f.x = width + f.radius;
        }
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isActive]);

  if (!isActive) return null;

  return (
    <div className="christmas-overlay pointer-events-none fixed inset-0 z-40 overflow-hidden print:hidden">
      {/* Catenary SVG String Lights */}
      <svg
        className="fixed top-0 left-0 h-7 w-full pointer-events-none print:hidden"
        viewBox="0 0 1200 26"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <filter id="xmas-warm-glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="2.1" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path
          d="M0,1 Q75,13 150,1.5 T300,1.5 T450,1.5 T600,1.5 T750,1.5 T900,1.5 T1050,1.5 T1200,1"
          fill="none"
          stroke="rgba(15, 23, 42, 0.72)"
          strokeWidth="1.2"
        />
        {BULB_POSITIONS.map((b, idx) => (
          <g
            key={idx}
            className="christmas-svg-bulb"
            style={{ animationDelay: b.delay }}
          >
            {/* Socket */}
            <rect
              x={b.x - 1.6}
              y={b.y - 2}
              width="3.2"
              height="3"
              rx="0.8"
              fill="#1e293b"
            />
            {/* Compact teardrop bulb (~7.5px) */}
            <path
              d={`M${b.x},${b.y + 0.8} C${b.x + 3.1},${b.y + 2.6} ${b.x + 2.7},${b.y + 7.2} ${b.x},${b.y + 8.2} C${b.x - 2.7},${b.y + 7.2} ${b.x - 3.1},${b.y + 2.6} ${b.x},${b.y + 0.8} Z`}
              fill={b.color}
              filter="url(#xmas-warm-glow)"
            />
          </g>
        ))}
      </svg>

      <canvas
        ref={canvasRef}
        className="block h-full w-full transition-opacity duration-300"
        style={{ opacity: isQuizTaking ? 0.45 : 1 }}
      />
    </div>
  );
};
