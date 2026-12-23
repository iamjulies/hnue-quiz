import { formatTotalStudyTime } from '../StudyStatsSection';
import type { WrappedStats } from './streakAndBadges';

export type WrappedPosterStyle = 'paper' | 'gold';

export interface WrappedPosterInput {
  displayName: string;
  affiliation: string;
  rankLabel: string;
  avatarUrl?: string | null;
  stats: WrappedStats;
  isLoveTheme: boolean;
  posterStyle?: WrappedPosterStyle;
}

const INK = '#171219';
const PAPER = '#f6f1e7';
const CARD_WHITE = '#fffdf9';
const RISO_PINK = '#cf194c';
const RISO_BLUE = '#1e40af';
const STRIP_PINK = '#f9e3ea';
const STAMP_YELLOW = '#f5e663';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2,
): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return y;

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(last).width > maxWidth && last.length > 3) {
      last = `${last.slice(0, -2)}…`;
    }
    lines[maxLines - 1] = last;
  }

  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });

  return y + lines.length * lineHeight;
}

function loadImageWithTimeout(src: string, timeoutMs = 3500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function createDiagonalHatchPattern(
  ctx: CanvasRenderingContext2D,
  isGold = false,
): CanvasPattern | null {
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 16;
  pCanvas.height = 16;
  const pCtx = pCanvas.getContext('2d');
  if (!pCtx) return null;
  pCtx.fillStyle = isGold ? '#1c1824' : '#ede6d8';
  pCtx.fillRect(0, 0, 16, 16);
  pCtx.strokeStyle = isGold ? 'rgba(229, 185, 76, 0.35)' : 'rgba(23, 18, 25, 0.25)';
  pCtx.lineWidth = 2;
  pCtx.beginPath();
  pCtx.moveTo(-4, 16);
  pCtx.lineTo(16, -4);
  pCtx.moveTo(0, 20);
  pCtx.lineTo(20, 0);
  pCtx.stroke();
  return ctx.createPattern(pCanvas, 'repeat');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HQ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function generateWrappedPosterPng(
  input: WrappedPosterInput,
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

  const { stats, isLoveTheme, posterStyle = 'paper' } = input;
  const isGold = posterStyle === 'gold';
  const sans = '"Be Vietnam Pro", "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  const serifItalic = '"Newsreader", Georgia, serif';
  const mono = '"JetBrains Mono", ui-monospace, monospace';

  const bgBase = isGold ? '#121016' : PAPER;
  const inkMain = isGold ? '#fffdf9' : INK;
  const inkMuted = isGold ? 'rgba(255, 253, 249, 0.72)' : 'rgba(23, 18, 25, 0.72)';
  const accentPrimary = isGold ? '#e5b94c' : RISO_PINK;
  const accentBright = isGold ? '#f5e663' : RISO_PINK;
  const accentThird = isGold ? '#e5b94c' : RISO_BLUE;
  const cardSurface = isGold ? '#1c1824' : CARD_WHITE;
  const stripBg = isGold ? '#1d1926' : STRIP_PINK;
  const borderMain = isGold ? '#e5b94c' : INK;
  const gridLine = isGold ? 'rgba(229, 185, 76, 0.28)' : 'rgba(23, 18, 25, 0.18)';

  // 1. Base + Corner Radial Tints + Subtle Grain
  ctx.fillStyle = bgBase;
  ctx.fillRect(0, 0, W, H);

  const topRightGlow = ctx.createRadialGradient(W, 0, 0, W, 0, 860);
  topRightGlow.addColorStop(0, isGold ? 'rgba(229, 185, 76, 0.18)' : 'rgba(207, 25, 76, 0.11)');
  topRightGlow.addColorStop(1, isGold ? 'rgba(229, 185, 76, 0)' : 'rgba(207, 25, 76, 0)');
  ctx.fillStyle = topRightGlow;
  ctx.fillRect(0, 0, W, H);

  const bottomLeftGlow = ctx.createRadialGradient(0, H, 0, 0, H, 860);
  bottomLeftGlow.addColorStop(0, isGold ? 'rgba(245, 230, 99, 0.1)' : 'rgba(30, 64, 175, 0.08)');
  bottomLeftGlow.addColorStop(1, isGold ? 'rgba(245, 230, 99, 0)' : 'rgba(30, 64, 175, 0)');
  ctx.fillStyle = bottomLeftGlow;
  ctx.fillRect(0, 0, W, H);

  // Subtle deterministic paper grain
  ctx.fillStyle = isGold ? 'rgba(229, 185, 76, 0.045)' : 'rgba(23, 18, 25, 0.035)';
  for (let i = 0; i < 600; i++) {
    const gx = (i * 197 + 31) % W;
    const gy = (i * 353 + 73) % H;
    ctx.fillRect(gx, gy, 2, 2);
  }

  // 2. Outer Poster Card with hard shadow
  const fx = 52;
  const fy = 52;
  const fw = W - 104;
  const fh = H - 104;

  drawRoundedRect(ctx, fx, fy + 8, fw, fh, 36);
  ctx.fillStyle = borderMain;
  ctx.fill();

  drawRoundedRect(ctx, fx, fy, fw, fh, 36);
  ctx.fillStyle = bgBase;
  ctx.fill();
  ctx.strokeStyle = borderMain;
  ctx.lineWidth = 3;
  ctx.stroke();

  // 3. Masthead
  const padX = fx + 52;
  const innerW = fw - 104;
  ctx.textAlign = 'left';
  ctx.fillStyle = accentBright;
  ctx.font = `italic 600 32px ${serifItalic}`;
  ctx.fillText(
    isGold
      ? 'hnue quiz • gold champion'
      : isLoveTheme
        ? 'hnue quiz • a girl so in love'
        : 'hnue quiz • wrapped',
    padX,
    fy + 78,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = isGold ? accentPrimary : inkMain;
  ctx.font = `800 24px ${mono}`;
  ctx.fillText(stats.periodLabel.toUpperCase(), fx + fw - 52, fy + 76);

  ctx.strokeStyle = gridLine;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, fy + 104);
  ctx.lineTo(fx + fw - 52, fy + 104);
  ctx.stroke();

  // 4. Identity Row
  const idY = fy + 138;
  const boxSize = 116;
  ctx.fillStyle = accentPrimary;
  ctx.fillRect(padX + 6, idY + 6, boxSize, boxSize);
  ctx.fillStyle = isGold ? '#1c1824' : INK;
  ctx.fillRect(padX, idY, boxSize, boxSize);
  if (isGold) {
    ctx.strokeStyle = accentPrimary;
    ctx.lineWidth = 2;
    ctx.strokeRect(padX, idY, boxSize, boxSize);
  }

  const avatarImg = input.avatarUrl ? await loadImageWithTimeout(input.avatarUrl) : null;
  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(padX + 4, idY + 4, boxSize - 8, boxSize - 8);
    ctx.clip();
    ctx.drawImage(avatarImg, padX + 4, idY + 4, boxSize - 8, boxSize - 8);
    ctx.restore();
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = CARD_WHITE;
    ctx.font = `900 44px ${sans}`;
    ctx.fillText(getInitials(input.displayName), padX + boxSize / 2, idY + 74);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = inkMain;
  ctx.font = `900 42px ${sans}`;
  drawWrappedText(ctx, input.displayName || 'Thành viên HNUE', padX + 144, idY + 50, 520, 48, 1);

  ctx.fillStyle = inkMuted;
  ctx.font = `600 24px ${sans}`;
  drawWrappedText(ctx, input.affiliation || 'ĐHSP Hà Nội', padX + 144, idY + 94, 520, 32, 1);

  // Tilted yellow stamp (2.5deg)
  ctx.save();
  const stampX = fx + fw - 150;
  const stampY = idY + 56;
  ctx.translate(stampX, stampY);
  ctx.rotate((2.5 * Math.PI) / 180);
  drawRoundedRect(ctx, -108, -26, 216, 52, 10);
  ctx.fillStyle = isGold ? '#e5b94c' : STAMP_YELLOW;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = `800 20px ${mono}`;
  ctx.fillText(isGold ? '🏆 GOLD TIER' : `★ ${input.rankLabel || 'HNUE'}`, 0, 7);
  ctx.restore();

  // 5. Archetype Strip (full width inside frame)
  const stripY = idY + 150;
  const stripH = 68;
  ctx.fillStyle = stripBg;
  ctx.fillRect(fx + 2, stripY, fw - 4, stripH);
  ctx.strokeStyle = borderMain;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(fx, stripY);
  ctx.lineTo(fx + fw, stripY);
  ctx.moveTo(fx, stripY + stripH);
  ctx.lineTo(fx + fw, stripY + stripH);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = isGold ? accentBright : inkMain;
  ctx.font = `800 24px ${mono}`;
  ctx.fillText(`HỆ ÔN THI: ${stats.personaTitle.toUpperCase()}`, padX, stripY + 42);

  const hourMatch = stats.peakHourLabel.match(/^(\d{2})/);
  const hourBadge = hourMatch ? `[${hourMatch[1]}H+]` : '[HNUE]';
  ctx.textAlign = 'right';
  ctx.fillStyle = accentPrimary;
  ctx.font = `800 24px ${mono}`;
  ctx.fillText(hourBadge, fx + fw - 52, stripY + 42);

  // 6. Hero Section: 3-color big number + diagonal hatch 4-week bars
  const heroY = stripY + stripH + 64;
  const numStr = String(stats.totalQuestionsConquered);
  const digitColors = [accentBright, inkMain, accentThird];
  ctx.font = `900 138px ${sans}`;
  ctx.textAlign = 'left';
  let cursorX = padX;
  for (let i = 0; i < numStr.length; i++) {
    const ch = numStr[i];
    ctx.fillStyle = digitColors[i % digitColors.length];
    ctx.fillText(ch, cursorX, heroY + 116);
    cursorX += ctx.measureText(ch).width;
  }

  ctx.fillStyle = inkMain;
  ctx.font = `600 28px ${sans}`;
  ctx.fillText('câu hỏi', padX, heroY + 168);
  const w1 = ctx.measureText('câu hỏi ').width;
  ctx.fillStyle = accentPrimary;
  ctx.font = `italic 600 32px ${serifItalic}`;
  ctx.fillText('đã chinh phục', padX + w1, heroY + 168);

  // 4-week mini bar chart on right
  const chartX = fx + fw - 370;
  const chartBaseY = heroY + 150;
  const maxBar = Math.max(1, ...stats.weeklyBars);
  let maxIdx = 0;
  stats.weeklyBars.forEach((v, idx) => {
    if (v > stats.weeklyBars[maxIdx]) maxIdx = idx;
  });
  const hatchPattern = createDiagonalHatchPattern(ctx, isGold);
  const barW = 58;
  const barGap = 22;

  stats.weeklyBars.forEach((val, idx) => {
    const bh = Math.max(24, Math.round((val / maxBar) * 140));
    const bx = chartX + idx * (barW + barGap);
    const by = chartBaseY - bh;
    const isPeak = idx === maxIdx && val > 0;

    if (isPeak) {
      ctx.fillStyle = isGold ? '#f5e663' : INK;
      ctx.fillRect(bx + 5, by + 5, barW, bh);
      ctx.fillStyle = accentPrimary;
      ctx.fillRect(bx, by, barW, bh);
    } else {
      ctx.fillStyle = hatchPattern || (isGold ? '#1c1824' : '#e5dec9');
      ctx.fillRect(bx, by, barW, bh);
    }
    ctx.strokeStyle = borderMain;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(bx, by, barW, bh);

    ctx.textAlign = 'center';
    ctx.fillStyle = isPeak ? accentBright : inkMuted;
    ctx.font = `700 20px ${mono}`;
    ctx.fillText(`T${idx + 1}`, bx + barW / 2, chartBaseY + 32);
  });

  // 7. Swiss Matrix Grid 2x2
  const gridY = heroY + 230;
  const gridH = 340;
  const halfW = innerW / 2;
  const halfH = gridH / 2;

  ctx.strokeStyle = gridLine;
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, gridY, innerW, gridH);
  ctx.beginPath();
  ctx.moveTo(padX + halfW, gridY);
  ctx.lineTo(padX + halfW, gridY + gridH);
  ctx.moveTo(padX, gridY + halfH);
  ctx.lineTo(padX + innerW, gridY + halfH);
  ctx.stroke();

  const matrixCells = [
    { num: '01', label: 'SỐ LƯỢT LÀM ĐỀ', val: `${stats.attemptCount} lượt` },
    { num: '02', label: 'TỔNG THỜI GIAN ÔN', val: formatTotalStudyTime(stats.totalDurationSec) },
    { num: '03', label: 'ĐIỂM CAO NHẤT', val: `${stats.bestScore.toFixed(2)} / 10` },
    { num: '04', label: 'CHUỖI STREAK MAX', val: `${stats.maxStreak} ngày` },
  ];

  ctx.textAlign = 'left';
  matrixCells.forEach((cell, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = padX + col * halfW + 28;
    const cy = gridY + row * halfH;

    ctx.fillStyle = accentPrimary;
    ctx.font = `800 19px ${mono}`;
    ctx.fillText(`${cell.num} • ${cell.label}`, cx, cy + 48);

    ctx.fillStyle = inkMain;
    ctx.font = `900 44px ${sans}`;
    drawWrappedText(ctx, cell.val, cx, cy + 118, halfW - 56, 48, 1);
  });

  // 8. Favorite Course Box
  const favY = gridY + gridH + 46;
  const favH = 260;
  drawRoundedRect(ctx, padX, favY, innerW, favH, 24);
  ctx.fillStyle = isGold ? '#1c1824' : INK;
  ctx.fill();
  if (isGold) {
    ctx.strokeStyle = accentPrimary;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = isGold ? 'rgba(229, 185, 76, 0.35)' : 'rgba(246, 241, 231, 0.22)';
  ctx.font = `700 32px ${mono}`;
  ctx.fillText('[ • • ]', padX + innerW - 28, favY + 58);

  ctx.textAlign = 'left';
  ctx.fillStyle = STAMP_YELLOW;
  ctx.font = `800 20px ${mono}`;
  ctx.fillText('HỌC PHẦN CHÂN ÁI', padX + 36, favY + 56);

  const favTitle = stats.favoriteCourse
    ? `${stats.favoriteCourse.code} — ${stats.favoriteCourse.name}`
    : 'Chưa có học phần nổi bật trong kỳ này';
  ctx.fillStyle = isGold ? '#fffdf9' : PAPER;
  ctx.font = `800 38px ${sans}`;
  const afterTitleY = drawWrappedText(ctx, favTitle, padX + 36, favY + 116, innerW - 72, 48, 2);

  if (stats.favoriteCourse) {
    ctx.fillStyle = isGold ? 'rgba(229, 185, 76, 0.88)' : 'rgba(246, 241, 231, 0.78)';
    ctx.font = `600 24px ${mono}`;
    ctx.fillText(
      `${stats.favoriteCourse.attemptsCount} lượt (${stats.favoriteCourse.sharePct}%) • TB ${stats.favoriteCourse.avgScore.toFixed(2)}đ`,
      padX + 36,
      Math.max(afterTitleY + 14, favY + 218),
    );
  }

  // 9. Unlocked Badges Stamps
  const badgeSectionY = favY + favH + 46;
  ctx.textAlign = 'left';
  ctx.fillStyle = isGold ? accentPrimary : inkMain;
  ctx.font = `800 20px ${mono}`;
  ctx.fillText(`HUY HIỆU ĐÃ MỞ KHÓA (${stats.unlockedBadges.length})`, padX, badgeSectionY);

  let bx = padX;
  let by = badgeSectionY + 26;
  if (stats.unlockedBadges.length === 0) {
    ctx.fillStyle = inkMuted;
    ctx.font = `600 24px ${sans}`;
    ctx.fillText('Hoàn thành thêm đề để mở khóa huy hiệu đầu tiên!', padX, by + 34);
  } else {
    for (const b of stats.unlockedBadges.slice(0, 6)) {
      const label = `${b.emoji} ${b.title}`;
      ctx.font = `800 22px ${sans}`;
      const pillW = Math.min(innerW, ctx.measureText(label).width + 44);
      if (bx + pillW > padX + innerW) {
        bx = padX;
        by += 68;
      }
      if (by > fy + fh - 190) break;

      drawRoundedRect(ctx, bx + 3, by + 3, pillW, 52, 26);
      ctx.fillStyle = borderMain;
      ctx.fill();

      drawRoundedRect(ctx, bx, by, pillW, 52, 26);
      ctx.fillStyle = cardSurface;
      ctx.fill();
      ctx.strokeStyle = borderMain;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.fillStyle = inkMain;
      ctx.fillText(label, bx + 22, by + 34);
      bx += pillW + 16;
    }
  }

  // 10. Footer with dashed line + barcode
  const footY = fy + fh - 110;
  ctx.save();
  ctx.strokeStyle = isGold ? 'rgba(229, 185, 76, 0.45)' : 'rgba(23, 18, 25, 0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(padX, footY);
  ctx.lineTo(padX + innerW, footY);
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = inkMuted;
  ctx.font = `600 22px ${sans}`;
  ctx.fillText('Ôn thi miễn phí tại hnue-quiz.iamjulies.id.vn', padX, footY + 58);

  // Barcode
  const bcX = fx + fw - 230;
  const bcY = footY + 20;
  const widths = [3, 1, 4, 2, 1, 3, 2, 4, 1, 2, 3, 1, 4, 2, 3, 1, 2, 4];
  let curBcX = bcX;
  ctx.fillStyle = isGold ? accentPrimary : INK;
  widths.forEach((bw, i) => {
    if (i % 2 === 0) {
      ctx.fillRect(curBcX, bcY, bw * 2, 32);
    }
    curBcX += bw * 2 + 2;
  });
  ctx.textAlign = 'right';
  ctx.fillStyle = isGold ? accentBright : INK;
  ctx.font = `800 18px ${mono}`;
  ctx.fillText(isGold ? 'HNUE•GOLD' : 'HNUE•K76', fx + fw - 52, bcY + 54);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không thể xuất ảnh PNG.'));
      },
      'image/png',
      1,
    );
  });
}
