import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../lib/shareUrl';

interface QuizQrModalProps {
  open: boolean;
  onClose: () => void;
  quiz: {
    id: string;
    title: string;
    share_code: string;
    created_at?: string | null;
    updated_at?: string | null;
  } | null;
}

export function buildQuizShareUrl(
  quizId: string,
  timestamps?: { created_at?: string | null; updated_at?: string | null } | null,
): string {
  return appendUpdatedVersionParam(buildOriginPathUrl(`quiz/${quizId}`), timestamps);
}

export async function generateQuizQrDataUrl(
  quizId: string,
  width = 320,
  dark = '#0f172a',
): Promise<string> {
  return QRCode.toDataURL(buildQuizShareUrl(quizId), {
    width,
    margin: width <= 280 ? 1 : 2,
    errorCorrectionLevel: 'M',
    color: {
      dark,
      light: '#ffffff',
    },
  });
}

export const QuizQrModal: React.FC<QuizQrModalProps> = ({ open, onClose, quiz }) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const shareUrl = quiz ? buildQuizShareUrl(quiz.id, quiz) : '';

  useEffect(() => {
    if (!open || !quiz?.id) return;
    let active = true;

    generateQuizQrDataUrl(quiz.id, 320)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, quiz?.id, onClose]);

  if (!open || !quiz) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPng = async () => {
    try {
      const highResQrUrl = await generateQuizQrDataUrl(quiz.id, 640);

      const img = new Image();
      img.src = highResQrUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('QR load failed'));
      });

      const canvas = document.createElement('canvas');
      const cardW = 760;
      const cardH = 880;
      canvas.width = cardW;
      canvas.height = cardH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cardW, cardH);

        ctx.fillStyle = '#4f46e5';
        ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`HNUE Quiz  •  Mã đề: ${quiz.share_code}`, cardW / 2, 62);

        ctx.drawImage(img, (cardW - 620) / 2, 92, 620, 620);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
        const cleanTitle = quiz.title.normalize('NFC');
        const truncated = cleanTitle.length > 46 ? `${cleanTitle.slice(0, 43)}...` : cleanTitle;
        ctx.fillText(truncated, cardW / 2, 766);

        ctx.fillStyle = '#64748b';
        ctx.font = '18px system-ui, -apple-system, sans-serif';
        ctx.fillText('Quét mã QR bằng camera hoặc Zalo để vào thi ngay', cardW / 2, 814);

        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `QR-HNUE-Quiz-${quiz.share_code || quiz.id}.png`;
        a.click();
        return;
      }

      const fallback = document.createElement('a');
      fallback.href = highResQrUrl;
      fallback.download = `QR-HNUE-Quiz-${quiz.share_code || quiz.id}.png`;
      fallback.click();
    } catch {
      // ignore download errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-modal-pop w-full max-w-sm overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 p-6 shadow-2xl dark:border-white/12 dark:bg-slate-900/95"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <QrCode className="h-4 w-4" />
            </span>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Mã QR chia sẻ đề
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-center">
          <span className="inline-block rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            Mã đề: {quiz.share_code}
          </span>
          <h3 className="line-clamp-2 text-sm font-bold text-slate-900 dark:text-white">
            {quiz.title}
          </h3>

          <div className="mx-auto inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Mã QR đề ${quiz.share_code}`}
                className="h-52 w-52 object-contain"
              />
            ) : (
              <div className="h-52 w-52 animate-pulse rounded-xl bg-slate-100" />
            )}
          </div>

          <p className="truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            {shareUrl}
          </p>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Đã copy link' : 'Copy link'}
            </button>
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Tải ảnh QR (.png)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
