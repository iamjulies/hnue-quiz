import React, { useLayoutEffect, useRef } from 'react';
import { MathChemRenderer } from './MathChemRenderer';

export type HighlightColor = 'yellow' | 'green' | 'pink' | 'blue';

export interface TextHighlight {
  id: string;
  start: number;
  end: number;
  text: string;
  color?: HighlightColor;
}

export const HIGHLIGHT_COLOR_OPTIONS: Array<{
  id: HighlightColor;
  label: string;
  dotClass: string;
  markClass: string;
}> = [
  {
    id: 'yellow',
    label: 'Vàng',
    dotClass: 'bg-amber-300 border-amber-500 dark:bg-amber-400',
    markClass:
      'cursor-pointer rounded-xs bg-amber-200/85 px-0.5 text-slate-900 transition-colors hover:bg-amber-300/90 dark:bg-amber-500/35 dark:text-amber-100 dark:hover:bg-amber-500/50',
  },
  {
    id: 'green',
    label: 'Xanh lá',
    dotClass: 'bg-emerald-300 border-emerald-500 dark:bg-emerald-400',
    markClass:
      'cursor-pointer rounded-xs bg-emerald-200/85 px-0.5 text-slate-900 transition-colors hover:bg-emerald-300/90 dark:bg-emerald-500/35 dark:text-emerald-100 dark:hover:bg-emerald-500/50',
  },
  {
    id: 'pink',
    label: 'Hồng',
    dotClass: 'bg-pink-300 border-pink-500 dark:bg-pink-400',
    markClass:
      'cursor-pointer rounded-xs bg-pink-200/85 px-0.5 text-slate-900 transition-colors hover:bg-pink-300/90 dark:bg-pink-500/35 dark:text-pink-100 dark:hover:bg-pink-500/50',
  },
  {
    id: 'blue',
    label: 'Xanh dương',
    dotClass: 'bg-sky-300 border-sky-500 dark:bg-sky-400',
    markClass:
      'cursor-pointer rounded-xs bg-sky-200/85 px-0.5 text-slate-900 transition-colors hover:bg-sky-300/90 dark:bg-sky-500/35 dark:text-sky-100 dark:hover:bg-sky-500/50',
  },
];

const MARK_CLASS_BY_COLOR: Record<HighlightColor, string> = Object.fromEntries(
  HIGHLIGHT_COLOR_OPTIONS.map((opt) => [opt.id, opt.markClass]),
) as Record<HighlightColor, string>;

interface HighlightableContentProps {
  targetKey: string;
  content: string;
  highlights: TextHighlight[];
  activeColor?: HighlightColor;
  onAddHighlight: (highlight: TextHighlight) => void;
  onRequestRemove: (highlightId: string, clientX: number, clientY: number) => void;
  clearSelectionAfterHighlight?: boolean;
  cambridgeGaps?: boolean;
  className?: string;
}

type HighlightSegment =
  | { kind: 'text'; node: Text; start: number; end: number }
  | { kind: 'katex'; el: HTMLElement; start: number; end: number };

function getHighlightSegments(root: HTMLElement): {
  segments: HighlightSegment[];
  totalLength: number;
} {
  const segments: HighlightSegment[] = [];
  let cursor = 0;

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      const len = textNode.nodeValue?.length ?? 0;
      if (len > 0) {
        segments.push({ kind: 'text', node: textNode, start: cursor, end: cursor + len });
        cursor += len;
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;

    if (el.matches('script, style, .katex-mathml, svg, foreignObject, .smiles-diagram-box, .mermaid-diagram-box, .listening-audio-player-box')) return;

    // Treat each .katex formula as an atomic block so we never split inside .katex-html
    if (el.classList.contains('katex')) {
      segments.push({ kind: 'katex', el, start: cursor, end: cursor + 1 });
      cursor += 1;
      return;
    }

    const children = Array.from(el.childNodes);
    for (const child of children) {
      walk(child);
    }
  };

  walk(root);
  return { segments, totalLength: cursor };
}

function unwrapMarks(root: HTMLElement): void {
  const marks = root.querySelectorAll('mark[data-hl-id]');
  if (marks.length === 0) return;
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  });
  root.normalize();
}

function getBoundaryOffset(
  root: HTMLElement,
  segments: HighlightSegment[],
  totalLength: number,
  container: Node,
  offset: number,
  boundary: 'start' | 'end',
): number {
  if (!root.contains(container)) {
    const rootRange = document.createRange();
    rootRange.selectNodeContents(root);
    const probe = document.createRange();
    probe.setStart(container, offset);
    probe.collapse(true);
    if (probe.compareBoundaryPoints(Range.START_TO_START, rootRange) <= 0) {
      return 0;
    }
    return totalLength;
  }

  // If boundary lies inside a .katex formula, snap cleanly to the whole formula's start or end
  const containerEl = container.nodeType === Node.ELEMENT_NODE ? (container as Element) : container.parentElement;
  const katexEl = containerEl?.closest('.katex') as HTMLElement | null;
  if (katexEl && root.contains(katexEl)) {
    const seg = segments.find((s) => s.kind === 'katex' && s.el === katexEl);
    if (seg) {
      return boundary === 'start' ? seg.start : seg.end;
    }
  }

  const probe = document.createRange();
  probe.setStart(container, offset);
  probe.collapse(true);

  for (const seg of segments) {
    if (seg.kind === 'katex') {
      const kRange = document.createRange();
      kRange.selectNode(seg.el);
      if (probe.compareBoundaryPoints(Range.START_TO_START, kRange) <= 0) {
        return seg.start;
      }
      if (probe.compareBoundaryPoints(Range.START_TO_END, kRange) < 0) {
        return boundary === 'start' ? seg.start : seg.end;
      }
      continue;
    }

    const tNode = seg.node;
    const len = tNode.nodeValue?.length ?? 0;
    if (probe.comparePoint(tNode, 0) > 0) {
      return seg.start;
    }
    if (probe.comparePoint(tNode, len) < 0) {
      continue;
    }
    if (tNode === container) {
      return seg.start + offset;
    }
    return probe.comparePoint(tNode, len) === 0 ? seg.end : seg.start;
  }

  return totalLength;
}

function applyHighlightsToDom(root: HTMLElement, highlights: TextHighlight[]): void {
  unwrapMarks(root);
  if (highlights.length === 0) return;

  const sorted = [...highlights]
    .filter((h) => h.end > h.start)
    .sort((a, b) => a.start - b.start);

  const { segments } = getHighlightSegments(root);
  if (segments.length === 0) return;

  for (let i = sorted.length - 1; i >= 0; i--) {
    const hl = sorted[i];
    const markCls = MARK_CLASS_BY_COLOR[hl.color ?? 'yellow'] ?? MARK_CLASS_BY_COLOR.yellow;

    for (let j = segments.length - 1; j >= 0; j--) {
      const seg = segments[j];
      if (seg.end <= hl.start || seg.start >= hl.end) continue;

      if (seg.kind === 'katex') {
        const parent = seg.el.parentNode;
        if (!parent) continue;
        const mark = document.createElement('mark');
        mark.dataset.hlId = hl.id;
        mark.className = `${markCls} inline-block`;
        parent.insertBefore(mark, seg.el);
        mark.appendChild(seg.el);
        continue;
      }

      const localStart = Math.max(0, hl.start - seg.start);
      const localEnd = Math.min(seg.end - seg.start, hl.end - seg.start);
      if (localEnd <= localStart) continue;

      let targetNode = seg.node;
      if (localEnd < (targetNode.nodeValue?.length ?? 0)) {
        targetNode.splitText(localEnd);
      }
      if (localStart > 0) {
        targetNode = targetNode.splitText(localStart);
      }

      const parent = targetNode.parentNode;
      if (!parent) continue;

      const mark = document.createElement('mark');
      mark.dataset.hlId = hl.id;
      mark.className = markCls;
      parent.insertBefore(mark, targetNode);
      mark.appendChild(targetNode);
    }
  }
}

export function mergeHighlightIntervals(
  existing: TextHighlight[],
  incoming: TextHighlight,
): TextHighlight[] {
  const overlapping = existing.filter(
    (h) => !(h.end < incoming.start || h.start > incoming.end),
  );
  if (overlapping.length === 0) {
    return [...existing, incoming];
  }
  const untouched = existing.filter(
    (h) => h.end < incoming.start || h.start > incoming.end,
  );
  const mergedStart = Math.min(incoming.start, ...overlapping.map((h) => h.start));
  const mergedEnd = Math.max(incoming.end, ...overlapping.map((h) => h.end));
  const merged: TextHighlight = {
    id: incoming.id,
    start: mergedStart,
    end: mergedEnd,
    text: incoming.text,
    color: incoming.color ?? 'yellow',
  };
  return [...untouched, merged].sort((a, b) => a.start - b.start);
}

export const HighlightableContent: React.FC<HighlightableContentProps> = ({
  targetKey,
  content,
  highlights,
  activeColor = 'yellow',
  onAddHighlight,
  onRequestRemove,
  clearSelectionAfterHighlight = true,
  cambridgeGaps = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastTouchTimeRef = useRef<number>(0);

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    applyHighlightsToDom(root, highlights);
    return () => {
      unwrapMarks(root);
    };
  }, [targetKey, content, highlights]);

  const handleSelectionEnd = () => {
    const root = containerRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return;
    }

    const range = selection.getRangeAt(0);
    if (!range.intersectsNode(root)) {
      return;
    }

    const isInsideProtectedDiagram = (node: Node | null): boolean => {
      const el =
        node?.nodeType === Node.ELEMENT_NODE
          ? (node as Element)
          : node?.parentElement ?? null;
      return Boolean(
        el?.closest('svg, foreignObject, .smiles-diagram-box, .mermaid-diagram-box, .listening-audio-player-box'),
      );
    };
    if (
      isInsideProtectedDiagram(range.startContainer) ||
      isInsideProtectedDiagram(range.endContainer)
    ) {
      return;
    }

    const selectedText = selection.toString().trim();
    if (!selectedText) return;

    const { segments, totalLength } = getHighlightSegments(root);
    if (segments.length === 0 || totalLength <= 0) return;

    const startOffset = getBoundaryOffset(
      root,
      segments,
      totalLength,
      range.startContainer,
      range.startOffset,
      'start',
    );
    const endOffset = getBoundaryOffset(
      root,
      segments,
      totalLength,
      range.endContainer,
      range.endOffset,
      'end',
    );

    const start = Math.max(0, Math.min(startOffset, endOffset));
    const end = Math.min(totalLength, Math.max(startOffset, endOffset));
    if (end <= start) return;

    const id = `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    onAddHighlight({ id, start, end, text: selectedText, color: activeColor });

    if (clearSelectionAfterHighlight) {
      selection.removeAllRanges();
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) {
      handleSelectionEnd();
      return;
    }
    const target = e.target as HTMLElement | null;
    const markEl = target?.closest('mark[data-hl-id]') as HTMLElement | null;
    if (markEl?.dataset.hlId) {
      const touch = e.changedTouches[0];
      const rect = markEl.getBoundingClientRect();
      onRequestRemove(
        markEl.dataset.hlId,
        touch?.clientX ?? rect.left + rect.width / 2,
        touch?.clientY ?? rect.bottom,
      );
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const markEl = target?.closest('mark[data-hl-id]') as HTMLElement | null;
    if (markEl?.dataset.hlId) {
      e.preventDefault();
      e.stopPropagation();
      onRequestRemove(markEl.dataset.hlId, e.clientX, e.clientY);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchTimeRef.current < 600) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    const target = e.target as HTMLElement | null;
    const markEl = target?.closest('mark[data-hl-id]') as HTMLElement | null;
    if (markEl?.dataset.hlId) {
      onRequestRemove(markEl.dataset.hlId, e.clientX, e.clientY);
    }
  };

  return (
    <div
      key={targetKey}
      ref={containerRef}
      onMouseUp={handleSelectionEnd}
      onTouchEnd={handleTouchEnd}
      onContextMenu={handleContextMenu}
      onClick={handleClick}
      className={className}
    >
      <MathChemRenderer content={content} cambridgeGaps={cambridgeGaps} />
    </div>
  );
};
