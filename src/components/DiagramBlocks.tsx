import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../lib/theme';

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polygon',
  'polyline',
  'text',
  'tspan',
  'defs',
  'marker',
  'lineargradient',
  'stop',
]);

export function sanitizeSvgMarkup(rawSvg: string): string | null {
  const trimmed = rawSvg
    .trim()
    .replace(/\[([^\]\s]+)\]\((https?:\/\/[^)\s]+)\)/g, '$2');
  if (!trimmed || typeof DOMParser === 'undefined') return null;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;

    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;

    const cleanNode = (el: Element) => {
      const children = Array.from(el.children);
      for (const child of children) {
        const tag = child.tagName.toLowerCase();
        if (!ALLOWED_SVG_TAGS.has(tag)) {
          child.remove();
          continue;
        }
        cleanNode(child);
      }

      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();

        if (
          name.startsWith('on') ||
          name === 'href' ||
          name === 'xlink:href' ||
          name.endsWith(':href')
        ) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (/javascript:|data:text\/html|https?:\/\//i.test(val)) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (name === 'style' && /expression\s*\(/i.test(val)) {
          el.removeAttribute(attr.name);
        }
      }
    };

    cleanNode(root);

    if (!root.getAttribute('viewBox')) {
      const w = parseFloat(root.getAttribute('width') || '');
      const h = parseFloat(root.getAttribute('height') || '');
      const vbW = Number.isFinite(w) && w > 0 ? w : 400;
      const vbH = Number.isFinite(h) && h > 0 ? h : 260;
      root.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);
    }

    root.removeAttribute('width');
    root.removeAttribute('height');
    root.setAttribute('class', 'mx-auto block h-auto max-h-80 max-w-full');

    return new XMLSerializer().serializeToString(root);
  } catch {
    return null;
  }
}

export const SanitizedSvgBlock: React.FC<{ svg: string }> = ({ svg }) => {
  const sanitized = useMemo(() => sanitizeSvgMarkup(svg), [svg]);

  if (!sanitized) {
    return (
      <div className="my-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        Không thể hiển thị hình vẽ SVG (cú pháp chưa hợp lệ).
      </div>
    );
  }

  return (
    <div
      className="my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 print:border-slate-300 print:bg-white print:text-slate-900 print:shadow-none"
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};

export const SmilesDiagramBlock: React.FC<{ smiles: string }> = ({ smiles }) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark' || theme === 'guts';
  const [isPrinting, setIsPrinting] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [failed, setFailed] = useState(false);

  const cleanSmiles = useMemo(() => smiles.trim().split(/\s+/)[0] || '', [smiles]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia?.('print');
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    const onMediaChange = (e: MediaQueryListEvent) => setIsPrinting(e.matches);

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    mql?.addEventListener?.('change', onMediaChange);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      mql?.removeEventListener?.('change', onMediaChange);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const target = svgRef.current;
    if (!target || !cleanSmiles) {
      setFailed(true);
      return;
    }

    target.innerHTML = '';

    void import('smiles-drawer')
      .then((mod) => {
        if (cancelled || !svgRef.current) return;
        const SmilesNs = (mod.default || mod) as {
          SmiDrawer: new (opts?: Record<string, unknown>) => {
            draw: (
              smilesStr: string,
              el: SVGElement,
              themeName?: string,
              onSuccess?: () => void,
              onError?: (err: unknown) => void,
            ) => void;
          };
        };

        const drawer = new SmilesNs.SmiDrawer({
          width: 280,
          height: 160,
          bondLength: 22,
          bondThickness: 1.5,
          fontSizeLarge: 11,
          fontSizeSmall: 7,
          padding: 14,
          compactDrawing: false,
          terminalCarbons: true,
        });

        drawer.draw(
          cleanSmiles,
          svgRef.current,
          isDark && !isPrinting ? 'dark' : 'light',
          () => {
            if (!cancelled) setFailed(false);
          },
          () => {
            if (!cancelled) setFailed(true);
          },
        );
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [cleanSmiles, isDark, isPrinting]);

  if (failed) {
    return (
      <div className="my-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 print:border-slate-300 print:bg-white print:text-slate-900">
        Công thức cấu tạo (SMILES): <code className="font-mono font-semibold">{cleanSmiles || smiles}</code>
      </div>
    );
  }

  return (
    <div className="smiles-diagram-box my-2.5 inline-flex max-w-full items-center justify-center rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 print:border-slate-300 print:bg-white print:text-slate-900 print:shadow-none">
      <svg
        ref={svgRef}
        aria-label={`Công thức cấu tạo ${cleanSmiles}`}
        className="mx-auto h-40 w-[280px] max-w-full shrink-0"
      />
    </div>
  );
};
