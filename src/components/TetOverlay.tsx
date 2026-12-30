import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useQuizSession } from '../lib/quizSession';
import { useTheme } from '../lib/theme';
import { TetMinimalBlossomBranch, TetMinimalLantern } from './TetDecor';

export { TetLanternIcon } from './TetDecor';

interface TetPetal {
  x: number;
  y: number;
  size: number;
  speedY: number;
  baseSpeedX: number;
  swayPhase: number;
  swayAmp: number;
  swayFreq: number;
  rotation: number;
  rotSpeed: number;
  opacity: number;
  kind: 'dao_petal' | 'mai_petal' | 'dao_blossom' | 'mai_blossom' | 'bokeh';
}

function drawFivePetalBlossom(
  ctx: CanvasRenderingContext2D,
  radius: number,
  fillStyle: string,
  centerFill: string,
  opacity: number,
) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = fillStyle;
  for (let i = 0; i < 5; i++) {
    ctx.rotate((Math.PI * 2) / 5);
    ctx.beginPath();
    ctx.ellipse(0, -radius * 0.56, radius * 0.34, radius * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = centerFill;
  ctx.fill();
  ctx.restore();
}

function drawSinglePetal(
  ctx: CanvasRenderingContext2D,
  size: number,
  fillStyle: string,
  opacity: number,
) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.65);
  ctx.bezierCurveTo(size * 0.6, -size * 0.25, size * 0.5, size * 0.55, 0, size * 0.7);
  ctx.bezierCurveTo(-size * 0.5, size * 0.55, -size * 0.6, -size * 0.25, 0, -size * 0.65);
  ctx.fill();
  ctx.restore();
}

export const TetOverlay: React.FC = () => {
  const { theme, reduceGlass } = useTheme();
  const { user, loading } = useAuth();
  const { session } = useQuizSession();
  const { pathname } = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isActive = theme === 'tet' && (Boolean(user) || loading);
  // Chế độ tập trung khi đang làm bài (/quiz/:id phase === 'running') hoặc Đấu Trường (/arena)
  const isStudyFocus = Boolean(session.active || pathname.startsWith('/arena'));

  useEffect(() => {
    if (!isActive || reduceGlass) return;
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
    const petalCount = isStudyFocus
      ? isDesktop
        ? 7
        : 4
      : prefersReducedMotion
        ? isDesktop
          ? 12
          : 6
        : isDesktop
          ? 24
          : 12;
    const blossomCount = isStudyFocus || prefersReducedMotion ? 0 : isDesktop ? 7 : 3;
    const bokehCount = isStudyFocus || prefersReducedMotion ? 0 : isDesktop ? 4 : 2;

    const items: TetPetal[] = [
      ...Array.from({ length: petalCount }, (_, idx) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 2.8 + 4.2,
        speedY: (Math.random() * 0.4 + 0.36) * (isStudyFocus ? 0.72 : 1),
        baseSpeedX: Math.random() * 0.24 - 0.12,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.36 + 0.16,
        swayFreq: Math.random() * 0.014 + 0.008,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.02,
        opacity: (Math.random() * 0.24 + 0.42) * (isStudyFocus ? 0.65 : 1),
        kind: (idx % 2 === 0 ? 'dao_petal' : 'mai_petal') as 'dao_petal' | 'mai_petal',
      })),
      ...Array.from({ length: blossomCount }, (_, idx) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 2.2 + 5.2,
        speedY: Math.random() * 0.32 + 0.28,
        baseSpeedX: Math.random() * 0.18 - 0.09,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.28 + 0.12,
        swayFreq: Math.random() * 0.011 + 0.007,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.015,
        opacity: Math.random() * 0.2 + 0.34,
        kind: (idx % 2 === 0 ? 'mai_blossom' : 'dao_blossom') as 'mai_blossom' | 'dao_blossom',
      })),
      ...Array.from({ length: bokehCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 14 + 14,
        speedY: Math.random() * 0.28 + 0.25,
        baseSpeedX: Math.random() * 0.14 - 0.07,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: Math.random() * 0.2 + 0.1,
        swayFreq: Math.random() * 0.009 + 0.005,
        rotation: 0,
        rotSpeed: 0,
        opacity: Math.random() * 0.06 + 0.05,
        kind: 'bokeh' as const,
      })),
    ];

    let rafId = 0;
    let tick = 0;
    let stopped = false;

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      tick += 1;

      for (const p of items) {
        if (p.kind === 'bokeh') {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grad.addColorStop(0, `rgba(253, 224, 71, ${p.opacity})`);
          grad.addColorStop(0.55, `rgba(251, 191, 36, ${p.opacity * 0.4})`);
          grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        } else {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          if (p.kind === 'dao_petal') {
            drawSinglePetal(ctx, p.size, '#fda4af', p.opacity);
          } else if (p.kind === 'mai_petal') {
            drawSinglePetal(ctx, p.size, '#fde047', p.opacity);
          } else if (p.kind === 'dao_blossom') {
            drawFivePetalBlossom(ctx, p.size, '#fda4af', '#fbbf24', p.opacity);
          } else {
            drawFivePetalBlossom(ctx, p.size, '#fde047', '#d97706', p.opacity);
          }
          ctx.restore();
        }

        if (!prefersReducedMotion) {
          p.y += p.speedY;
          p.x += p.baseSpeedX + Math.sin(tick * p.swayFreq + p.swayPhase) * p.swayAmp;
          p.rotation += p.rotSpeed;

          if (p.y > height + p.size * 2) {
            p.y = -p.size * 2;
            p.x = Math.random() * width;
          }
          if (p.x > width + p.size * 2) p.x = -p.size * 2;
          if (p.x < -p.size * 2) p.x = width + p.size * 2;
        }
      }
    };

    const loop = () => {
      if (stopped || document.hidden) return;
      drawFrame();
      rafId = window.requestAnimationFrame(loop);
    };

    const handleVisibilityChange = () => {
      if (prefersReducedMotion) return;
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!stopped && !rafId) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (prefersReducedMotion) {
      drawFrame();
    } else if (!document.hidden) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      stopped = true;
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isActive, reduceGlass, isStudyFocus]);

  if (!isActive) return null;

  return (
    <div className="tet-overlay pointer-events-none fixed inset-0 z-40 overflow-hidden print:hidden">
      {/* Khi làm bài (/quiz running hoặc /arena): ẩn toàn bộ lồng đèn & họa tiết phụ để tập trung tối đa */}
      {!isStudyFocus && !reduceGlass && (
        <>
          <TetMinimalLantern className="fixed top-0 left-5 hidden h-14 w-9 opacity-60 md:block" swayDelay="0s" />
          <TetMinimalLantern className="fixed top-0 right-5 hidden h-14 w-9 opacity-60 md:block" swayDelay="1.8s" />
          <TetMinimalBlossomBranch
            side="left"
            variant="dao"
            className="fixed top-12 left-0 hidden w-44 opacity-[0.18] xl:block"
          />
          <TetMinimalBlossomBranch
            side="right"
            variant="mai"
            className="fixed top-12 right-0 hidden w-44 opacity-[0.18] xl:block"
          />
        </>
      )}

      {!reduceGlass && (
        <canvas
          ref={canvasRef}
          className="block h-full w-full transition-opacity duration-300"
          style={{ opacity: isStudyFocus ? 0.32 : 0.88 }}
        />
      )}
    </div>
  );
};
