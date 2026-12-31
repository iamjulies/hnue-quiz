import React from 'react';
import {
  AlertOctagon,
  Mail,
  MessageSquare,
  StickyNote,
  Tag,
} from 'lucide-react';
import { hasAudioBlockInPassage } from '../../lib/listeningAudio';

export type PetPart1CardVariant = 'email' | 'sms' | 'note' | 'label' | 'sign';

/**
 * Detects whether a single-question English short passage represents a realistic Part 1 artifact
 * (Notice/Sign, Product Label, Short Email, SMS/Chat, Sticky Note) and classifies its card frame.
 */
export function detectPetPart1CardVariant(
  passage: string,
  options?: { isSingleQuestion?: boolean; isEnglish?: boolean },
): PetPart1CardVariant | null {
  const trimmed = passage.trim();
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
