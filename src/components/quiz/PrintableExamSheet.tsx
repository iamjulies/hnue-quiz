import React from 'react';
import { hasAudioBlockInPassage, stripAudioBlocksForPrint } from '../../lib/listeningAudio';
import {
  buildEnglishExamPartLayout,
  buildMergedShortAnswerGroup,
  extractSharedEightSentenceBank,
  getMergedBlockCoveredQuestionIndices,
  stripMarkdownHeadingDelimiters,
  type GapInlineSegment,
  type MergedShortAnswerBlock,
  type SharedEightSentenceBank,
} from '../../lib/petParts';
import { buildDropdownPrintBank, getPrintPartHeaderLabel } from '../../lib/print';
import { parseQuizDescription } from '../../lib/quizReferenceNote';
import {
  computeFivePartScalePointsFromQuestions,
  formatPoints,
  formatShortAnswerKey,
  formatTrueFalseKeySummary,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isDropdownMatchQuestion,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTextShortAnswerQuestion,
  isTrueFalseQuestion,
  isWritingQuestion,
} from '../../lib/scoring';
import { parseWritingTask } from '../../lib/writingTasks';
import type { Question, Quiz } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';
import { OmrAnswerSheet } from '../OmrAnswerSheet';
import { OptionVisualContent } from './OptionVisualContent';
import {
  detectPetPart1CardVariant,
  PetPart1CardFrame,
  PetPart4SentenceBank,
  renderInlineGapMarkdown,
} from './PetPassageShell';
import { formatPassageScope, getPassageRangeAtIndex, isShortOrMediumPassage } from './quizUtils';

function shouldCenterPrintOption(opt: string): boolean {
  return /\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix|Bmatrix|Vmatrix)\}|\\(?:d|c)?frac\{/.test(
    opt,
  );
}

const REDUNDANT_QUESTION_PREFIX_RE =
  /^\s*(?:\*{1,2}|_{1,2})?\s*(?:Question|Câu)\s*(?:\(\s*\d+\s*\)|#?\d+)\s*[:.)\-–—]+\s*(?:\*{1,2}|_{1,2})?\s*/i;

function formatPrintQuestionContent(content: string): {
  showNumberLabel: boolean;
  cleanContent: string;
} {
  const stripped = content.replace(REDUNDANT_QUESTION_PREFIX_RE, '').trimStart();
  if (stripped !== content && stripped.length === 0) {
    return { showNumberLabel: false, cleanContent: content };
  }
  return {
    showNumberLabel: true,
    cleanContent: stripped !== content ? stripped : content,
  };
}

export interface PrintableExamSheetProps {
  quiz: Quiz;
  rawQuestionsCount: number;
  printOrderedQuestions: Question[];
  preparingPrint: boolean;
  printOmrOnly: boolean;
  printIncludeOmr: boolean;
  printIncludeAnswers: boolean;
  printSchoolLabel: string;
  printGradeLabel?: string | null;
  printQrDataUrl: string;
  omrQrDataUrl: string;
  activeBrand: {
    name: string;
    logoFile: string;
  };
  effectiveIsThpt: boolean;
  effectiveIsEnglishTrack?: boolean;
  isCambridgeExam: boolean;
  isMatrixExam: boolean;
  isMixedPrintFormat: boolean;
  isLegacyThreePartPrint: boolean;
  hasMultiSelectQuestions: boolean;
  hasTrueFalseQuestions: boolean;
  hasShortAnswerQuestions: boolean;
  hasDropdownQuestions: boolean;
  tfHeaderHint: string;
  printPartPoints: ReturnType<typeof computeFivePartScalePointsFromQuestions>;
  omrMcqCount: number;
  omrMultiCount: number;
  omrTfCount: number;
  omrShortCount: number;
  omrDropdownCount: number;
  omrMultiOptionCounts: number[];
  omrTfStatementCounts: number[];
  omrDropdownSpecs: Array<{ subCount: number; choiceCount: number }>;
}

export const PrintableExamSheet: React.FC<PrintableExamSheetProps> = ({
  quiz,
  rawQuestionsCount,
  printOrderedQuestions,
  preparingPrint,
  printOmrOnly,
  printIncludeOmr,
  printIncludeAnswers,
  printSchoolLabel,
  printGradeLabel,
  printQrDataUrl,
  omrQrDataUrl,
  activeBrand,
  effectiveIsThpt,
  effectiveIsEnglishTrack = false,
  isCambridgeExam,
  isMatrixExam,
  isMixedPrintFormat,
  isLegacyThreePartPrint,
  hasMultiSelectQuestions,
  hasTrueFalseQuestions,
  hasShortAnswerQuestions,
  hasDropdownQuestions,
  tfHeaderHint,
  printPartPoints,
  omrMcqCount,
  omrMultiCount,
  omrTfCount,
  omrShortCount,
  omrDropdownCount,
  omrMultiOptionCounts,
  omrTfStatementCounts,
  omrDropdownSpecs,
}) => {
  const englishLayout = React.useMemo(
    () => (isCambridgeExam ? buildEnglishExamPartLayout(printOrderedQuestions) : null),
    [isCambridgeExam, printOrderedQuestions],
  );

  const { part4BanksByPassageStart, mergedShortBlocksByStart, coveredShortIndices } =
    React.useMemo(() => {
      const bankMap = new Map<number, { bank: SharedEightSentenceBank; endIdx: number }>();
      const shortMap = new Map<number, MergedShortAnswerBlock>();
      const covered = new Set<number>();

      let i = 0;
      while (i < printOrderedQuestions.length) {
        const q = printOrderedQuestions[i];
        const trimmedP = q.passage?.trim() || '';

        if (trimmedP) {
          const range = getPassageRangeAtIndex(printOrderedQuestions, i, trimmedP);
          const startIdx = range.startNum - 1;
          const endIdx = range.endNum - 1;
          const blockQs = printOrderedQuestions.slice(startIdx, endIdx + 1);

          if (blockQs.every((item) => isShortAnswerQuestion(item))) {
            const merged = buildMergedShortAnswerGroup(printOrderedQuestions, startIdx, endIdx);
            if (merged) {
              shortMap.set(startIdx, merged);
              const coveredGaps = getMergedBlockCoveredQuestionIndices(merged);
              for (let k = startIdx + 1; k <= endIdx; k += 1) {
                if (coveredGaps.has(k)) {
                  covered.add(k);
                }
              }
              i = endIdx + 1;
              continue;
            }
          }

          if (blockQs.length >= 2) {
            const bank = extractSharedEightSentenceBank(blockQs);
            if (bank) {
              bankMap.set(startIdx, { bank, endIdx });
              i = endIdx + 1;
              continue;
            }
          }

          i = endIdx + 1;
          continue;
        }
        i += 1;
      }

      return {
        part4BanksByPassageStart: bankMap,
        mergedShortBlocksByStart: shortMap,
        coveredShortIndices: covered,
      };
    }, [printOrderedQuestions]);

  const part4StartByIdx = React.useMemo(() => {
    const m = new Map<number, number>();
    for (const [startIdx, entry] of part4BanksByPassageStart.entries()) {
      for (let k = startIdx; k <= entry.endIdx; k += 1) {
        m.set(k, startIdx);
      }
    }
    return m;
  }, [part4BanksByPassageStart]);

  const renderPrintInlineGapSegment = (seg: GapInlineSegment, key: string) => {
    if (seg.type === 'text') {
      return (
        <span key={key} className="whitespace-pre-wrap">
          {renderInlineGapMarkdown(seg.text, key)}
        </span>
      );
    }
    return (
      <span key={key} className="mx-1 inline-flex items-baseline gap-1 font-semibold">
        <strong className="cambridge-label">({seg.displayNumber})</strong>
        <span
          aria-hidden="true"
          className="inline-block min-w-[96px] border-b border-dotted border-black pb-0.5"
        />
      </span>
    );
  };

  const isEnglishPrint = Boolean(
    effectiveIsEnglishTrack || isCambridgeExam || quiz.language === 'en',
  );

  return (
  <>
    {/* Dedicated Printable Exam Paper (off-screen preloaded while preparingPrint, visible on print) */}
    {!printOmrOnly && (
      <div
        className={`print-exam-sheet ${isCambridgeExam ? 'cambridge-exam' : ''} ${
          isEnglishPrint ? 'english-exam-print' : ''
        } ${
          preparingPrint
            ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
            : 'hidden print:block'
        }`}
      >
        <header className="mb-5 grid grid-cols-2 items-start gap-6 border-b-2 border-black pb-3">
          <div className="flex items-start gap-3 text-left">
            <img
              src={`${import.meta.env.BASE_URL}${activeBrand.logoFile}`}
              alt={activeBrand.name}
              className="h-10 w-10 shrink-0 rounded-lg border border-slate-300 object-cover"
            />
            <div className="min-w-0 flex-1">
              <h1 className="cambridge-title text-[14pt] font-bold uppercase leading-snug text-balance">
                {quiz.title.normalize('NFC')}
              </h1>
              <div className="cambridge-label mt-1 text-[11pt]">
                <span className="font-bold">Mã đề: {quiz.share_code}</span> • Số câu:{' '}
                {rawQuestionsCount} câu
              </div>
            </div>
          </div>

          <div className="text-center">
            <div className="cambridge-title font-bold uppercase leading-snug">
              {printSchoolLabel.normalize('NFC')}
            </div>
            <div className="cambridge-label mt-0.5 text-[11pt] text-balance">
              {effectiveIsThpt ? 'Môn học:' : effectiveIsEnglishTrack ? 'Chứng chỉ:' : 'Học phần:'}{' '}
              <strong>
                {(quiz.course ? `${quiz.course.code} — ${quiz.course.name}` : 'Tổng hợp').normalize(
                  'NFC',
                )}
              </strong>
              {printGradeLabel && (
                <span className="ml-1.5 text-[10pt] font-semibold">• {printGradeLabel}</span>
              )}
            </div>
            <div className="cambridge-label mt-0.5 text-[11pt] italic">
              Thời gian làm bài: {quiz.time_limit_minutes} phút
            </div>
          </div>
        </header>

        {(() => {
          const { referenceNote } = parseQuizDescription(quiz.description);
          if (!referenceNote) return null;
          return (
            <div className="mb-4 border-b border-black/40 pb-2.5 text-[10.5pt] leading-relaxed print:break-inside-avoid">
              <div className="cambridge-reading [&_p]:mb-1 [&_p:last-child]:mb-0">
                <MathChemRenderer content={referenceNote} />
              </div>
            </div>
          );
        })()}

        <div className="space-y-4">
          {printOrderedQuestions.map((q, idx) => {
            if (coveredShortIndices.has(idx)) {
              return null;
            }

            const englishPartMeta = englishLayout?.byIndex[idx] ?? null;
            const showEnglishPartHeader = Boolean(
              isCambridgeExam && englishPartMeta && englishLayout?.isPartStart[idx],
            );

            const isTf = isTrueFalseQuestion(q);
            const isShort = isShortAnswerQuestion(q);
            const isMulti = isMultiSelectQuestion(q);
            const isDropdown = isDropdownMatchQuestion(q);
            const isWriting = isWritingQuestion(q);
            const prevQ = idx > 0 ? printOrderedQuestions[idx - 1] : null;
            const prevIsMcq = prevQ ? isMcqQuestion(prevQ) : false;
            const prevIsMulti = prevQ ? isMultiSelectQuestion(prevQ) : false;
            const prevIsTf = prevQ ? isTrueFalseQuestion(prevQ) : false;
            const prevIsShort = prevQ ? isShortAnswerQuestion(prevQ) : false;
            const prevIsDropdown = prevQ ? isDropdownMatchQuestion(prevQ) : false;
            const showPart1Header =
              !isCambridgeExam &&
              isMixedPrintFormat &&
              !isMulti &&
              !isTf &&
              !isShort &&
              !isDropdown &&
              (idx === 0 || !prevIsMcq);
            const showPart2MultiHeader =
              !isCambridgeExam && hasMultiSelectQuestions && isMulti && (idx === 0 || !prevIsMulti);
            const showPart3TfHeader =
              !isCambridgeExam && hasTrueFalseQuestions && isTf && (idx === 0 || !prevIsTf);
            const showPart4ShortHeader =
              !isCambridgeExam && hasShortAnswerQuestions && isShort && (idx === 0 || !prevIsShort);
            const showPart5DropdownHeader =
              !isCambridgeExam &&
              hasDropdownQuestions &&
              isDropdown &&
              (idx === 0 || !prevIsDropdown);

            const trimmedPassage = isWriting ? '' : q.passage?.trim() || '';
            const hasAudioPassage = hasAudioBlockInPassage(trimmedPassage);
            const printablePassage = stripAudioBlocksForPrint(trimmedPassage);
            const prevPassage =
              idx > 0 ? printOrderedQuestions[idx - 1].passage?.trim() || '' : '';
            const showPassageHeader = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
            const passageRange = showPassageHeader
              ? getPassageRangeAtIndex(printOrderedQuestions, idx, trimmedPassage)
              : null;
            const isSharedPassage = Boolean(
              showPassageHeader && passageRange && passageRange.endNum > passageRange.startNum,
            );
            const isSingleQuestionPassage = Boolean(
              showPassageHeader && passageRange && passageRange.startNum === passageRange.endNum,
            );
            const singlePetPart1Variant =
              isSingleQuestionPassage && !hasAudioPassage && printablePassage
                ? detectPetPart1CardVariant(printablePassage, {
                    isEnglish: isCambridgeExam,
                    isSingleQuestion: true,
                  })
                : null;
            const isLongPassage = showPassageHeader && !isShortOrMediumPassage(trimmedPassage);
            const hasPartHeader =
              showEnglishPartHeader ||
              showPart1Header ||
              showPart2MultiHeader ||
              showPart3TfHeader ||
              showPart4ShortHeader ||
              showPart5DropdownHeader;
            const { showNumberLabel, cleanContent } = formatPrintQuestionContent(q.content);
            const primaryShortPrintAns = isShort ? getNormalizedShortAnswers(q)[0] || '' : '';
            const isTextShort = isCambridgeExam || isTextShortAnswerQuestion(q);

            const partHeaderNode = hasPartHeader ? (
              <>
                {showEnglishPartHeader && englishPartMeta && (
                  <div className="cambridge-title mt-3 border-b-2 border-black pb-1.5 print:break-after-avoid">
                    <div className="english-part-heading flex flex-wrap items-baseline justify-between gap-2 text-[12pt] font-bold uppercase">
                      <span>{englishPartMeta.partHeaderTitle}</span>
                      <span className="text-[10pt] font-semibold normal-case">
                        ({formatPoints(englishPartMeta.points)} điểm)
                      </span>
                    </div>
                    <div className="cambridge-label mt-0.5 text-[9.5pt] font-normal italic normal-case">
                      {englishPartMeta.description}
                      {englishPartMeta.singleTrackPerQuestionNote
                        ? ` (🎧 ${englishPartMeta.singleTrackPerQuestionNote})`
                        : ''}
                    </div>
                  </div>
                )}
                {showPart1Header && (
                  <div className="cambridge-title border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('mcq', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part1Points),
                    })}
                  </div>
                )}
                {showPart2MultiHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('multi_select', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part2Points),
                    })}
                  </div>
                )}
                {showPart3TfHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('true_false', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part3Points),
                      tfHeaderHint,
                    })}
                  </div>
                )}
                {showPart4ShortHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('short_answer', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part4Points),
                    })}
                  </div>
                )}
                {showPart5DropdownHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('dropdown_match', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part5Points),
                    })}
                  </div>
                )}
              </>
            ) : null;

            const mergedShortBlock = mergedShortBlocksByStart.get(idx);
            if (mergedShortBlock) {
              return (
                <div key={`merged-short-${idx}`} className="space-y-3 print:break-inside-avoid">
                  {partHeaderNode}
                  {hasAudioPassage && (
                    <div className="cambridge-label rounded border border-black/50 bg-slate-50 px-3 py-1.5 text-[9.5pt] italic print:break-after-avoid">
                      🎧{' '}
                      <strong>
                        Audio Track (Questions {mergedShortBlock.startIdx + 1}–
                        {mergedShortBlock.endIdx + 1}):
                      </strong>{' '}
                      Thí sinh nghe đoạn ghi âm trên hệ thống và điền vào từng chỗ trống bên dưới.
                    </div>
                  )}
                  <div className="rounded border border-black p-3.5 text-[10.5pt] leading-relaxed">
                    {mergedShortBlock.formTitle && (
                      <div className="cambridge-title mb-2.5 border-b border-black/30 pb-1 text-center text-[11pt] font-bold uppercase">
                        {stripMarkdownHeadingDelimiters(mergedShortBlock.formTitle)}
                      </div>
                    )}
                    {mergedShortBlock.kind === 'passage_gaps' && mergedShortBlock.paragraphs ? (
                      <div className="cambridge-reading space-y-2.5 leading-loose">
                        {mergedShortBlock.paragraphs.map((para, pIdx) => (
                          <p key={pIdx}>
                            {para.map((seg, sIdx) =>
                              renderPrintInlineGapSegment(seg, `print-p-${pIdx}-s-${sIdx}`),
                            )}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <ul className="space-y-2 leading-loose">
                        {(mergedShortBlock.entries ?? []).map((entry) => (
                          <li key={entry.qIdx} className="flex items-baseline gap-2">
                            <span className="font-bold">•</span>
                            <div className="min-w-0 flex-1">
                              {entry.segments.map((seg, sIdx) =>
                                renderPrintInlineGapSegment(seg, `print-e-${entry.qIdx}-s-${sIdx}`),
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            }

            const part4BankEntry = part4BanksByPassageStart.get(idx);
            const belongsToPart4Bank = part4StartByIdx.has(idx);

            const passageNode =
              isSharedPassage && passageRange ? (
                <div
                  className={`mb-2 border border-black p-3 print:break-after-avoid ${
                    !isLongPassage ? 'print:break-inside-avoid' : ''
                  }`}
                >
                  {hasAudioPassage && (
                    <div className="cambridge-label mb-1.5 text-[9.5pt] italic">
                      🎧{' '}
                      <strong>
                        Audio Track (
                        {formatPassageScope(
                          passageRange.startNum,
                          passageRange.endNum,
                          isCambridgeExam,
                        )}
                        ):
                      </strong>{' '}
                      Nghe đoạn phỏng vấn / hội thoại dùng chung trên hệ thống để trả lời các câu
                      hỏi bên dưới.
                    </div>
                  )}
                  {!hasAudioPassage && (
                    <div className="cambridge-label mb-1 font-bold">
                      {isCambridgeExam ? 'Reading Passage' : 'Đoạn văn / Dữ kiện tham khảo'} (
                      {formatPassageScope(
                        passageRange.startNum,
                        passageRange.endNum,
                        isCambridgeExam,
                      )}
                      ):
                    </div>
                  )}
                  {printablePassage && (
                    <div className="cambridge-reading">
                      <MathChemRenderer content={printablePassage} cambridgeGaps={isCambridgeExam} />
                    </div>
                  )}
                  {part4BankEntry && (
                    <PetPart4SentenceBank bank={part4BankEntry.bank} printMode />
                  )}
                </div>
              ) : null;

            const allowListSplit = isTf && q.options.length >= 6;

            const imageNode = q.image_url ? (
              <div className="my-2 print:break-inside-avoid">
                <img
                  src={q.image_url}
                  alt={`Hình minh họa câu ${idx + 1}`}
                  className="max-h-64 max-w-full rounded-lg border border-slate-300 object-contain print:break-inside-avoid"
                />
              </div>
            ) : null;

            const showSinglePassageBox =
              isSingleQuestionPassage && Boolean(printablePassage);

            const stemNode = showSinglePassageBox ? (
              <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                {showNumberLabel && (
                  <div className="mb-1 print:break-inside-avoid print:break-after-avoid">
                    <strong className="cambridge-label">Câu {idx + 1}:</strong>
                  </div>
                )}
                {singlePetPart1Variant ? (
                  <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                    <PetPart1CardFrame variant={singlePetPart1Variant} printMode>
                      <div className="cambridge-reading">
                        <MathChemRenderer
                          content={printablePassage}
                          cambridgeGaps={isCambridgeExam}
                        />
                      </div>
                    </PetPart1CardFrame>
                  </div>
                ) : (
                  <div className="mb-1.5 border border-black/50 px-2.5 py-2 print:break-inside-avoid print:break-after-avoid">
                    <div className="cambridge-reading">
                      <MathChemRenderer
                        content={printablePassage}
                        cambridgeGaps={isCambridgeExam}
                      />
                    </div>
                  </div>
                )}
                {cleanContent.trim() && (
                  <div className="print:break-inside-avoid print:break-after-avoid">
                    <MathChemRenderer
                      content={cleanContent}
                      inline
                      className="cambridge-question-text"
                    />
                  </div>
                )}
              </div>
            ) : belongsToPart4Bank ? (
              <div className="mb-1 flex flex-wrap items-center gap-3 print:break-inside-avoid">
                <strong className="cambridge-label shrink-0">Câu {idx + 1}:</strong>
                <div className="flex flex-wrap items-center gap-3">
                  {q.options.map((_, optIdx) => {
                    const letter = String.fromCharCode(65 + optIdx);
                    return (
                      <span
                        key={optIdx}
                        className="cambridge-option inline-flex items-center gap-1 font-semibold"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-block h-3 w-3 shrink-0 rounded-full border border-black"
                        />
                        <strong>{letter}</strong>
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                {showNumberLabel && (
                  <strong className="cambridge-label mr-1.5">Câu {idx + 1}:</strong>
                )}
                <MathChemRenderer
                  content={cleanContent}
                  inline
                  className="cambridge-question-text"
                />
              </div>
            );

            if (belongsToPart4Bank) {
              return (
                <React.Fragment key={q.id}>
                  {partHeaderNode}
                  {passageNode}
                  {stemNode}
                </React.Fragment>
              );
            }

            const renderTfOptionRow = (opt: string, optIdx: number) => (
              <div key={optIdx} className="flex items-start gap-2 print:break-inside-avoid">
                <span
                  aria-hidden="true"
                  className="mt-[3px] inline-block h-3.5 w-3.5 shrink-0 border border-black"
                />
                <strong className="shrink-0">{getTrueFalseSubLabel(optIdx)})</strong>
                <div className="min-w-0 flex-1">
                  <MathChemRenderer content={opt} inline />
                </div>
              </div>
            );

            if (allowListSplit) {
              const firstOpt = q.options[0];
              const restOpts = q.options.slice(1);
              return (
                <div key={q.id}>
                  {isSharedPassage && isLongPassage && (
                    <div className="mb-3 space-y-3">
                      {partHeaderNode}
                      {passageNode}
                    </div>
                  )}
                  <div className="print:break-inside-avoid">
                    {!(isSharedPassage && isLongPassage) && (partHeaderNode || passageNode) && (
                      <div className="mb-3 space-y-3">
                        {partHeaderNode}
                        {passageNode}
                      </div>
                    )}
                    {stemNode}
                    {imageNode}
                    {firstOpt !== undefined && (
                      <div className="mt-1.5 pl-4 text-[10.5pt]">
                        {renderTfOptionRow(firstOpt, 0)}
                      </div>
                    )}
                  </div>
                  {restOpts.length > 0 && (
                    <div className="mt-1.5 space-y-1.5 pl-4 text-[10.5pt]">
                      {restOpts.map((opt, idxOffset) => renderTfOptionRow(opt, idxOffset + 1))}
                    </div>
                  )}
                </div>
              );
            }

            const dropdownBank = isDropdown
              ? buildDropdownPrintBank(getNormalizedMatchItems(q))
              : null;

            const isPetReadingPart1TwoCol =
              showSinglePassageBox &&
              Boolean(singlePetPart1Variant) &&
              !isWriting &&
              !isShort &&
              !isTf &&
              !isMulti &&
              !isDropdown &&
              !hasVisualInQuestionOptions(q) &&
              q.options.length === 3;

            const questionNode = isPetReadingPart1TwoCol ? (
              <div className="print:break-inside-avoid">
                {showNumberLabel && (
                  <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                    <strong className="cambridge-label">Câu {idx + 1}:</strong>
                  </div>
                )}
                <div className="grid grid-cols-12 items-start gap-4">
                  <div className="col-span-5">
                    <PetPart1CardFrame variant={singlePetPart1Variant!} printMode>
                      <div className="cambridge-reading">
                        <MathChemRenderer
                          content={printablePassage}
                          cambridgeGaps={isCambridgeExam}
                        />
                      </div>
                    </PetPart1CardFrame>
                  </div>
                  <div className="col-span-7 space-y-2">
                    {cleanContent.trim() && (
                      <div>
                        <MathChemRenderer
                          content={cleanContent}
                          inline
                          className="cambridge-question-text"
                        />
                      </div>
                    )}
                    {imageNode}
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const letter = String.fromCharCode(65 + optIdx);
                        return (
                          <div
                            key={optIdx}
                            className={`cambridge-option flex gap-1.5 ${
                              shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                            }`}
                          >
                            <strong className="shrink-0">{letter}.</strong>
                            <div className="min-w-0 flex-1">
                              <MathChemRenderer content={opt} inline />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="print:break-inside-avoid">
                {stemNode}
                {imageNode}
                {isWriting ? (() => {
                  const writingTask = parseWritingTask(q);
                  return (
                    <div className="mt-2 space-y-3 pl-2 text-[10.5pt]">
                      {writingTask.kind === 'part1_email' && writingTask.email && (
                        <div className="space-y-2 rounded border border-black p-3">
                          <div className="border-b border-black/40 pb-1.5 text-[9.5pt]">
                            <div>
                              <strong>From:</strong> {writingTask.email.from}
                            </div>
                            {writingTask.email.subject && (
                              <div>
                                <strong>Subject:</strong> {writingTask.email.subject}
                              </div>
                            )}
                          </div>
                          <div className="whitespace-pre-line leading-snug">
                            {writingTask.email.body}
                          </div>
                          {writingTask.email.notes.length > 0 && (
                            <div className="border-t border-dashed border-black/50 pt-2">
                              <div className="font-bold uppercase text-[9pt]">Notes:</div>
                              <ul className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 pl-4 text-[9.5pt] list-decimal">
                                {writingTask.email.notes.map((n, nIdx) => (
                                  <li key={nIdx}>{n}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}

                      {writingTask.kind === 'part2_choice' && (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {writingTask.article && (
                            <div className="rounded border border-black p-2.5">
                              <div className="mb-1 border-b border-black/30 pb-1 text-[9.5pt] font-bold uppercase">
                                Option 1: Article — {writingTask.article.title}
                              </div>
                              <div className="whitespace-pre-line text-[9.5pt] leading-snug">
                                {writingTask.article.noticeBody}
                              </div>
                            </div>
                          )}
                          {writingTask.story && (
                            <div className="rounded border border-black p-2.5">
                              <div className="mb-1 border-b border-black/30 pb-1 text-[9.5pt] font-bold uppercase">
                                Option 2: Story
                              </div>
                              <p className="text-[9.5pt] leading-snug">
                                {writingTask.story.instruction}
                              </p>
                              {writingTask.story.openingSentence && (
                                <p className="mt-1.5 border-l-2 border-black pl-2 italic font-semibold text-[9.5pt]">
                                  “{writingTask.story.openingSentence}”
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {writingTask.kind === 'part2_article' && writingTask.article && (
                        <div className="rounded border border-black p-3">
                          <div className="mb-1 border-b border-black/30 pb-1 text-[9.5pt] font-bold uppercase">
                            {writingTask.article.announcementHeader}: {writingTask.article.title}
                          </div>
                          <div className="whitespace-pre-line leading-snug">
                            {writingTask.article.noticeBody}
                          </div>
                        </div>
                      )}

                      {writingTask.kind === 'part2_story' && writingTask.story && (
                        <div className="rounded border border-black p-3">
                          <p className="leading-snug">{writingTask.story.instruction}</p>
                          {writingTask.story.openingSentence && (
                            <p className="mt-1.5 border-l-2 border-black pl-2.5 italic font-semibold">
                              “{writingTask.story.openingSentence}”
                            </p>
                          )}
                        </div>
                      )}

                      <div className="pt-1 print:break-inside-avoid">
                        <div className="mb-1 flex items-center justify-between text-[9pt] font-semibold italic text-black/80">
                          <span>Bài làm viết tay (~100 words):</span>
                          {writingTask.kind === 'part2_choice' && (
                            <span>Chọn: ☐ Article &nbsp; ☐ Story</span>
                          )}
                        </div>
                        <div className="space-y-4 rounded border border-black/60 px-3 pt-4 pb-2.5">
                          {Array.from({ length: 14 }, (_, lineIdx) => (
                            <div
                              key={lineIdx}
                              aria-hidden="true"
                              className="h-3 border-b border-dotted border-black/75"
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })() : isDropdown && dropdownBank ? (
                  <div className="mt-1.5 space-y-2 pl-4 text-[10.5pt]">
                    <div className="space-y-1">
                      {getNormalizedMatchItems(q).map((mItem, mIdx) => (
                        <div key={mIdx} className="flex items-baseline gap-2">
                          <MathChemRenderer content={mItem.label} inline />
                          <span className="inline-block min-w-[110px] border-b border-black/70" />
                        </div>
                      ))}
                    </div>
                    {dropdownBank.bank.length > 0 && (
                      <div className="rounded border border-black/50 px-2.5 py-1.5 text-[9.5pt]">
                        <span className="font-bold">Ngân hàng lựa chọn: </span>
                        {dropdownBank.bank.map((choice, cIdx) => (
                          <span key={cIdx} className="mr-3 inline-block">
                            <strong>({cIdx + 1})</strong>{' '}
                            <MathChemRenderer content={choice} inline />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : isMulti ? (
                  <div className="mt-1 space-y-1.5 pl-4">
                    <div className="text-[9.5pt] italic">(Chọn tất cả các đáp án đúng)</div>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                      {q.options.map((opt, optIdx) => (
                        <div
                          key={optIdx}
                          className={`cambridge-option flex gap-1.5 ${
                            shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                          }`}
                        >
                          <span className="shrink-0">☐</span>
                          <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                          <div className="min-w-0 flex-1">
                            <MathChemRenderer content={opt} inline />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : isShort ? (
                  isTextShort ? (
                    <div className="mt-2 flex flex-wrap items-baseline gap-2 pl-4 text-[10.5pt]">
                      <span className="cambridge-label font-bold">Answer:</span>
                      <span
                        aria-hidden="true"
                        className="inline-block min-w-[160px] border-b border-dotted border-black pb-0.5"
                      />
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-2 pl-4 text-[10.5pt]">
                      <span className="cambridge-label font-bold">Đáp án:</span>
                      <div className="inline-flex items-center gap-1" aria-hidden="true">
                        {Array.from({ length: 4 }, (_, boxIdx) => (
                          <span
                            key={boxIdx}
                            className="inline-block h-6 w-6 border border-black"
                          />
                        ))}
                      </div>
                      {primaryShortPrintAns.length > 4 && (
                        <span
                          aria-hidden="true"
                          className="inline-block min-w-[72px] border-b border-dotted border-black pb-0.5"
                        />
                      )}
                    </div>
                  )
                ) : isTf ? (
                  <div className="mt-1.5 space-y-1.5 pl-4 text-[10.5pt]">
                    {q.options.map((opt, optIdx) => renderTfOptionRow(opt, optIdx))}
                  </div>
                ) : (() => {
                  const optionsHaveVisual = hasVisualInQuestionOptions(q);
                  const useThreeColVisualGrid = optionsHaveVisual && q.options.length === 3;
                  const compactThreeCol =
                    q.options.length === 3 &&
                    q.options.every((opt) => opt.trim().length <= 28);
                  const isEightShortLetters =
                    !optionsHaveVisual &&
                    q.options.length >= 7 &&
                    q.options.every((opt) => opt.trim().length <= 6);
                  const isEightCompactCol =
                    !optionsHaveVisual &&
                    !isEightShortLetters &&
                    q.options.length >= 7 &&
                    q.options.every((opt) => opt.trim().length <= 24);
                  return (
                  <div
                    className={
                      optionsHaveVisual
                        ? `grid ${useThreeColVisualGrid ? 'grid-cols-3' : 'grid-cols-2'} gap-3 pl-2 print:break-inside-avoid`
                        : isEightShortLetters
                          ? 'grid grid-cols-8 gap-x-2 gap-y-1 pl-4'
                          : isEightCompactCol
                            ? 'grid grid-cols-4 gap-x-4 gap-y-1 pl-4'
                            : compactThreeCol
                              ? 'grid grid-cols-3 gap-x-4 gap-y-1 pl-4'
                              : 'grid grid-cols-2 gap-x-6 gap-y-1 pl-4'
                    }
                  >
                    {q.options.map((opt, optIdx) => {
                      const optImgUrl = getOptionImageUrl(q, optIdx);
                      if (optionsHaveVisual) {
                        return (
                          <div
                            key={optIdx}
                            className="cambridge-option flex flex-col gap-1.5 rounded-lg border border-black/30 p-2"
                          >
                            <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                            <div className="flex w-full flex-1 items-center justify-center">
                              <OptionVisualContent
                                content={opt}
                                imageUrl={optImgUrl}
                                alt={`Lựa chọn ${String.fromCharCode(65 + optIdx)}`}
                                eager
                              />
                            </div>
                          </div>
                        );
                      }
                      const letter = String.fromCharCode(65 + optIdx);
                      if (isEightShortLetters && opt.trim().toUpperCase() === letter) {
                        return (
                          <div
                            key={optIdx}
                            className="cambridge-option flex items-center gap-1 font-semibold"
                          >
                            <span
                              aria-hidden="true"
                              className="inline-block h-3 w-3 shrink-0 rounded-full border border-black"
                            />
                            <strong>{letter}</strong>
                          </div>
                        );
                      }
                      return (
                        <div
                          key={optIdx}
                          className={`cambridge-option flex gap-1.5 ${
                            shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                          }`}
                        >
                          <strong className="shrink-0">{letter}.</strong>
                          <div className="min-w-0 flex-1">
                            <MathChemRenderer content={opt} inline />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  );
                })()}
              </div>
            );

            if (hasPartHeader && !(isSharedPassage && isLongPassage)) {
              return (
                <div key={q.id} className="space-y-3 print:break-inside-avoid">
                  {partHeaderNode}
                  {passageNode}
                  {questionNode}
                </div>
              );
            }

            return (
              <React.Fragment key={q.id}>
                {partHeaderNode}
                {passageNode}
                {questionNode}
              </React.Fragment>
            );
          })}
        </div>

        <div className="mt-8 text-center print:break-inside-avoid">
          <div className="cambridge-label font-bold">--- HẾT ---</div>
          <p className="mt-1 italic">
            Đề ôn tập mô phỏng miễn phí trên {activeBrand.name} • Chỉ mang tính tham khảo học tập,{' '}
            {effectiveIsThpt
              ? 'không phải đề thi chính thức của Bộ GD&ĐT / nhà trường.'
              : effectiveIsEnglishTrack
                ? 'không phải đề thi chính thức của hội đồng thi.'
                : 'không phải đề thi chính thức của nhà trường.'}
          </p>
          {isMatrixExam && (
            <p className="mt-0.5 font-bold">Thí sinh không được sử dụng máy tính cầm tay.</p>
          )}
          {printQrDataUrl && (
            <div className="mt-4 inline-flex items-center gap-3 rounded border border-black/30 px-3 py-2 text-left">
              <img
                src={printQrDataUrl}
                alt={`Mã QR đề ${quiz.share_code}`}
                className="h-[68px] w-[68px] shrink-0"
              />
              <p className="max-w-[340px] text-[9.5pt] leading-snug italic">
                Quét mã QR để làm bài trực tuyến &amp; xem giải thích chi tiết trên{' '}
                {activeBrand.name} (Mã đề: <strong className="not-italic">{quiz.share_code}</strong>
                )
              </p>
            </div>
          )}
        </div>

        {printIncludeAnswers && printOrderedQuestions.length > 0 && (
          <section className="print:break-before-page pt-2">
            <h2 className="cambridge-title mb-3 border-b border-black pb-1.5 text-center text-[13pt] font-bold uppercase">
              Đáp án & Hướng dẫn giải chi tiết — {quiz.title} (Mã đề: {quiz.share_code})
            </h2>

            <div className="cambridge-label mb-5 grid grid-cols-4 gap-1.5 border border-black p-2.5 text-[10.5pt]">
              {printOrderedQuestions.map((q, idx) => (
                <div key={`key-${q.id}`}>
                  <strong>Câu {idx + 1}:</strong>{' '}
                  {isWritingQuestion(q)
                    ? 'Tự luận (5đ)'
                    : isTrueFalseQuestion(q)
                      ? formatTrueFalseKeySummary(q, true)
                    : isShortAnswerQuestion(q)
                      ? formatShortAnswerKey(q, false)
                      : isMultiSelectQuestion(q)
                        ? getNormalizedCorrectIndices(q)
                            .map((i) => String.fromCharCode(65 + i))
                            .join(', ')
                        : isDropdownMatchQuestion(q)
                          ? buildDropdownPrintBank(getNormalizedMatchItems(q)).compactSummary
                          : String.fromCharCode(65 + q.correct_index)}
                </div>
              ))}
            </div>

            <div className="space-y-3">
              {printOrderedQuestions.map((q, idx) => {
                const isTf = isTrueFalseQuestion(q);
                const isShort = isShortAnswerQuestion(q);
                const isMulti = isMultiSelectQuestion(q);
                const isDropdown = isDropdownMatchQuestion(q);
                const isWriting = isWritingQuestion(q);
                return (
                  <div key={`exp-${q.id}`} className="print:break-inside-avoid">
                    <div>
                      <strong className="cambridge-label">
                        Câu {idx + 1} —{' '}
                        {isWriting ? 'Bài mẫu tham khảo (PET Writing):' : 'Đáp án đúng:'}{' '}
                        {isWriting
                          ? ''
                          : isTf
                            ? formatTrueFalseKeySummary(q, false)
                            : isShort
                              ? formatShortAnswerKey(q, true)
                              : isMulti
                                ? getNormalizedCorrectIndices(q)
                                    .map((i) => String.fromCharCode(65 + i))
                                    .join(', ')
                                : isDropdown
                                  ? ''
                                  : `${String.fromCharCode(65 + q.correct_index)}.`}
                      </strong>{' '}
                      {isWriting ? null : isDropdown ? (
                        <div className="mt-1 space-y-0.5 pl-4">
                          {getNormalizedMatchItems(q).map((item, itemIdx) => (
                            <div
                              key={itemIdx}
                              className="cambridge-option flex flex-wrap items-baseline gap-1"
                            >
                              <span className="font-semibold">
                                • {String.fromCharCode(97 + itemIdx)})
                              </span>
                              <MathChemRenderer content={item.label} inline />
                              <span>→</span>
                              <span className="font-semibold">
                                <MathChemRenderer content={item.answer} inline />
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        !isWriting &&
                        !isTf &&
                        !isShort &&
                        !isMulti && (
                          <MathChemRenderer
                            content={q.options[q.correct_index] || ''}
                            inline
                            className="cambridge-option"
                          />
                        )
                      )}
                    </div>
                    {q.explanation?.trim() && (
                      <div className="cambridge-explanation mt-1 pl-4">
                        <span className="cambridge-label italic underline">Giải thích:</span>{' '}
                        <MathChemRenderer content={q.explanation} inline />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    )}

    {(printOmrOnly || printIncludeOmr) && rawQuestionsCount > 0 && (
      <div
        className={`${
          preparingPrint
            ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
            : 'hidden print:block'
        }`}
      >
        <OmrAnswerSheet
          quiz={quiz}
          totalQuestions={
            omrMcqCount + omrMultiCount + omrTfCount + omrShortCount + omrDropdownCount
          }
          mcqCount={omrMcqCount}
          multiCount={omrMultiCount}
          tfCount={omrTfCount}
          shortCount={omrShortCount}
          dropdownCount={omrDropdownCount}
          multiOptionCounts={omrMultiOptionCounts}
          tfStatementCounts={omrTfStatementCounts}
          dropdownSpecs={omrDropdownSpecs}
          qrDataUrl={omrQrDataUrl}
          schoolLabel={printSchoolLabel}
          isThpt={effectiveIsThpt}
          isEnglishTrack={effectiveIsEnglishTrack}
          breakBeforePage={!printOmrOnly}
        />
      </div>
    )}
  </>
  );
};
