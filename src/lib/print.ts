import type { DropdownMatchItem } from '../types/database';

export type PrintMode = 'result' | 'exam' | 'wrong-bank' | 'note' | 'omr';

export interface PrintWithKatexReadyOptions {
  /** Tên file PDF gợi ý (trình duyệt lấy từ document.title). */
  fileTitle: string;
  /** Chế độ in để cách ly phiếu in trong @media print (`data-print-mode` trên `document.body`). */
  printMode?: PrintMode;
  /** Danh sách URL ảnh cần preload trước khi mở hộp thoại in (VD: image_url, option_images). */
  preloadImageUrls?: string[];
  /** Gọi trước khi chờ font (bật vùng in off-screen / trạng thái loading). */
  onBefore?: () => void;
  /** Gọi khi kết thúc in hoặc có lỗi (tắt vùng in / trạng thái loading). */
  onAfter?: () => void;
}

const INVALID_FILENAME_CHARS = /[/\\:*?"<>|]/g;

export function sanitizeFileTitle(raw: string): string {
  return raw.normalize('NFC').replace(INVALID_FILENAME_CHARS, '').replace(/\s+/g, ' ').trim();
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function waitForSingleImage(img: HTMLImageElement): Promise<void> {
  if (!img.complete) {
    await new Promise<void>((resolve) => {
      const done = () => {
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
        resolve();
      };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }
  if (img.naturalWidth > 0 && typeof img.decode === 'function') {
    await img.decode().catch(() => {});
  }
}

async function waitForImagesReady(
  timeoutMs = 8000,
  selector = 'img',
  preloadImageUrls: string[] = [],
): Promise<void> {
  const uniqueUrls = Array.from(
    new Set(preloadImageUrls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)),
  );
  const urlPromises = uniqueUrls.map(async (url) => {
    const preloader = new Image();
    preloader.src = url;
    await waitForSingleImage(preloader);
  });

  const scoped = Array.from(document.querySelectorAll<HTMLImageElement>(selector));
  const images = scoped.length > 0 ? scoped : Array.from(document.querySelectorAll('img'));
  const domPromises = images.map(waitForSingleImage);

  const allPromises = [...urlPromises, ...domPromises];
  if (allPromises.length === 0) return;

  await Promise.race([Promise.allSettled(allPromises), delay(timeoutMs)]);
}

/**
 * Chờ font KaTeX và hình ảnh sẵn sàng rồi mới mở hộp thoại in, đồng thời đổi tạm document.title
 * để trình duyệt điền tên file PDF chuẩn; khôi phục tiêu đề khi in xong.
 */
export async function printWithKatexReady(options: PrintWithKatexReadyOptions): Promise<void> {
  const { fileTitle, printMode, preloadImageUrls, onBefore, onAfter } = options;
  const previousTitle = document.title;
  const previousPrintMode = document.body.dataset.printMode;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    window.removeEventListener('afterprint', cleanup);
    document.title = previousTitle;
    if (previousPrintMode) {
      document.body.dataset.printMode = previousPrintMode;
    } else {
      delete document.body.dataset.printMode;
    }
    onAfter?.();
  };

  window.addEventListener('afterprint', cleanup);

  try {
    if (printMode) {
      document.body.dataset.printMode = printMode;
    }
    onBefore?.();

    // Cho React render vùng in off-screen trước khi ép tải font.
    await nextFrame();
    await nextFrame();

    if ('fonts' in document) {
      const vnSample = 'Tiếng Việt phần tập đều 0123456789';
      await Promise.allSettled([
        document.fonts.load('12pt KaTeX_Main'),
        document.fonts.load('12pt KaTeX_Math'),
        document.fonts.load('12pt "Noto Serif"', vnSample),
        document.fonts.load('700 12pt "Noto Serif"', vnSample),
        document.fonts.load('italic 12pt "Noto Serif"', vnSample),
        document.fonts.load('12pt "Plus Jakarta Sans"', vnSample),
        document.fonts.load('700 12pt "Plus Jakarta Sans"', vnSample),
        document.fonts.load('12pt "IBM Plex Mono"', vnSample),
      ]);
      await document.fonts.ready;
    }

    await waitForImagesReady(
      8000,
      printMode === 'exam' ? '.print-exam-sheet img' : 'img',
      preloadImageUrls,
    );
    await nextFrame();
    await delay(150);

    document.title = sanitizeFileTitle(fileTitle) || previousTitle;
    window.print();
  } finally {
    // window.print() chặn đến khi hộp thoại đóng ở hầu hết trình duyệt;
    // afterprint là lớp dự phòng cho các trình duyệt in bất đồng bộ.
    cleanup();
  }
}

/**
 * Builds a numbered choice bank (1, 2, 3...) for printing `dropdown_match` questions on paper.
 */
export function buildDropdownPrintBank(items: DropdownMatchItem[]): {
  bank: string[];
  answerSummary: string;
  compactSummary: string;
} {
  const bank: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    for (const c of item.choices ?? []) {
      const val = String(c ?? '').trim();
      if (val && !seen.has(val)) {
        seen.add(val);
        bank.push(val);
      }
    }
  }
  const answerSummary = items
    .map((item) => {
      const numIdx = bank.indexOf(item.answer);
      const ansDisplay = numIdx >= 0 ? `${numIdx + 1} (${item.answer})` : item.answer;
      return `${item.label} ${ansDisplay}`;
    })
    .join(' • ');

  const compactSummary = items
    .map((item, idx) => {
      const subLbl = String.fromCharCode(97 + idx);
      const numIdx = bank.indexOf(item.answer);
      return `${subLbl})${numIdx >= 0 ? numIdx + 1 : '?'}`;
    })
    .join(' ');

  return { bank, answerSummary, compactSummary };
}

export type PrintPartKey =
  | 'mcq'
  | 'multi_select'
  | 'true_false'
  | 'short_answer'
  | 'dropdown_match';

export function getPrintPartHeaderLabel(
  part: PrintPartKey,
  options: {
    isMixed: boolean;
    isLegacyThreePart: boolean;
    pointsFormatted: string;
    tfHeaderHint?: string;
  },
): string {
  const { isMixed, isLegacyThreePart, pointsFormatted, tfHeaderHint = 'mỗi ý a, b, c, d chọn Đúng hoặc Sai' } =
    options;

  if (isLegacyThreePart) {
    if (part === 'mcq') {
      return `PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${pointsFormatted} điểm)`;
    }
    if (part === 'true_false') {
      return `${isMixed ? 'PHẦN II. ' : ''}Câu trắc nghiệm đúng sai (${pointsFormatted} điểm — ${tfHeaderHint})`;
    }
    if (part === 'short_answer') {
      return `${isMixed ? 'PHẦN III. ' : ''}Câu trắc nghiệm trả lời ngắn (${pointsFormatted} điểm — điền số nguyên hoặc số thập phân, không ghi đơn vị)`;
    }
  }

  switch (part) {
    case 'mcq':
      return `${isMixed ? 'PHẦN I. ' : ''}Trắc nghiệm 4 lựa chọn (${pointsFormatted} điểm)`;
    case 'multi_select':
      return `${isMixed ? 'PHẦN II. ' : ''}Chọn nhiều đáp án (${pointsFormatted} điểm — tô tất cả phương án đúng)`;
    case 'true_false':
      return `${isMixed ? 'PHẦN III. ' : ''}Câu trắc nghiệm đúng sai (${pointsFormatted} điểm — ${tfHeaderHint})`;
    case 'short_answer':
      return `${isMixed ? 'PHẦN IV. ' : ''}Câu trắc nghiệm trả lời ngắn (${pointsFormatted} điểm — điền số nguyên hoặc số thập phân, không ghi đơn vị)`;
    case 'dropdown_match':
      return `${isMixed ? 'PHẦN V. ' : ''}Ghép nối / Chọn đáp án từ ngân hàng (${pointsFormatted} điểm — tô số tương ứng theo từng mục)`;
  }
}
