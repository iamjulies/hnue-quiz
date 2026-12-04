import React, { useLayoutEffect, useRef } from 'react';
import { MathChemRenderer } from './MathChemRenderer';

export interface TextHighlight {
  id: string;
  start: number;
  end: number;
  text: string;
}

interface HighlightableContentProps {
  targetKey: string;
  content: string;
  highlights: TextHighlight[];
  onAddHighlight: (highlight: TextHighlight) => void;
  onRequestRemove: (highlightId: string, clientX: number, clientY: number) => void;
  clearSelectionAfterHighlight?: boolean;
  className?: string;
}

const MARK_CLASSES =
  'cursor-pointer rounded-xs bg-amber-200/80 px-0.5 text-slate-900 transition-colors hover:bg-amber-300/90 dark:bg-amber-500/30 dark:text-amber-100 dark:hover:bg-amber-500/45';

function getVisibleTextNodes(root: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.katex-mathml, script, style')) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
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
  textNodes: Text[],
  container: Node,
  offset: number,
): number | null {
  if (!root.contains(container)) return null;

  const probe = document.createRange();
  probe.setStart(container, offset);
  probe.collapse(true);

  let total = 0;
  for (const tNode of textNodes) {
    const len = tNode.nodeValue?.length ?? 0;
    // If start of tNode is after probe, probe was before tNode
    if (probe.comparePoint(tNode, 0) > 0) {
      return total;
    }
    // If end of tNode is before probe, entire tNode precedes probe
    if (probe.comparePoint(tNode, len) < 0) {
      total += len;
      continue;
    }
    // Probe lies within [0, len] of tNode
    if (tNode === container) {
      return total + offset;
    }
    return probe.comparePoint(tNode, len) === 0 ? total + len : total;
  }
  return total;
}

function applyHighlightsToDom(root: HTMLElement, highlights: TextHighlight[]): void {
  unwrapMarks(root);
  if (highlights.length === 0) return;

  const sorted = [...highlights]
    .filter((h) => h.end > h.start)
    .sort((a, b) => a.start - b.start);

  const textNodes = getVisibleTextNodes(root);
  if (textNodes.length === 0) return;

  const entries: Array<{ node: Text; start: number; end: number }> = [];
  let cursor = 0;
  for (const node of textNodes) {
    const len = node.nodeValue?.length ?? 0;
    entries.push({ node, start: cursor, end: cursor + len });
    cursor += len;
  }

  for (let i = sorted.length - 1; i >= 0; i--) {
    const hl = sorted[i];
    for (let j = entries.length - 1; j >= 0; j--) {
      const entry = entries[j];
      if (entry.end <= hl.start || entry.start >= hl.end) continue;

      const localStart = Math.max(0, hl.start - entry.start);
      const localEnd = Math.min(entry.end - entry.start, hl.end - entry.start);
      if (localEnd <= localStart) continue;

      let targetNode = entry.node;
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
      mark.className = MARK_CLASSES;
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
  };
  return [...untouched, merged].sort((a, b) => a.start - b.start);
}

export const HighlightableContent: React.FC<HighlightableContentProps> = ({
  targetKey,
  content,
  highlights,
  onAddHighlight,
  onRequestRemove,
  clearSelectionAfterHighlight = true,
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
    if (!root.contains(range.commonAncestorContainer)) {
      return;
    }

    const selectedText = selection.toString().trim();
    if (!selectedText) return;

    const textNodes = getVisibleTextNodes(root);
    const startOffset = getBoundaryOffset(root, textNodes, range.startContainer, range.startOffset);
    const endOffset = getBoundaryOffset(root, textNodes, range.endContainer, range.endOffset);

    if (startOffset === null || endOffset === null) return;
    const start = Math.min(startOffset, endOffset);
    const end = Math.max(startOffset, endOffset);
    if (end <= start) return;

    const id = `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    onAddHighlight({ id, start, end, text: selectedText });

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
    if (Date.now() - lastTouchTimeRef.current > 600) return;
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
      <MathChemRenderer content={content} />
    </div>
  );
};
