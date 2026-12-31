import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { isDarkTheme, useTheme } from '../lib/theme';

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
  'radialgradient',
  'stop',
  'clippath',
]);

export function sanitizeSvgMarkup(rawSvg: string, opts?: { compact?: boolean }): string | null {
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

        if (/javascript:|vbscript:|data:text\/html|data:image|https?:\/\//i.test(val)) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (
          name === 'style' &&
          (/expression\s*\(/i.test(val) ||
            /@import/i.test(val) ||
            (/url\s*\(/i.test(val) && !/^.*url\(\s*#[\w-]+\s*\)/i.test(val)))
        ) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (name === 'stroke' || name === 'fill') {
          const normalizedColor = val.toLowerCase().replace(/\s+/g, '');
          if (
            normalizedColor === '#000' ||
            normalizedColor === '#000000' ||
            normalizedColor === 'black' ||
            normalizedColor === 'rgb(0,0,0)'
          ) {
            el.setAttribute(attr.name, 'currentColor');
          }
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
    root.setAttribute(
      'class',
      opts?.compact
        ? 'mx-auto block h-auto max-h-40 w-full max-w-full'
        : 'mx-auto block h-auto max-h-80 max-w-full',
    );

    return new XMLSerializer().serializeToString(root);
  } catch {
    return null;
  }
}

export const SanitizedSvgBlock: React.FC<{ svg: string; compact?: boolean }> = ({
  svg,
  compact = false,
}) => {
  const sanitized = useMemo(() => sanitizeSvgMarkup(svg, { compact }), [svg, compact]);

  if (!sanitized) {
    return (
      <div className="my-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        Không thể hiển thị hình vẽ SVG (cú pháp chưa hợp lệ).
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'mt-1.5 flex w-full items-center justify-center overflow-x-auto rounded-lg border border-slate-200/80 bg-white/95 p-2 text-slate-900 dark:border-slate-700/80 dark:bg-slate-900/95 dark:text-slate-100 print:border-slate-400 print:bg-white print:p-1.5 print:text-slate-900'
          : 'my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 print:border-slate-300 print:bg-white print:text-slate-900 print:shadow-none'
      }
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};

export const SmilesDiagramBlock: React.FC<{ smiles: string }> = ({ smiles }) => {
  const { theme } = useTheme();
  const isDark = isDarkTheme(theme);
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

// ==================== MERMAID DIAGRAM BLOCK ====================

let mermaidRenderSeq = 0;

export const MermaidDiagramBlock: React.FC<{ code: string }> = ({ code }) => {
  const { theme } = useTheme();
  const isDark = isDarkTheme(theme);
  const [isPrinting, setIsPrinting] = useState(false);
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const uid = useId().replace(/:/g, '');
  const cleanCode = useMemo(() => code.trim(), [code]);

  useEffect(() => {
    const handleBeforePrint = () => setIsPrinting(true);
    const handleAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    const mq = window.matchMedia?.('print');
    const handleMq = (e: MediaQueryListEvent) => setIsPrinting(e.matches);
    mq?.addEventListener?.('change', handleMq);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      mq?.removeEventListener?.('change', handleMq);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!cleanCode) {
      setFailed(true);
      setSvgMarkup(null);
      return;
    }

    import('mermaid')
      .then(async (mod) => {
        if (cancelled) return;
        const mermaid = mod.default;
        const useDarkMermaid = isDark && !isPrinting;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: useDarkMermaid ? 'dark' : 'default',
          ...(useDarkMermaid
            ? {
                themeVariables: {
                  primaryColor: '#1e293b',
                  primaryTextColor: '#f8fafc',
                  primaryBorderColor: '#60a5fa',
                  lineColor: '#94a3b8',
                  textColor: '#f8fafc',
                },
              }
            : {}),
        });
        mermaidRenderSeq += 1;
        const renderId = `hnue_mmd_${uid}_${mermaidRenderSeq}`;
        const { svg } = await mermaid.render(renderId, cleanCode);
        if (cancelled) return;
        // Preserve Mermaid v13 CSS variables in inline style while enforcing responsive sizing
        const normalizedSvg = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
          const layoutStyle = 'max-width:100%;height:auto;display:block;margin:0 auto;';
          const styleMatch = attrs.match(/\sstyle="([^"]*)"/i);
          if (styleMatch) {
            const existingStyle = styleMatch[1].trim().replace(/;+$/, '');
            const mergedStyle = existingStyle ? `${existingStyle};${layoutStyle}` : layoutStyle;
            return `<svg${attrs.replace(/\sstyle="[^"]*"/i, ` style="${mergedStyle}"`)}>`;
          }
          return `<svg${attrs} style="${layoutStyle}">`;
        });
        setSvgMarkup(normalizedSvg);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setSvgMarkup(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cleanCode, isDark, isPrinting, uid]);

  if (failed) {
    return (
      <div className="my-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 print:border-slate-300 print:bg-white print:text-slate-900">
        <div className="mb-1 font-bold">Không thể hiển thị sơ đồ Mermaid (cú pháp chưa hợp lệ):</div>
        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] opacity-85">
          <code>{cleanCode}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="mermaid-diagram-box my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 print:border-slate-300 print:bg-white print:text-slate-900 print:shadow-none">
      {svgMarkup ? (
        <div dangerouslySetInnerHTML={{ __html: svgMarkup }} />
      ) : (
        <div className="py-4 text-center text-xs text-slate-400">Đang vẽ sơ đồ...</div>
      )}
    </div>
  );
};

// ==================== CHART & FUNCTION GRAPH BLOCK ====================

interface ChartSeries {
  name?: string;
  values: number[];
}

interface ChartFunctionSpec {
  expr: string;
  label?: string;
}

interface ChartSpec {
  type: 'bar' | 'line' | 'pie' | 'function';
  title?: string;
  xLabel?: string;
  yLabel?: string;
  labels?: string[];
  series?: ChartSeries[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  functions?: ChartFunctionSpec[];
}

const CHART_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

function parseChartSpec(raw: string): ChartSpec | null {
  const cleaned = raw.trim().replace(/,\s*([}\]])/g, '$1');
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as Partial<ChartSpec>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      parsed.type !== 'bar' &&
      parsed.type !== 'line' &&
      parsed.type !== 'pie' &&
      parsed.type !== 'function'
    ) {
      return null;
    }
    return parsed as ChartSpec;
  } catch {
    return null;
  }
}

function computeNiceTicks(minVal: number, maxVal: number, targetCount = 5): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 1];
  let lo = minVal;
  let hi = maxVal;
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const rawStep = (hi - lo) / Math.max(2, targetCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(rawStep) || 1)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001 && ticks.length < 12; v += step) {
    ticks.push(Number(v.toPrecision(6)));
  }
  return ticks;
}

function formatTickNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toFixed(2)));
}

/** Safe recursive-descent math parser (no eval / Function constructor). */
function compileSafeMathExpr(rawExpr: string): ((x: number) => number) | null {
  const cleaned = rawExpr
    .trim()
    .replace(/^y\s*=\s*/i, '')
    .replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '')
    .replace(/−/g, '-');
  if (!cleaned) return null;

  type Tok =
    | { t: 'num'; v: number }
    | { t: 'id'; v: string }
    | { t: 'op'; v: string }
    | { t: 'lp' }
    | { t: 'rp' };

  const tokens: Tok[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = cleaned.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
      if (!m) return null;
      tokens.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      const m = cleaned.slice(i).match(/^[a-zA-Z]+/);
      if (!m) return null;
      tokens.push({ t: 'id', v: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ t: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ t: 'rp' });
      i++;
      continue;
    }
    return null;
  }

  // Insert implicit multiplication: num/rp/var before lp/id/num
  const expanded: Tok[] = [];
  const isVarOrConst = (tok: Tok) => tok.t === 'id' && (tok.v === 'x' || tok.v === 'pi' || tok.v === 'e');
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = expanded[expanded.length - 1];
    if (
      prev &&
      (prev.t === 'num' || prev.t === 'rp' || isVarOrConst(prev)) &&
      (cur.t === 'lp' || cur.t === 'id' || cur.t === 'num')
    ) {
      expanded.push({ t: 'op', v: '*' });
    }
    expanded.push(cur);
  }

  const parseWithX = (xVal: number): number => {
    let pos = 0;
    const peek = () => expanded[pos];
    const consume = () => expanded[pos++];

    const parseExpr = (): number => {
      let left = parseTerm();
      while (peek()?.t === 'op' && (peek() as { t: 'op'; v: string }).v.match(/^[+-]$/)) {
        const op = (consume() as { t: 'op'; v: string }).v;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parsePower();
      while (peek()?.t === 'op' && (peek() as { t: 'op'; v: string }).v.match(/^[*/]$/)) {
        const op = (consume() as { t: 'op'; v: string }).v;
        const right = parsePower();
        left = op === '*' ? left * right : left / right;
      }
      return left;
    };

    const parsePower = (): number => {
      const base = parseUnary();
      if (peek()?.t === 'op' && (peek() as { t: 'op'; v: string }).v === '^') {
        consume();
        const exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (): number => {
      const tok = peek();
      if (tok?.t === 'op' && (tok.v === '+' || tok.v === '-')) {
        consume();
        const val = parseUnary();
        return tok.v === '-' ? -val : val;
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const tok = consume();
      if (!tok) return NaN;
      if (tok.t === 'num') return tok.v;
      if (tok.t === 'lp') {
        const val = parseExpr();
        if (peek()?.t === 'rp') consume();
        return val;
      }
      if (tok.t === 'id') {
        if (tok.v === 'x') return xVal;
        if (tok.v === 'pi') return Math.PI;
        if (tok.v === 'e') return Math.E;
        if (peek()?.t === 'lp') {
          consume();
          const arg = parseExpr();
          if (peek()?.t === 'rp') consume();
          switch (tok.v) {
            case 'sin':
              return Math.sin(arg);
            case 'cos':
              return Math.cos(arg);
            case 'tan':
              return Math.tan(arg);
            case 'sqrt':
              return Math.sqrt(arg);
            case 'abs':
              return Math.abs(arg);
            case 'ln':
              return Math.log(arg);
            case 'log':
              return Math.log10(arg);
            case 'exp':
              return Math.exp(arg);
            case 'floor':
              return Math.floor(arg);
            case 'ceil':
              return Math.ceil(arg);
            default:
              return NaN;
          }
        }
      }
      return NaN;
    };

    const out = parseExpr();
    return pos === expanded.length ? out : NaN;
  };

  // Dry-run test at x = 0 and x = 1 to verify syntax validity
  const t0 = parseWithX(0);
  const t1 = parseWithX(1);
  if (Number.isNaN(t0) && Number.isNaN(t1) && Number.isNaN(parseWithX(2))) {
    return null;
  }
  return parseWithX;
}

export const ChartDiagramBlock: React.FC<{ spec: string }> = ({ spec }) => {
  const parsed = useMemo(() => parseChartSpec(spec), [spec]);

  if (!parsed) {
    return (
      <div className="my-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 print:border-slate-300 print:bg-white print:text-slate-900">
        <div className="mb-1 font-bold">Không thể hiển thị biểu đồ (JSON chưa hợp lệ):</div>
        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] opacity-85">
          <code>{spec.trim()}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3.5 text-slate-900 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 print:border-slate-300 print:bg-white print:text-slate-900 print:shadow-none">
      {parsed.title && (
        <div className="mb-2 text-center text-xs font-extrabold tracking-tight sm:text-sm">
          {parsed.title}
        </div>
      )}

      {parsed.type === 'pie' ? (
        <PieChartSvg spec={parsed} />
      ) : parsed.type === 'function' ? (
        <FunctionChartSvg spec={parsed} />
      ) : (
        <CartesianChartSvg spec={parsed} />
      )}
    </div>
  );
};

const CartesianChartSvg: React.FC<{ spec: ChartSpec }> = ({ spec }) => {
  const labels = spec.labels ?? [];
  const series = (spec.series ?? []).filter((s) => Array.isArray(s.values) && s.values.length > 0);
  if (labels.length === 0 || series.length === 0) {
    return <div className="py-4 text-center text-xs text-slate-400">Thiếu dữ liệu biểu đồ.</div>;
  }

  const W = 560;
  const H = 270;
  const padL = 54;
  const padR = 20;
  const padT = 18;
  const padB = spec.xLabel ? 56 : 40;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = series.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
  const minRaw = Math.min(0, ...allVals);
  const maxRaw = Math.max(0, ...allVals, 1);
  const ticks = computeNiceTicks(minRaw, maxRaw, 5);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const ySpan = Math.max(1e-6, yMax - yMin);
  const toY = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;
  const zeroY = toY(Math.max(yMin, Math.min(yMax, 0)));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block h-auto max-h-72 w-full max-w-[560px]">
        {/* Y-axis grid & labels */}
        {ticks.map((t, i) => {
          const y = toY(t);
          return (
            <g key={`yt-${i}`}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="currentColor"
                strokeOpacity={t === 0 ? 0.35 : 0.12}
                strokeWidth={t === 0 ? 1.2 : 1}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill="currentColor"
                opacity={0.75}
              >
                {formatTickNum(t)}
              </text>
            </g>
          );
        })}

        {/* Y axis line */}
        <line
          x1={padL}
          y1={padT}
          x2={padL}
          y2={padT + plotH}
          stroke="currentColor"
          strokeOpacity={0.4}
          strokeWidth={1.2}
        />

        {spec.yLabel && (
          <text
            x={14}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize={10}
            fontWeight="bold"
            fill="currentColor"
            opacity={0.75}
            transform={`rotate(-90 14 ${padT + plotH / 2})`}
          >
            {spec.yLabel}
          </text>
        )}

        {spec.xLabel && (
          <text
            x={padL + plotW / 2}
            y={H - 6}
            textAnchor="middle"
            fontSize={10}
            fontWeight="bold"
            fill="currentColor"
            opacity={0.75}
          >
            {spec.xLabel}
          </text>
        )}

        {spec.type === 'bar'
          ? labels.map((lbl, lIdx) => {
              const groupW = plotW / labels.length;
              const innerW = Math.min(groupW * 0.72, series.length * 36);
              const barW = Math.max(8, innerW / series.length - 3);
              const groupStartX = padL + lIdx * groupW + (groupW - series.length * (barW + 3)) / 2;
              return (
                <g key={`grp-${lIdx}`}>
                  {series.map((s, sIdx) => {
                    const val = s.values[lIdx] ?? 0;
                    const yVal = toY(val);
                    const barTop = Math.min(yVal, zeroY);
                    const barH = Math.max(1.5, Math.abs(zeroY - yVal));
                    const x = groupStartX + sIdx * (barW + 3);
                    const color = CHART_COLORS[sIdx % CHART_COLORS.length];
                    return (
                      <g key={`bar-${lIdx}-${sIdx}`}>
                        <rect
                          x={x}
                          y={barTop}
                          width={barW}
                          height={barH}
                          rx={3}
                          fill={color}
                          fillOpacity={0.88}
                        />
                        <text
                          x={x + barW / 2}
                          y={val >= 0 ? barTop - 4 : barTop + barH + 11}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight="bold"
                          fill="currentColor"
                          opacity={0.85}
                        >
                          {formatTickNum(val)}
                        </text>
                      </g>
                    );
                  })}
                  <text
                    x={padL + (lIdx + 0.5) * groupW}
                    y={padT + plotH + 16}
                    textAnchor="middle"
                    fontSize={10}
                    fill="currentColor"
                    opacity={0.8}
                  >
                    {lbl.length > 14 ? `${lbl.slice(0, 13)}…` : lbl}
                  </text>
                </g>
              );
            })
          : (
            <>
              {series.map((s, sIdx) => {
                const color = CHART_COLORS[sIdx % CHART_COLORS.length];
                const stepX = labels.length > 1 ? plotW / (labels.length - 1) : 0;
                const pts = labels.map((_, lIdx) => {
                  const x = labels.length > 1 ? padL + lIdx * stepX : padL + plotW / 2;
                  const y = toY(s.values[lIdx] ?? 0);
                  return { x, y, val: s.values[lIdx] ?? 0 };
                });
                const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
                return (
                  <g key={`line-${sIdx}`}>
                    <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
                    {pts.map((p, idx) => (
                      <g key={`pt-${sIdx}-${idx}`}>
                        <circle cx={p.x} cy={p.y} r={3.8} fill={color} stroke="#ffffff" strokeWidth={1.3} />
                        <text
                          x={p.x}
                          y={p.y - 7}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight="bold"
                          fill="currentColor"
                          opacity={0.85}
                        >
                          {formatTickNum(p.val)}
                        </text>
                      </g>
                    ))}
                  </g>
                );
              })}
              {labels.map((lbl, lIdx) => {
                const stepX = labels.length > 1 ? plotW / (labels.length - 1) : 0;
                const x = labels.length > 1 ? padL + lIdx * stepX : padL + plotW / 2;
                return (
                  <text
                    key={`xl-${lIdx}`}
                    x={x}
                    y={padT + plotH + 16}
                    textAnchor="middle"
                    fontSize={10}
                    fill="currentColor"
                    opacity={0.8}
                  >
                    {lbl.length > 14 ? `${lbl.slice(0, 13)}…` : lbl}
                  </text>
                );
              })}
            </>
          )}
      </svg>

      {series.some((s) => s.name) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-[11px] font-semibold">
          {series.map((s, idx) => (
            <span key={idx} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
              />
              {s.name || `Chuỗi ${idx + 1}`}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const PieChartSvg: React.FC<{ spec: ChartSpec }> = ({ spec }) => {
  const labels = spec.labels ?? [];
  const values = spec.series?.[0]?.values ?? [];
  const pairs = labels
    .map((label, idx) => ({ label, value: Math.max(0, Number(values[idx] ?? 0)) }))
    .filter((p) => Number.isFinite(p.value) && p.value > 0);
  const total = pairs.reduce((s, p) => s + p.value, 0);

  if (pairs.length === 0 || total <= 0) {
    return <div className="py-4 text-center text-xs text-slate-400">Thiếu dữ liệu biểu đồ tròn.</div>;
  }

  const cx = 115;
  const cy = 115;
  const r = 88;
  let angle = -Math.PI / 2;

  return (
    <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
      <svg viewBox="0 0 230 230" className="h-48 w-48 shrink-0">
        {pairs.map((p, idx) => {
          const frac = p.value / total;
          const sweep = frac * Math.PI * 2;
          const startA = angle;
          const endA = angle + sweep;
          angle = endA;
          const color = CHART_COLORS[idx % CHART_COLORS.length];

          if (pairs.length === 1) {
            return <circle key={idx} cx={cx} cy={cy} r={r} fill={color} />;
          }

          const x1 = cx + r * Math.cos(startA);
          const y1 = cy + r * Math.sin(startA);
          const x2 = cx + r * Math.cos(endA);
          const y2 = cy + r * Math.sin(endA);
          const largeArc = sweep > Math.PI ? 1 : 0;
          const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
          const midA = (startA + endA) / 2;
          const lx = cx + r * 0.62 * Math.cos(midA);
          const ly = cy + r * 0.62 * Math.sin(midA);

          return (
            <g key={idx}>
              <path d={d} fill={color} stroke="#ffffff" strokeWidth={1.6} />
              {frac >= 0.07 && (
                <text
                  x={lx}
                  y={ly + 3.5}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight="bold"
                  fill="#ffffff"
                >
                  {Math.round(frac * 100)}%
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="space-y-1.5 text-xs">
        {pairs.map((p, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-xs"
              style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
            />
            <span className="font-semibold">{p.label}:</span>
            <span className="opacity-80">
              {formatTickNum(p.value)} ({((p.value / total) * 100).toFixed(1)}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const FunctionChartSvg: React.FC<{ spec: ChartSpec }> = ({ spec }) => {
  const fns = (spec.functions ?? [])
    .map((f) => ({ ...f, compiled: compileSafeMathExpr(f.expr) }))
    .filter((f): f is { expr: string; label?: string; compiled: (x: number) => number } =>
      Boolean(f.compiled),
    );

  if (fns.length === 0) {
    return (
      <div className="py-4 text-center text-xs text-slate-400">
        Không thể phân tích biểu thức hàm số.
      </div>
    );
  }

  const xMin = Number.isFinite(spec.xDomain?.[0]) ? Number(spec.xDomain![0]) : -5;
  const xMax = Number.isFinite(spec.xDomain?.[1]) && spec.xDomain![1] > xMin ? Number(spec.xDomain![1]) : xMin + 10;
  const samples = 240;

  const sampledFns = fns.map((fn) => {
    const pts: Array<{ x: number; y: number }> = [];
    for (let s = 0; s <= samples; s++) {
      const x = xMin + (s / samples) * (xMax - xMin);
      const y = fn.compiled(x);
      pts.push({ x, y });
    }
    return { ...fn, pts };
  });

  let yMin = spec.yDomain?.[0];
  let yMax = spec.yDomain?.[1];
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || Number(yMax) <= Number(yMin)) {
    const finiteYs = sampledFns
      .flatMap((f) => f.pts.map((p) => p.y))
      .filter((y) => Number.isFinite(y) && Math.abs(y) < 1e4);
    const rawMin = finiteYs.length > 0 ? Math.min(-1, ...finiteYs) : -5;
    const rawMax = finiteYs.length > 0 ? Math.max(1, ...finiteYs) : 5;
    yMin = Math.max(-20, Math.floor(rawMin));
    yMax = Math.min(20, Math.ceil(rawMax));
  }

  const yLo = Number(yMin);
  const yHi = Number(yMax);
  const ySpan = Math.max(1e-6, yHi - yLo);

  const W = 520;
  const H = 300;
  const padL = 42;
  const padR = 20;
  const padT = 20;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const toPxX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const toPxY = (y: number) => padT + plotH - ((y - yLo) / ySpan) * plotH;

  const xTicks = computeNiceTicks(xMin, xMax, 7);
  const yTicks = computeNiceTicks(yLo, yHi, 7);
  const axisXZero = toPxX(0);
  const axisYZero = toPxY(0);
  const showAxisX = xMin <= 0 && xMax >= 0;
  const showAxisY = yLo <= 0 && yHi >= 0;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block h-auto max-h-72 w-full max-w-[520px]">
        <defs>
          <clipPath id="fn-plot-clip">
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        {/* Coordinate Grid */}
        {xTicks.map((xt, i) => {
          const px = toPxX(xt);
          return (
            <g key={`fx-${i}`}>
              <line x1={px} y1={padT} x2={px} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.12} />
              {Math.abs(xt) > 1e-6 && (
                <text
                  x={px}
                  y={showAxisY ? Math.min(padT + plotH - 4, Math.max(padT + 12, axisYZero + 13)) : padT + plotH + 14}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="currentColor"
                  opacity={0.7}
                >
                  {formatTickNum(xt)}
                </text>
              )}
            </g>
          );
        })}
        {yTicks.map((yt, i) => {
          const py = toPxY(yt);
          return (
            <g key={`fy-${i}`}>
              <line x1={padL} y1={py} x2={padL + plotW} y2={py} stroke="currentColor" strokeOpacity={0.12} />
              {Math.abs(yt) > 1e-6 && (
                <text
                  x={showAxisX ? Math.max(padL + 16, Math.min(padL + plotW - 6, axisXZero - 6)) : padL - 6}
                  y={py + 3}
                  textAnchor="end"
                  fontSize={9.5}
                  fill="currentColor"
                  opacity={0.7}
                >
                  {formatTickNum(yt)}
                </text>
              )}
            </g>
          );
        })}

        {/* Oxy Axes */}
        {showAxisY && (
          <g>
            <line x1={padL} y1={axisYZero} x2={padL + plotW} y2={axisYZero} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.4} />
            <text x={padL + plotW - 4} y={axisYZero - 6} textAnchor="end" fontSize={11} fontStyle="italic" fontWeight="bold" fill="currentColor">
              x
            </text>
          </g>
        )}
        {showAxisX && (
          <g>
            <line x1={axisXZero} y1={padT} x2={axisXZero} y2={padT + plotH} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.4} />
            <text x={axisXZero + 8} y={padT + 10} fontSize={11} fontStyle="italic" fontWeight="bold" fill="currentColor">
              y
            </text>
          </g>
        )}
        {showAxisX && showAxisY && (
          <text x={axisXZero - 6} y={axisYZero + 13} textAnchor="end" fontSize={10} fontStyle="italic" fill="currentColor" opacity={0.8}>
            O
          </text>
        )}

        {/* Function Curves */}
        <g clipPath="url(#fn-plot-clip)">
          {sampledFns.map((fn, fIdx) => {
            const color = CHART_COLORS[fIdx % CHART_COLORS.length];
            const segments: string[] = [];
            let currentSeg: string[] = [];
            let prevY: number | null = null;

            for (const p of fn.pts) {
              if (!Number.isFinite(p.y) || Math.abs(p.y) > ySpan * 20 + Math.abs(yHi)) {
                if (currentSeg.length > 1) segments.push(currentSeg.join(' '));
                currentSeg = [];
                prevY = null;
                continue;
              }
              if (prevY !== null && Math.abs(p.y - prevY) > ySpan * 0.85) {
                if (currentSeg.length > 1) segments.push(currentSeg.join(' '));
                currentSeg = [];
              }
              const px = toPxX(p.x).toFixed(2);
              const py = toPxY(p.y).toFixed(2);
              currentSeg.push(`${currentSeg.length === 0 ? 'M' : 'L'} ${px} ${py}`);
              prevY = p.y;
            }
            if (currentSeg.length > 1) segments.push(currentSeg.join(' '));

            return segments.map((d, sIdx) => (
              <path
                key={`fn-${fIdx}-${sIdx}`}
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ));
          })}
        </g>

        <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke="currentColor" strokeOpacity={0.2} />
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-[11px] font-semibold">
        {sampledFns.map((fn, idx) => (
          <span key={idx} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
            />
            {fn.label || `y = ${fn.expr}`}
          </span>
        ))}
      </div>
    </div>
  );
};
