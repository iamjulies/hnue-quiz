import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/contrib/mhchem';
import { stripCitationTags } from '../lib/text';
import {
  ChartDiagramBlock,
  MermaidDiagramBlock,
  SanitizedSvgBlock,
  SmilesDiagramBlock,
} from './DiagramBlocks';
import { ListeningAudioPlayer } from './quiz/ListeningAudioPlayer';

export { stripCitationTags };

/**
 * Normalizes LaTeX delimiters and chemistry macros (\ce{...}, \pu{...})
 * so AI-generated and user-authored content renders reliably without crashing.
 */
export function normalizeMathAndChem(input: string, inline = false): string {
  if (!input) return '';

  // Normalize decomposed Unicode (NFD) to precomposed NFC so Vietnamese diacritics never detach
  // Normalize line endings, strip leaked [cite...] tags, and fix escaped newlines
  // Avoid touching LaTeX commands like \nu, \neq, \nabla, \newline or escaped \\n
  const text = stripCitationTags(input.normalize('NFC'))
    .replace(/\r\n/g, '\n')
    .replace(/(^|[^\\])\\n(?![a-zA-Z])/g, '$1\n')
    .replace(/(^|[^\\])\\n(?![a-zA-Z])/g, '$1\n');

  // Split by fenced code blocks and inline code so we never alter code snippets
  const segments = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  const normalized = segments.map((seg, idx) => {
    // Odd indices are code blocks / inline code
    if (idx % 2 === 1) return seg;

    // Auto-fence standalone <svg>...</svg> outside code blocks so every SVG runs through SanitizedSvgBlock
    let out = seg.replace(
      /<svg\b[\s\S]*?<\/svg>/gi,
      (svgMatch) => `\n\`\`\`svg\n${svgMatch.trim()}\n\`\`\`\n`,
    );

    // Convert \[ ... \] to $$ ... $$ (ensure newlines for block display math)
    out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => {
      const trimmed = inner.trim();
      return `\n$$\n${trimmed}\n$$\n`;
    });

    // Convert \( ... \) to $ ... $
    out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => {
      return `$${inner.trim()}$`;
    });

    // Auto-wrap bare \ce{...} or \pu{...} that are outside $...$ or $$...$$
    out = wrapBareChemMacros(out);

    // Prevent leading "- ", "* ", "+ " in inline options/snippets from becoming Markdown <ul><li> bullets
    if (inline) {
      out = transformOutsideMath(out, escapeLeadingListMarkers);
    }

    // Split inline enumerated statements & concluding prompt lines outside math spans
    out = transformOutsideMath(out, splitInlineEnumerations);

    return out;
  });

  return normalized.join('');
}

function escapeLeadingListMarkers(text: string): string {
  return text.replace(/(^|\n)([ \t]*)([-*+])(?=[ \t])/g, '$1$2\\$3');
}

function splitInlineEnumerations(text: string): string {
  // 1. Insert \n before (1)-(19), (a)-(d)/(A)-(D), or a)-d) when preceded by : (even without space) or . ; ? ! with space
  let out = text.replace(
    /(?:(:)[ \t\u00a0]*|([.;?!])[ \t\u00a0]+)(?=(?:\((?:[1-9]|1[0-9]|[a-dA-D])\)(?=[ \t\u00a0.$\\)]|$)|[a-d]\)[ \t\u00a0]))/g,
    (_m, colon?: string, punct?: string) => `${colon || punct}\n`,
  );

  // 2. Insert \n before concluding statement-count / judgment questions when glued after enumerated items
  out = out.replace(
    /([.;?!])[ \t\u00a0]+(?=(?:(?:Số|Các)[ \t\u00a0]+(?:phát biểu|mệnh đề|nhận định|kết luận)[ \t\u00a0]+(?:đúng|sai)|(?:Nhận định|Kết luận|Phát biểu|Mệnh đề)[ \t\u00a0]+(?:đúng|sai|nào dưới đây|sau đây))\b)/gi,
    '$1\n',
  );

  // 3. Insert \n before step/explanation markers glued after sentence punctuation (. ; ? ! :)
  out = out.replace(
    /([.;?!:])[ \t\u00a0]+(?=(?:Bước[ \t\u00a0]+\d+[ \t\u00a0]*:|Ý[ \t\u00a0]+[a-dA-D\d]+[ \t\u00a0]*:|(?:Phương án|Đáp án)[ \t\u00a0]+[A-D]\b|Nhận định[ \t\u00a0]+(?:\(\d+\)|\d+)\b|(?:Kết luận|Loại trừ)[ \t\u00a0]*:|(?:=>|→)[ \t\u00a0]+))/gi,
    '$1\n',
  );

  return out;
}

function transformOutsideMath(text: string, transform: (plain: string) => string): string {
  let result = '';
  let plainStart = 0;
  let i = 0;
  let inSingleDollar = false;
  let inDoubleDollar = false;

  while (i < text.length) {
    if (text[i] === '\\' && text[i + 1] === '$') {
      i += 2;
      continue;
    }

    if (text[i] === '$' && text[i + 1] === '$') {
      if (!inSingleDollar && !inDoubleDollar) {
        result += transform(text.slice(plainStart, i));
        inDoubleDollar = true;
        plainStart = i;
      } else if (inDoubleDollar) {
        inDoubleDollar = false;
        result += text.slice(plainStart, i + 2);
        plainStart = i + 2;
      }
      i += 2;
      continue;
    }

    if (text[i] === '$' && !inDoubleDollar) {
      if (!inSingleDollar) {
        result += transform(text.slice(plainStart, i));
        inSingleDollar = true;
        plainStart = i;
      } else {
        inSingleDollar = false;
        result += text.slice(plainStart, i + 1);
        plainStart = i + 1;
      }
      i += 1;
      continue;
    }

    i++;
  }

  if (plainStart < text.length) {
    const tail = text.slice(plainStart);
    result += inSingleDollar || inDoubleDollar ? tail : transform(tail);
  }

  return result;
}

function readBalancedBraces(str: string, startBraceIdx: number): number {
  let depth = 0;
  for (let i = startBraceIdx; i < str.length; i++) {
    if (str[i] === '\\') {
      i++;
      continue;
    }
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function wrapBareChemMacros(text: string): string {
  let result = '';
  let i = 0;
  let inSingleDollar = false;
  let inDoubleDollar = false;

  while (i < text.length) {
    if (text[i] === '\\' && text[i + 1] === '$') {
      result += '\\$';
      i += 2;
      continue;
    }

    if (text[i] === '$' && text[i + 1] === '$') {
      inDoubleDollar = !inDoubleDollar;
      result += '$$';
      i += 2;
      continue;
    }

    if (text[i] === '$' && !inDoubleDollar) {
      inSingleDollar = !inSingleDollar;
      result += '$';
      i += 1;
      continue;
    }

    if (!inSingleDollar && !inDoubleDollar && (text.startsWith('\\ce{', i) || text.startsWith('\\pu{', i))) {
      const braceStart = i + 3;
      const braceEnd = readBalancedBraces(text, braceStart);
      if (braceEnd !== -1) {
        const macro = text.slice(i, braceEnd + 1);
        result += `$${macro}$`;
        i = braceEnd + 1;
        continue;
      }
    }

    result += text[i];
    i++;
  }

  return result;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class RenderErrorBoundary extends React.Component<
  { fallback: string; children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { fallback: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { fallback: string }) {
    if (prevProps.fallback !== this.props.fallback && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return <span className="whitespace-pre-wrap">{this.props.fallback}</span>;
    }
    return this.props.children;
  }
}

interface MathChemRendererProps {
  content: string;
  className?: string;
  inline?: boolean;
}

export const MathChemRenderer: React.FC<MathChemRendererProps> = React.memo(
  ({ content, className = '', inline = false }) => {
    const prepared = React.useMemo(() => normalizeMathAndChem(content, inline), [content, inline]);
    const proseRef = React.useRef<HTMLDivElement | null>(null);

    React.useLayoutEffect(() => {
      const root = proseRef.current;
      if (!root) return;
      const katexNodes = root.querySelectorAll<HTMLElement>('.katex');
      katexNodes.forEach((el) => {
        if (el.closest('.katex-display') || el.querySelector('.mtable, .newline')) {
          el.classList.remove('katex-short-nowrap');
          return;
        }
        const visibleText = el.querySelector('.katex-html')?.textContent?.trim() ?? '';
        if (visibleText.length > 0 && visibleText.length <= 32) {
          el.classList.add('katex-short-nowrap');
        } else {
          el.classList.remove('katex-short-nowrap');
        }
      });
    }, [prepared]);

    return (
      <RenderErrorBoundary fallback={content}>
        <div ref={proseRef} className={`chem-prose ${inline ? 'inline-block' : ''} ${className}`}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkBreaks, [remarkMath, { singleDollarTextMath: true }]]}
            rehypePlugins={[
              [
                rehypeKatex,
                {
                  throwOnError: false,
                  strict: false,
                  trust: true,
                  errorColor: '#ef4444',
                },
              ],
            ]}
            components={{
              ...(inline ? { p: ({ children }) => <span>{children}</span> } : {}),
              pre: ({ children }) => {
                const child = React.Children.toArray(children)[0];
                if (
                  React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)
                ) {
                  const cls = child.props.className || '';
                  const rawCode = String(child.props.children ?? '').replace(/\n$/, '');
                  if (/\blanguage-smiles\b/i.test(cls)) {
                    return <SmilesDiagramBlock smiles={rawCode} />;
                  }
                  if (/\blanguage-svg\b/i.test(cls)) {
                    return <SanitizedSvgBlock svg={rawCode} compact={inline} />;
                  }
                  if (/\blanguage-mermaid\b/i.test(cls)) {
                    return <MermaidDiagramBlock code={rawCode} />;
                  }
                  if (/\blanguage-chart\b/i.test(cls)) {
                    return <ChartDiagramBlock spec={rawCode} />;
                  }
                  if (/\blanguage-audio\b/i.test(cls)) {
                    return <ListeningAudioPlayer code={rawCode} />;
                  }
                }
                return <pre>{children}</pre>;
              },
            }}
          >
            {prepared}
          </ReactMarkdown>
        </div>
      </RenderErrorBoundary>
    );
  },
);
MathChemRenderer.displayName = 'MathChemRenderer';
