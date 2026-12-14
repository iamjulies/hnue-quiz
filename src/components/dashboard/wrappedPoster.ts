import { formatTotalStudyTime } from '../StudyStatsSection';
import type { WrappedStats } from './streakAndBadges';

export interface WrappedPosterInput {
  displayName: string;
  affiliation: string;
  rankLabel: string;
  avatarUrl?: string | null;
  stats: WrappedStats;
  isLoveTheme: boolean;
}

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

  // Ellipsize last line if overflow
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

function drawAuroraGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  colorInner: string,
  colorOuter: string,
) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  g.addColorStop(0, colorInner);
  g.addColorStop(0.55, colorOuter);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
}

export async function generateWrappedPosterPng(
  input: WrappedPosterInput,
): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

  const { stats, isLoveTheme } = input;
  const fontStack = '"Plus Jakarta Sans", "Inter", "Segoe UI", system-ui, sans-serif';

  // 1. Deep background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  if (isLoveTheme) {
    bgGrad.addColorStop(0, '#E0F2FE');
    bgGrad.addColorStop(0.5, '#FCE7F3');
    bgGrad.addColorStop(1, '#FFF5F8');
  } else {
    bgGrad.addColorStop(0, '#070B19');
    bgGrad.addColorStop(0.45, '#141136');
    bgGrad.addColorStop(1, '#1E143B');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. Aurora Radial Glows (soft diffused blobs, no hard circle outlines)
  if (isLoveTheme) {
    drawAuroraGlow(ctx, 200, 260, 520, 'rgba(56, 189, 248, 0.34)', 'rgba(56, 189, 248, 0.08)');
    drawAuroraGlow(ctx, 880, 620, 560, 'rgba(244, 114, 182, 0.36)', 'rgba(244, 114, 182, 0.09)');
    drawAuroraGlow(ctx, 320, 1480, 520, 'rgba(192, 132, 252, 0.24)', 'rgba(192, 132, 252, 0.06)');
  } else {
    drawAuroraGlow(ctx, 180, 280, 540, 'rgba(99, 102, 241, 0.42)', 'rgba(99, 102, 241, 0.12)');
    drawAuroraGlow(ctx, 920, 660, 580, 'rgba(16, 185, 129, 0.30)', 'rgba(16, 185, 129, 0.08)');
    drawAuroraGlow(ctx, 300, 1440, 560, 'rgba(236, 72, 153, 0.28)', 'rgba(236, 72, 153, 0.07)');
  }

  // 3. Wavy decorative curves + dot grid
  ctx.save();
  ctx.strokeStyle = isLoveTheme ? 'rgba(236, 72, 153, 0.14)' : 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    const yOff = 1520 + i * 48;
    ctx.moveTo(0, yOff);
    ctx.bezierCurveTo(320, yOff - 90, 720, yOff + 90, W, yOff - 40);
    ctx.stroke();
  }
  ctx.fillStyle = isLoveTheme ? 'rgba(219, 39, 119, 0.12)' : 'rgba(255, 255, 255, 0.08)';
  for (let gx = 72; gx <= W - 72; gx += 44) {
    for (let gy = 80; gy <= 260; gy += 44) {
      ctx.beginPath();
      ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  const textPrimary = isLoveTheme ? '#3B1D36' : '#FFFFFF';
  const textSecondary = isLoveTheme ? '#6D4C64' : 'rgba(226, 232, 240, 0.78)';
  const cardBg = isLoveTheme ? 'rgba(255, 251, 252, 0.88)' : 'rgba(15, 23, 42, 0.62)';
  const cardBorder = isLoveTheme ? 'rgba(244, 114, 182, 0.42)' : 'rgba(255, 255, 255, 0.14)';

  // 4. Top Brand & Period Pill
  ctx.textAlign = 'left';
  ctx.fillStyle = isLoveTheme ? '#DB2777' : '#A5B4FC';
  ctx.font = `800 28px ${fontStack}`;
  ctx.fillText(isLoveTheme ? 'hnue quiz • a girl so in love' : 'HNUE QUIZ WRAPPED', 72, 118);

  drawRoundedRect(ctx, 730, 82, 278, 54, 27);
  ctx.fillStyle = isLoveTheme ? '#FCE7F3' : 'rgba(99, 102, 241, 0.25)';
  ctx.fill();
  ctx.strokeStyle = isLoveTheme ? '#F472B6' : 'rgba(165, 180, 252, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = isLoveTheme ? '#BE185D' : '#E0E7FF';
  ctx.font = `800 24px ${fontStack}`;
  ctx.fillText(stats.periodLabel.toUpperCase(), 869, 118);

  // 5. Profile Header Card
  drawRoundedRect(ctx, 72, 176, 936, 230, 36);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Avatar
  const avX = 182;
  const avY = 291;
  const avR = 72;
  const avatarImg = input.avatarUrl ? await loadImageWithTimeout(input.avatarUrl) : null;
  ctx.save();
  ctx.beginPath();
  ctx.arc(avX, avY, avR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (avatarImg) {
    ctx.drawImage(avatarImg, avX - avR, avY - avR, avR * 2, avR * 2);
  } else {
    const avGrad = ctx.createLinearGradient(avX - avR, avY - avR, avX + avR, avY + avR);
    avGrad.addColorStop(0, isLoveTheme ? '#EC4899' : '#6366F1');
    avGrad.addColorStop(1, isLoveTheme ? '#38BDF8' : '#10B981');
    ctx.fillStyle = avGrad;
    ctx.fillRect(avX - avR, avY - avR, avR * 2, avR * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = `800 54px ${fontStack}`;
    ctx.fillText((input.displayName || 'H').charAt(0).toUpperCase(), avX, avY + 19);
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = textPrimary;
  ctx.font = `800 40px ${fontStack}`;
  drawWrappedText(ctx, input.displayName || 'Thành viên HNUE', 284, 250, 680, 46, 1);

  ctx.fillStyle = textSecondary;
  ctx.font = `600 24px ${fontStack}`;
  drawWrappedText(
    ctx,
    `${input.affiliation || 'Sinh viên'} • ${input.rankLabel}`,
    284,
    296,
    680,
    32,
    1,
  );

  // Persona Stamp
  drawRoundedRect(ctx, 284, 326, 360, 46, 23);
  ctx.fillStyle = isLoveTheme ? '#0EA5E9' : '#10B981';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 22px ${fontStack}`;
  ctx.fillText(`✦ Hệ ôn thi: ${stats.personaTitle}`, 306, 357);

  // 6. Hero Stat + 4-week mini bar chart
  drawRoundedRect(ctx, 72, 442, 936, 320, 40);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = textSecondary;
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText('SỐ CÂU HỎI ĐÃ CHINH PHỤC', 116, 510);

  const numGrad = ctx.createLinearGradient(116, 530, 520, 690);
  if (isLoveTheme) {
    numGrad.addColorStop(0, '#DB2777');
    numGrad.addColorStop(1, '#0284C7');
  } else {
    numGrad.addColorStop(0, '#34D399');
    numGrad.addColorStop(0.55, '#38BDF8');
    numGrad.addColorStop(1, '#A78BFA');
  }
  ctx.fillStyle = numGrad;
  ctx.font = `900 132px ${fontStack}`;
  ctx.fillText(String(stats.totalQuestionsConquered), 112, 650);

  ctx.fillStyle = textSecondary;
  ctx.font = `600 24px ${fontStack}`;
  ctx.fillText(`Giờ vàng học tập: ${stats.peakHourLabel}`, 116, 712);

  // 4-week mini bar chart on right side
  const chartX = 640;
  const chartBaseY = 675;
  const maxBar = Math.max(1, ...stats.weeklyBars);
  const barW = 54;
  const barGap = 24;
  stats.weeklyBars.forEach((val, idx) => {
    const h = Math.max(22, Math.round((val / maxBar) * 140));
    const bx = chartX + idx * (barW + barGap);
    const by = chartBaseY - h;
    drawRoundedRect(ctx, bx, by, barW, h, 14);
    const bGrad = ctx.createLinearGradient(bx, by, bx, chartBaseY);
    if (isLoveTheme) {
      bGrad.addColorStop(0, '#EC4899');
      bGrad.addColorStop(1, '#38BDF8');
    } else {
      bGrad.addColorStop(0, '#818CF8');
      bGrad.addColorStop(1, '#34D399');
    }
    ctx.fillStyle = bGrad;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = textSecondary;
    ctx.font = `700 20px ${fontStack}`;
    ctx.fillText(`T${idx + 1}`, bx + barW / 2, chartBaseY + 32);
  });

  // 7. 4 Metric Cards (2x2)
  const metrics = [
    { label: 'Lượt làm đề', val: `${stats.attemptCount} lượt` },
    { label: 'Điểm cao nhất', val: `${stats.bestScore.toFixed(2)} / 10` },
    { label: 'Chuỗi dài nhất', val: `${stats.maxStreak} ngày` },
    { label: 'Thời gian ôn', val: formatTotalStudyTime(stats.totalDurationSec) },
  ];
  ctx.textAlign = 'left';
  metrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const mx = 72 + col * 480;
    const my = 798 + row * 194;
    drawRoundedRect(ctx, mx, my, 456, 170, 32);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = textSecondary;
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText(m.label, mx + 36, my + 60);

    ctx.fillStyle = textPrimary;
    ctx.font = `900 44px ${fontStack}`;
    drawWrappedText(ctx, m.val, mx + 36, my + 124, 384, 48, 1);
  });

  // 8. Favorite Course Card with drawWrappedText
  drawRoundedRect(ctx, 72, 1200, 936, 260, 38);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = isLoveTheme ? '#DB2777' : '#34D399';
  ctx.font = `800 24px ${fontStack}`;
  ctx.fillText('HỌC PHẦN CHÂN ÁI', 112, 1262);

  const favTitle = stats.favoriteCourse
    ? `${stats.favoriteCourse.code} — ${stats.favoriteCourse.name}`
    : 'Chưa có học phần nổi bật trong kỳ này';
  ctx.fillStyle = textPrimary;
  ctx.font = `800 38px ${fontStack}`;
  const nextY = drawWrappedText(ctx, favTitle, 112, 1322, 856, 48, 2);

  if (stats.favoriteCourse) {
    ctx.fillStyle = textSecondary;
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(
      `${stats.favoriteCourse.attemptsCount} lượt luyện (${stats.favoriteCourse.sharePct}%) • Điểm TB ${stats.favoriteCourse.avgScore.toFixed(2)}`,
      112,
      Math.max(nextY + 18, 1418),
    );
  }

  // 9. Unlocked Badges Strip
  drawRoundedRect(ctx, 72, 1496, 936, 224, 36);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = textSecondary;
  ctx.font = `800 24px ${fontStack}`;
  ctx.fillText(`HUY HIỆU ĐÃ MỞ KHÓA (${stats.unlockedBadges.length})`, 112, 1556);

  if (stats.unlockedBadges.length === 0) {
    ctx.fillStyle = textSecondary;
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillText('Hãy làm thêm bộ đề để mở khóa huy hiệu đầu tiên!', 112, 1630);
  } else {
    let bx = 112;
    const by = 1590;
    for (const b of stats.unlockedBadges.slice(0, 4)) {
      const chipText = `${b.emoji} ${b.title}`;
      ctx.font = `700 22px ${fontStack}`;
      const chipW = Math.min(240, ctx.measureText(chipText).width + 44);
      if (bx + chipW > 970) break;
      drawRoundedRect(ctx, bx, by, chipW, 64, 22);
      ctx.fillStyle = isLoveTheme ? '#FCE7F3' : 'rgba(99, 102, 241, 0.25)';
      ctx.fill();
      ctx.strokeStyle = isLoveTheme ? '#F472B6' : 'rgba(165, 180, 252, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = textPrimary;
      ctx.fillText(chipText, bx + 20, by + 40);
      bx += chipW + 16;
    }
  }

  // 10. Footer link
  ctx.textAlign = 'center';
  ctx.fillStyle = textSecondary;
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText('iamjulies.github.io/hnue-quiz', W / 2, 1835);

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
