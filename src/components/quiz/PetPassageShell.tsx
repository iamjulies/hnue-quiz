import React, { useRef } from 'react';
import {
  AlertOctagon,
  Check,
  FileText,
  Mail,
  MessageSquare,
  StickyNote,
  Tag,
} from 'lucide-react';
import { hasAudioBlockInPassage } from '../../lib/listeningAudio';
import { stripHtmlMetadataComments } from '../../lib/text';
import {
  stripMarkdownHeadingDelimiters,
  type GapInlineSegment,
  type MergedShortAnswerBlock,
  type SharedEightSentenceBank,
} from '../../lib/petParts';
import {
  evaluateQuestionResult,
  formatShortAnswerKey,
  isTextShortAnswerQuestion,
  sanitizeShortAnswerInput,
} from '../../lib/scoring';
import type { QuizMode } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';

export type PetPart1CardVariant = 'email' | 'sms' | 'note' | 'label' | 'sign';

/**
 * Detects whether a single-question English short passage represents a realistic Part 1 artifact
 * (Notice/Sign, Product Label, Short Email, SMS/Chat, Sticky Note) and classifies its card frame.
 */
export function detectPetPart1CardVariant(
  passage: string,
  options?: { isSingleQuestion?: boolean; isEnglish?: boolean },
): PetPart1CardVariant | null {
  const trimmed = stripHtmlMetadataComments(passage).trim();
  if (!trimmed || !options?.isEnglish || !options?.isSingleQuestion) return null;
  if (hasAudioBlockInPassage(trimmed)) return null;

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount > 115) return null;
  if (/\(\s*1\s*\)/.test(trimmed) && /\(\s*2\s*\)/.test(trimmed)) return null;

  const stripped = trimmed.replace(/^>\s?/gm, '').trim();

  if (
    /^(?:EMAIL\b|E-MAIL\b|From\s*:|To\s*:|Subject\s*:|Sent\s*:)/im.test(stripped) ||
    (/(?:\n|^)From\s*:/im.test(stripped) && /(?:\n|^)Subject\s*:/im.test(stripped))
  ) {
    return 'email';
  }
  if (
    /^(?:SMS\b|TEXT\s*MESSAGE\b|CHAT\b|MESSAGE\b|WhatsApp\b|Messenger\b)/im.test(stripped) ||
    (/^(?:Hi|Hey|Hello)\s+[A-Z][\w-]*[,!]/m.test(stripped) && wordCount <= 65 && !/Subject\s*:/i.test(stripped)) ||
    /^[A-Z][\w\s]{1,16}:\s+.+\n[A-Z][\w\s]{1,16}:\s+/m.test(stripped)
  ) {
    return 'sms';
  }
  if (
    /^(?:LABEL\b|PRODUCT(?:\s+LABEL)?\b|INGREDIENTS\s*:|DIRECTIONS\s*:|STORAGE\s*:|USAGE\s*:|KEEP\s+(?:IN|OUT)|USE\s+(?:BEFORE|BY)|BEST\s+BEFORE|MACHINE\s+WASH)/im.test(
      stripped,
    )
  ) {
    return 'label';
  }
  if (/^(?:NOTE\b|STICKY\s*NOTE\b|REMINDER\b|MEMO\b|DON['’]T\s+FORGET)/im.test(stripped)) {
    return 'note';
  }
  return 'sign';
}

const VARIANT_META: Record<
  PetPart1CardVariant,
  {
    badge: string;
    Icon: React.FC<{ className?: string }>;
    frameClass: string;
    headerClass: string;
    bodyClass: string;
    printFrameClass: string;
    printHeaderClass: string;
  }
> = {
  email: {
    badge: 'Email',
    Icon: Mail,
    frameClass:
      'overflow-hidden rounded-2xl border border-sky-200/90 bg-white shadow-xs dark:border-sky-800/70 dark:bg-slate-950/75',
    headerClass:
      'flex items-center justify-between border-b border-sky-100 bg-sky-50/90 px-3.5 py-2 text-[11px] font-bold text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200',
    bodyClass: 'p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100',
    printFrameClass: 'overflow-hidden rounded border border-black/70 bg-white',
    printHeaderClass:
      'flex items-center justify-between border-b border-black/40 bg-slate-100 px-2.5 py-1 text-[9pt] font-bold uppercase text-black',
  },
  sms: {
    badge: 'SMS / Message',
    Icon: MessageSquare,
    frameClass:
      'overflow-hidden rounded-2xl border border-emerald-200/90 bg-emerald-50/35 shadow-xs dark:border-emerald-800/70 dark:bg-emerald-950/20',
    headerClass:
      'flex items-center justify-between border-b border-emerald-200/80 bg-emerald-100/75 px-3.5 py-2 text-[11px] font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200',
    bodyClass:
      'm-3 rounded-2xl rounded-tl-xs border border-emerald-200/70 bg-white p-3.5 text-sm leading-relaxed text-slate-800 shadow-2xs dark:border-emerald-800/50 dark:bg-slate-900/90 dark:text-slate-100',
    printFrameClass: 'overflow-hidden rounded-lg border border-black/70 bg-white',
    printHeaderClass:
      'flex items-center justify-between border-b border-black/40 bg-slate-100 px-2.5 py-1 text-[9pt] font-bold uppercase text-black',
  },
  note: {
    badge: 'Note / Reminder',
    Icon: StickyNote,
    frameClass:
      'overflow-hidden rounded-2xl border border-amber-300/85 bg-amber-50/80 shadow-xs dark:border-amber-800/70 dark:bg-amber-950/30',
    headerClass:
      'flex items-center justify-between border-b border-amber-200/90 bg-amber-100/80 px-3.5 py-2 text-[11px] font-bold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200',
    bodyClass: 'p-4 text-sm leading-relaxed text-amber-950 dark:text-amber-100',
    printFrameClass: 'overflow-hidden rounded border border-dashed border-black/70 bg-white',
    printHeaderClass:
      'flex items-center justify-between border-b border-dashed border-black/40 bg-slate-50 px-2.5 py-1 text-[9pt] font-bold uppercase text-black',
  },
  label: {
    badge: 'Product Label',
    Icon: Tag,
    frameClass:
      'overflow-hidden rounded-2xl border-2 border-dashed border-violet-300/90 bg-violet-50/35 shadow-xs dark:border-violet-800/70 dark:bg-violet-950/20',
    headerClass:
      'flex items-center justify-between border-b border-dashed border-violet-200/90 bg-violet-100/70 px-3.5 py-2 text-[11px] font-bold text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/55 dark:text-violet-200',
    bodyClass: 'p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100',
    printFrameClass: 'overflow-hidden rounded border-2 border-dashed border-black/70 bg-white',
    printHeaderClass:
      'flex items-center justify-between border-b border-dashed border-black/40 bg-slate-100 px-2.5 py-1 text-[9pt] font-bold uppercase text-black',
  },
  sign: {
    badge: 'Notice / Sign',
    Icon: AlertOctagon,
    frameClass:
      'overflow-hidden rounded-2xl border-2 border-slate-700/80 bg-white shadow-xs dark:border-slate-500/70 dark:bg-slate-950/80',
    headerClass:
      'flex items-center justify-between bg-slate-800 px-3.5 py-1.5 text-[11px] font-extrabold tracking-wider uppercase text-white dark:bg-slate-800',
    bodyClass: 'p-4 text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100',
    printFrameClass: 'overflow-hidden rounded border-2 border-black bg-white',
    printHeaderClass:
      'flex items-center justify-between border-b border-black bg-slate-200 px-2.5 py-1 text-[9pt] font-extrabold tracking-wider uppercase text-black',
  },
};

export const PetPart1CardFrame: React.FC<{
  variant: PetPart1CardVariant;
  printMode?: boolean;
  children: React.ReactNode;
}> = ({ variant, printMode = false, children }) => {
  const meta = VARIANT_META[variant];
  const Icon = meta.Icon;

  if (printMode) {
    return (
      <div className={meta.printFrameClass}>
        <div className={meta.printHeaderClass}>
          <span className="inline-flex items-center gap-1.5">
            <Icon className="h-3.5 w-3.5" />
            {meta.badge}
          </span>
        </div>
        <div className="px-3 py-2 text-[10.5pt] leading-snug">{children}</div>
      </div>
    );
  }

  return (
    <div className={meta.frameClass}>
      <div className={meta.headerClass}>
        <span className="inline-flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 shrink-0" />
          <span>{meta.badge}</span>
        </span>
        <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-semibold tracking-normal normal-case opacity-80 dark:bg-white/10">
          PET Part 1
        </span>
      </div>
      <div className={meta.bodyClass}>{children}</div>
    </div>
  );
};

export const PetPart4SentenceBank: React.FC<{
  bank: SharedEightSentenceBank;
  printMode?: boolean;
  usedOptionIndices?: Set<number>;
  activeSelectedIndex?: number;
}> = ({ bank, printMode = false, usedOptionIndices, activeSelectedIndex }) => {
  if (printMode) {
    return (
      <div className="mt-3 rounded border border-black/60 bg-slate-50/70 p-2.5">
        <div className="cambridge-label mb-1.5 text-[9.5pt] font-bold uppercase tracking-wide">
          Sentences A–H (Chọn 1 câu phù hợp cho mỗi chỗ trống):
        </div>
        <div className="grid grid-cols-1 gap-x-4 gap-y-1 text-[10pt] leading-snug sm:grid-cols-2">
          {bank.sentences.map((sentence, idx) => (
            <div key={idx} className="cambridge-option flex items-start gap-1.5">
              <strong className="shrink-0">{bank.letters[idx]}.</strong>
              <span className="min-w-0 flex-1">
                <MathChemRenderer content={sentence} inline />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/45 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="cambridge-label text-xs font-extrabold tracking-wide text-indigo-800 uppercase dark:text-indigo-200">
          Sentences A–H (Bảng câu dùng chung)
        </span>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Chọn chữ cái A–H ở câu hỏi bên dưới
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {bank.sentences.map((sentence, idx) => {
          const isCurrent = activeSelectedIndex === idx;
          const isUsedElsewhere = !isCurrent && Boolean(usedOptionIndices?.has(idx));
          return (
            <div
              key={idx}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed transition ${
                isCurrent
                  ? 'border-indigo-400 bg-indigo-100/75 text-indigo-950 dark:border-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-100'
                  : isUsedElsewhere
                    ? 'border-slate-200/80 bg-slate-100/75 text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400'
                    : 'border-slate-200/90 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-950/75 dark:text-slate-200'
              }`}
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${
                  isCurrent
                    ? 'bg-indigo-600 text-white'
                    : isUsedElsewhere
                      ? 'bg-slate-300 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                }`}
              >
                {bank.letters[idx]}
              </span>
              <span className={`min-w-0 flex-1 ${isUsedElsewhere ? 'opacity-80' : ''}`}>
                <MathChemRenderer content={sentence} inline />
              </span>
              {isUsedElsewhere && (
                <span className="shrink-0 rounded bg-slate-200/90 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Đã dùng
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const INLINE_GAP_MD_RE =
  /\*\*\*([^*\n]+?)\*\*\*|\*\*((?:(?!\*\*)[^\n])+?)\*\*|\*([^*\s](?:[^*\n]*?[^*\s])?)\*|`([^`\n]+?)`/g;

function renderInlineGapEmText(text: string, keyPrefix: string): React.ReactNode {
  const cleaned = text.replace(/\*\*/g, '');
  const parts: React.ReactNode[] = [];
  const emRe = /\*([^*\s](?:[^*\n]*?[^*\s])?)\*|`([^`\n]+?)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = emRe.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      parts.push(cleaned.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      parts.push(<em key={`${keyPrefix}-em-${idx++}`}>{match[1]}</em>);
    } else if (match[2] !== undefined) {
      parts.push(
        <code
          key={`${keyPrefix}-code-${idx++}`}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.9em] dark:bg-slate-800 print:bg-slate-100"
        >
          {match[2]}
        </code>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (parts.length === 0) return cleaned;
  if (lastIndex < cleaned.length) {
    parts.push(cleaned.slice(lastIndex));
  }
  return parts;
}

/**
 * Renders inline Markdown (**bold**, *italic*, `code`) inside Gap Fill text segments
 * while preserving exact leading/trailing spaces and line breaks.
 */
export function renderInlineGapMarkdown(text: string, keyPrefix: string): React.ReactNode {
  if (!text) return text;
  const parts: React.ReactNode[] = [];
  INLINE_GAP_MD_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = INLINE_GAP_MD_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index).replace(/\*\*/g, ''));
    }
    if (match[1] !== undefined) {
      parts.push(
        <strong key={`${keyPrefix}-bi-${idx++}`}>
          <em>{match[1]}</em>
        </strong>,
      );
    } else if (match[2] !== undefined) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`}>
          {renderInlineGapEmText(match[2], `${keyPrefix}-b-${idx}`)}
        </strong>,
      );
    } else if (match[3] !== undefined) {
      parts.push(<em key={`${keyPrefix}-i-${idx++}`}>{match[3]}</em>);
    } else if (match[4] !== undefined) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.9em] dark:bg-slate-800 print:bg-slate-100"
        >
          {match[4]}
        </code>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (parts.length === 0) {
    return text.replace(/\*\*/g, '');
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex).replace(/\*\*/g, ''));
  }
  return parts;
}

export const PetMergedGapFillPanel: React.FC<{
  block: MergedShortAnswerBlock;
  currentIndex: number;
  mode: QuizMode;
  isCambridgeExam?: boolean;
  shortAnswers: Record<string, string>;
  checkedShortMap: Record<string, boolean>;
  onFocusQuestionIndex: (qIdx: number) => void;
  onChangeShortAnswer: (questionId: string, val: string) => void;
  onCheckShortAnswerQuestion?: (questionId: string) => void;
}> = ({
  block,
  currentIndex,
  mode,
  isCambridgeExam = false,
  shortAnswers,
  checkedShortMap,
  onFocusQuestionIndex,
  onChangeShortAnswer,
  onCheckShortAnswerQuestion,
}) => {
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  const orderedGaps = React.useMemo(() => {
    const map = new Map<number, number>();
    if (block.kind === 'passage_gaps' && block.paragraphs) {
      for (const para of block.paragraphs) {
        for (const seg of para) {
          if (seg.type === 'gap') {
            map.set(seg.qIdx, seg.displayNumber);
          }
        }
      }
    } else if (block.entries) {
      for (const entry of block.entries) {
        map.set(entry.qIdx, entry.displayNumber);
      }
    }
    return Array.from(map.keys()).sort((a, b) => a - b);
  }, [block]);

  const renderInlineSegment = (seg: GapInlineSegment, key: string) => {
    if (seg.type === 'text') {
      return (
        <span key={key} className="whitespace-pre-wrap">
          {renderInlineGapMarkdown(seg.text, key)}
        </span>
      );
    }

    const q = seg.question;
    const val = shortAnswers[q.id] ?? '';
    const isActive = seg.qIdx === currentIndex;
    const isTextShort = isCambridgeExam || isTextShortAnswerQuestion(q);
    const isChecked = mode === 'study' && Boolean(checkedShortMap[q.id]);
    const evalRes = isChecked
      ? evaluateQuestionResult(q, { shortAnswerText: val })
      : null;

    const handleValChange = (raw: string) => {
      const cleaned = isTextShort
        ? raw.replace(/[\r\n]+/g, ' ').slice(0, 60)
        : sanitizeShortAnswerInput(raw);
      onChangeShortAnswer(q.id, cleaned);
    };

    return (
      <span
        key={key}
        className="mx-1 my-0.5 inline-flex flex-wrap items-center gap-1 align-baseline"
      >
        <button
          type="button"
          onClick={() => {
            onFocusQuestionIndex(seg.qIdx);
            inputRefs.current[seg.qIdx]?.focus();
          }}
          className={`inline-flex h-5 min-w-[24px] items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-extrabold transition ${
            evalRes
              ? evalRes.isFullyCorrect
                ? 'bg-emerald-600 text-white'
                : 'bg-rose-600 text-white'
              : isActive
                ? 'bg-indigo-600 text-white shadow-xs'
                : val.trim()
                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200'
                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
          title={`Chuyển tới Câu ${seg.displayNumber}`}
        >
          {seg.displayNumber}
        </button>
        <input
          ref={(el) => {
            inputRefs.current[seg.qIdx] = el;
          }}
          type="text"
          inputMode={isTextShort ? 'text' : 'decimal'}
          maxLength={isTextShort ? 60 : 4}
          disabled={isChecked}
          value={val}
          onFocus={() => {
            if (currentIndex !== seg.qIdx) {
              onFocusQuestionIndex(seg.qIdx);
            }
          }}
          onChange={(e) => handleValChange(e.target.value)}
          onPaste={(e) => {
            e.preventDefault();
            handleValChange(e.clipboardData.getData('text'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (mode === 'study' && !isChecked && val.trim() && onCheckShortAnswerQuestion) {
                onCheckShortAnswerQuestion(q.id);
                return;
              }
              const pos = orderedGaps.indexOf(seg.qIdx);
              if (pos >= 0 && pos + 1 < orderedGaps.length) {
                const nextIdx = orderedGaps[pos + 1];
                onFocusQuestionIndex(nextIdx);
                inputRefs.current[nextIdx]?.focus();
              }
            }
          }}
          placeholder="..."
          aria-label={`Chỗ trống câu ${seg.displayNumber}`}
          className={`w-28 rounded-lg border px-2 py-0.5 text-sm font-bold outline-none transition sm:w-36 ${
            evalRes
              ? evalRes.isFullyCorrect
                ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100'
                : 'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-600 dark:bg-rose-950/50 dark:text-rose-100'
              : isActive
                ? 'border-indigo-500 bg-white text-slate-900 ring-2 ring-indigo-500/25 dark:border-indigo-400 dark:bg-slate-900 dark:text-white'
                : 'border-slate-300 bg-white text-slate-900 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
          }`}
        />
        {evalRes &&
          (evalRes.isFullyCorrect ? (
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
              ✓ {formatShortAnswerKey(q, true)}
            </span>
          ))}
      </span>
    );
  };

  if (block.kind === 'passage_gaps' && block.paragraphs) {
    return (
      <div className="cambridge-reading space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 text-sm leading-loose text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100">
        {block.paragraphs.map((para, pIdx) => (
          <p key={pIdx} className="leading-loose">
            {para.map((seg, sIdx) => renderInlineSegment(seg, `p-${pIdx}-s-${sIdx}`))}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-teal-200/80 bg-white shadow-2xs dark:border-teal-900/60 dark:bg-slate-950/80">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 bg-teal-50/80 px-4 py-2.5 dark:border-teal-900/50 dark:bg-teal-950/45">
        <span className="inline-flex items-center gap-2 text-xs font-extrabold text-teal-900 dark:text-teal-200">
          <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          {block.formTitle
            ? stripMarkdownHeadingDelimiters(block.formTitle)
            : 'Notes / Information Sheet'}
        </span>
        <span className="text-[11px] font-medium text-teal-700/80 dark:text-teal-300/80">
          Điền trực tiếp vào từng ô trống
        </span>
      </div>
      <div className="cambridge-reading space-y-2.5 p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
        {(block.entries ?? []).map((entry) => {
          const isActive = entry.qIdx === currentIndex;
          return (
            <div
              key={entry.qIdx}
              onClick={() => {
                if (currentIndex !== entry.qIdx) {
                  onFocusQuestionIndex(entry.qIdx);
                }
              }}
              className={`flex items-start gap-2 rounded-xl px-2.5 py-1.5 transition ${
                isActive
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/35'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
              }`}
            >
              <span className="mt-1 text-teal-600 dark:text-teal-400">•</span>
              <div className="min-w-0 flex-1 leading-loose">
                {entry.segments.map((seg, sIdx) =>
                  renderInlineSegment(seg, `e-${entry.qIdx}-s-${sIdx}`),
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
