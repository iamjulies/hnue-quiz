import React, { useMemo } from 'react';
import { BookOpen, Headphones } from 'lucide-react';
import {
  extractFirstAudioBlockFromPassage,
  hasAudioBlockInPassage,
  removeAudioBlockFromPassage,
} from '../../lib/listeningAudio';
import { stripHtmlMetadataComments } from '../../lib/text';
import { MathChemRenderer } from '../MathChemRenderer';
import { ListeningAudioPlayer } from '../quiz/ListeningAudioPlayer';
import { detectPetPart1CardVariant, PetPart1CardFrame } from '../quiz/PetPassageShell';

interface ArenaQuestionPassageProps {
  passage?: string | null;
  isEnglishQuiz?: boolean;
  trackKeyPrefix?: string;
  maxScrollClass?: string;
}

export const ArenaQuestionPassage: React.FC<ArenaQuestionPassageProps> = ({
  passage,
  isEnglishQuiz = false,
  trackKeyPrefix = 'arena',
  maxScrollClass = 'max-h-52 overflow-y-auto',
}) => {
  const cleanPassage = useMemo(
    () => stripHtmlMetadataComments(passage || '').trim(),
    [passage],
  );

  const audioData = useMemo(
    () => (hasAudioBlockInPassage(cleanPassage) ? extractFirstAudioBlockFromPassage(cleanPassage) : null),
    [cleanPassage],
  );

  const readingText = useMemo(
    () => (audioData ? removeAudioBlockFromPassage(cleanPassage).trim() : cleanPassage),
    [audioData, cleanPassage],
  );

  const petPart1Variant = useMemo(
    () =>
      readingText
        ? detectPetPart1CardVariant(readingText, {
            isEnglish: isEnglishQuiz,
            isSingleQuestion: true,
          })
        : null,
    [readingText, isEnglishQuiz],
  );

  if (!cleanPassage) return null;

  return (
    <div className="mb-4 space-y-3">
      {audioData && (
        <div className="rounded-2xl border border-teal-200/80 bg-white/95 p-3 dark:border-teal-900/60 dark:bg-slate-950/80">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-teal-700 uppercase dark:text-teal-300">
            <Headphones className="h-3.5 w-3.5" />
            <span>Bài nghe Listening</span>
          </div>
          <ListeningAudioPlayer
            key={`${trackKeyPrefix}-${audioData.url || cleanPassage.slice(0, 48)}`}
            data={audioData}
          />
        </div>
      )}

      {readingText &&
        (petPart1Variant ? (
          <PetPart1CardFrame variant={petPart1Variant}>
            <MathChemRenderer content={readingText} />
          </PetPart1CardFrame>
        ) : (
          <div
            className={`${maxScrollClass} rounded-2xl border border-indigo-200/70 bg-indigo-50/50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200`}
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Đoạn văn / Ngữ liệu</span>
            </div>
            <MathChemRenderer content={readingText} />
          </div>
        ))}
    </div>
  );
};
