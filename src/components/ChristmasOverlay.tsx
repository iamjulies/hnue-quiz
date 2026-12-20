import React, { useEffect, useRef } from 'react';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  opacity: number;
}

const LIGHT_COUNT = 16;

export const ChristmasOverlay: React.FC = () => {
  const { theme } = useTheme();
  const { user, loading } = useAuth();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isActive = theme === 'christmas' && (Boolean(user) || loading);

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

    const flakeCount = width >= 768 ? 75 : 35;
    const flakes: Snowflake[] = Array.from({ length: flakeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 2.5 + 1,
      speedY: Math.random() * 1.15 + 0.45,
      speedX: Math.random() * 0.5 - 0.25,
      opacity: Math.random() * 0.55 + 0.35,
    }));

    let rafId = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.opacity})`;
        ctx.fill();

        if (!prefersReducedMotion) {
          f.y += f.speedY;
          f.x += f.speedX;
          if (f.y > height) {
            f.y = -f.radius;
            f.x = Math.random() * width;
          }
          if (f.x > width) f.x = 0;
          if (f.x < 0) f.x = width;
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
      {/* Top twinkling string lights */}
      <ul className="christmas-lights" aria-hidden="true">
        {Array.from({ length: LIGHT_COUNT }).map((_, i) => (
          <li key={i} />
        ))}
      </ul>
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
};
