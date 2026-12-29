import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  buildOmrQrPayload,
  computeOmrLayout,
  getOmrSheetStrings,
  isOmrEnglishQuiz,
  OMR_MAX_QUESTIONS,
  type OmrDropdownShapeSpec,
} from '../lib/omrSpec';
import {
  getBrandConfig,
  isCourseBridgedToEnglish,
  isCourseEnglish,
  isCourseThpt,
  resolveEffectiveStudyTrack,
} from '../lib/studyTrack';
import type { Quiz } from '../types/database';

export async function generateOmrQrDataUrl(params: {
  quizId: string;
  shareCode?: string | null;
  totalQuestions: number;
  mcqCount?: number;
  multiCount?: number;
  tfCount?: number;
  shortCount?: number;
  dropdownCount?: number;
  multiOptionCounts?: number[];
  tfStatementCounts?: number[];
  multiSelectQuestionNumbers?: number[];
  dropdownSpecs?: OmrDropdownShapeSpec[];
}): Promise<string> {
  const payload = buildOmrQrPayload(params);
  return QRCode.toDataURL(payload, {
    width: 480,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}

interface OmrAnswerSheetProps {
  quiz: Quiz;
  totalQuestions: number;
  mcqCount?: number;
  multiCount?: number;
  tfCount?: number;
  shortCount?: number;
  dropdownCount?: number;
  multiOptionCounts?: number[];
  tfStatementCounts?: number[];
  multiSelectQuestionNumbers?: number[];
  dropdownSpecs?: OmrDropdownShapeSpec[];
  qrDataUrl?: string;
  schoolLabel?: string;
  isThpt?: boolean;
  isEnglishTrack?: boolean;
  breakBeforePage?: boolean;
  /** Optional interactive preview mode instead of print-only sheet */
  previewMode?: boolean;
}

export const OmrAnswerSheet: React.FC<OmrAnswerSheetProps> = ({
  quiz,
  totalQuestions,
  mcqCount,
  multiCount,
  tfCount,
  shortCount,
  dropdownCount,
  multiOptionCounts,
  tfStatementCounts,
  multiSelectQuestionNumbers,
  dropdownSpecs,
  qrDataUrl: externalQrDataUrl,
  schoolLabel,
  isThpt: isThptProp,
  isEnglishTrack: isEnglishTrackProp,
  breakBeforePage = false,
  previewMode = false,
}) => {
  const [internalQrUrl, setInternalQrUrl] = useState('');
  const multiCountsKey = (multiOptionCounts || []).join(',');
  const tfCountsKey = (tfStatementCounts || []).join(',');
  const msNumsKey = (multiSelectQuestionNumbers || []).join(',');
  const ddSpecsKey = (dropdownSpecs || []).map((s) => `${s.subCount}x${s.choiceCount}`).join(',');
  const layout = useMemo(
    () =>
      computeOmrLayout(
        mcqCount !== undefined ||
          multiCount !== undefined ||
          tfCount !== undefined ||
          shortCount !== undefined ||
          dropdownCount !== undefined ||
          multiCountsKey.length > 0 ||
          tfCountsKey.length > 0 ||
          msNumsKey.length > 0 ||
          ddSpecsKey.length > 0
          ? {
              totalQuestions,
              mcqCount,
              multiCount,
              tfCount,
              shortCount,
              dropdownCount,
              multiOptionCounts,
              tfStatementCounts,
              multiSelectQuestionNumbers,
              dropdownSpecs,
            }
          : totalQuestions,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [totalQuestions, mcqCount, multiCount, tfCount, shortCount, dropdownCount, multiCountsKey, tfCountsKey, msNumsKey, ddSpecsKey],
  );
  const isEnglish = useMemo(() => isOmrEnglishQuiz(quiz), [quiz]);
  const effectiveIsThpt = useMemo(
    () =>
      isThptProp ??
      (resolveEffectiveStudyTrack() === 'thpt' || isCourseThpt(quiz?.course)),
    [isThptProp, quiz?.course],
  );
  const effectiveIsEnglishTrack = useMemo(
    () =>
      !effectiveIsThpt &&
      (isEnglishTrackProp ??
        (resolveEffectiveStudyTrack() === 'english' ||
          isCourseEnglish(quiz?.course) ||
          isCourseBridgedToEnglish(quiz?.course))),
    [effectiveIsThpt, isEnglishTrackProp, quiz?.course],
  );
  const omrBrand = useMemo(
    () => getBrandConfig(effectiveIsThpt ? 'thpt' : effectiveIsEnglishTrack ? 'english' : 'university'),
    [effectiveIsThpt, effectiveIsEnglishTrack],
  );
  const t = useMemo(
    () =>
      getOmrSheetStrings(isEnglish, {
        isThpt: effectiveIsThpt,
        isEnglishTrack: effectiveIsEnglishTrack,
      }),
    [isEnglish, effectiveIsThpt, effectiveIsEnglishTrack],
  );

  const effectiveTotal = layout.effectiveQuestions;
  const qrUrl = externalQrDataUrl || internalQrUrl;

  useEffect(() => {
    if (externalQrDataUrl || !quiz?.id) return;
    let active = true;
    generateOmrQrDataUrl({
      quizId: quiz.id,
      shareCode: quiz.share_code,
      totalQuestions: effectiveTotal,
      mcqCount: layout.mcqCount,
      multiCount: layout.multiCount,
      tfCount: layout.tfCount,
      shortCount: layout.shortCount,
      dropdownCount: layout.dropdownCount,
      multiOptionCounts: layout.multiOptionCounts,
      tfStatementCounts: layout.tfStatementCounts,
      multiSelectQuestionNumbers: layout.multiSelectQuestionNumbers,
      dropdownSpecs: layout.dropdownSpecs,
    })
      .then((url) => {
        if (active) setInternalQrUrl(url);
      })
      .catch(() => {
        if (active) setInternalQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [
    externalQrDataUrl,
    quiz?.id,
    quiz?.share_code,
    effectiveTotal,
    layout.mcqCount,
    layout.multiCount,
    layout.tfCount,
    layout.shortCount,
    layout.dropdownCount,
    layout.multiOptionCounts,
    layout.tfStatementCounts,
    layout.multiSelectQuestionNumbers,
    layout.dropdownSpecs,
  ]);

  const courseDisplay = quiz.course
    ? `${quiz.course.code} — ${quiz.course.name}`.normalize('NFC')
    : isEnglish
      ? 'General'
      : 'Tổng hợp';

  const resolvedSchool = (
    isEnglish ? t.universityName : schoolLabel || t.universityName
  ).normalize('NFC');

  const timesFontStyle: React.CSSProperties = {
    fontFamily: "'Times New Roman', Times, serif",
  };

  const outerHalf = layout.outerMarkerSize / 2;
  const localHalf = 15; // OMR_LOCAL_MARKER_SIZE / 2

  return (
    <section
      style={timesFontStyle}
      className={`print-omr-sheet bg-white text-black ${
        breakBeforePage ? 'print:break-before-page' : ''
      } ${previewMode ? 'mx-auto w-full max-w-[780px] rounded-xl border border-slate-300 p-4 shadow-sm' : 'w-full'}`}
    >
      {/* HEADER + METADATA + QR CODE */}
      <div
        style={timesFontStyle}
        className="border-b-[1.5px] border-black pb-1.5"
      >
        <div className="flex items-stretch justify-between gap-2.5">
          {/* Left & Center Info */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-slate-300 pb-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <img
                  src={`${import.meta.env.BASE_URL}${omrBrand.logoFile}`}
                  alt={omrBrand.name}
                  className="h-6 w-6 shrink-0 rounded-md border border-slate-300 object-cover"
                />
                <span className="truncate text-[9pt] font-bold uppercase tracking-wide text-black">
                  {resolvedSchool}
                </span>
              </div>
              <span className="shrink-0 text-[8.5pt] text-slate-700">
                {omrBrand.name} OMR
              </span>
            </div>

            <div className="mt-1 flex items-baseline justify-between gap-3">
              <h2 className="shrink-0 text-[12.5pt] font-bold uppercase tracking-wide text-black">
                {t.sheetTitle}
              </h2>
              <div className="min-w-0 truncate text-right text-[10pt] font-bold text-black">
                {quiz.title.normalize('NFC')}
              </div>
            </div>

            {/* Metadata + Candidate Row */}
            <div className="mt-1 flex items-stretch gap-2 text-[9pt]">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span>
                    {t.courseLabel}: <strong>{courseDisplay}</strong>
                  </span>
                  <span>
                    • {t.examCodeLabel}: <strong>{quiz.share_code}</strong>
                  </span>
                  <span>
                    • {t.questionsLabel}:{' '}
                    <strong>
                      {effectiveTotal} {t.questionsUnit}
                    </strong>
                    {(layout.tfCount > 0 || layout.shortCount > 0) && (
                      <span className="text-slate-700">
                        {' '}
                        (
                        {[
                          layout.mcqCount > 0 ? `${layout.mcqCount} MCQ` : null,
                          layout.tfCount > 0 ? `${layout.tfCount} ${t.tfClusterPrefix}` : null,
                          layout.shortCount > 0
                            ? `${layout.shortCount} ${t.shortClusterPrefix}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' + ')}
                        )
                      </span>
                    )}
                    {layout.tfCount === 0 &&
                    layout.shortCount === 0 &&
                    totalQuestions > OMR_MAX_QUESTIONS
                      ? ` (max ${OMR_MAX_QUESTIONS})`
                      : ''}
                  </span>
                  <span>
                    • {t.durationLabel}:{' '}
                    <strong>
                      {quiz.time_limit_minutes} {t.durationUnit}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-12 items-end gap-2.5">
                  <div className="col-span-6 flex items-end gap-1.5">
                    <span className="shrink-0 whitespace-nowrap font-bold">{t.fullNameLabel}:</span>
                    <span className="mb-[2px] flex-1 border-b border-dotted border-slate-600" />
                  </div>
                  <div className="col-span-6 flex items-end gap-1.5">
                    <span className="shrink-0 whitespace-nowrap font-bold">{t.classFacultyLabel}:</span>
                    <span className="mb-[2px] flex-1 border-b border-dotted border-slate-600" />
                  </div>
                </div>

                {/* Compact instructions + visual example */}
                <div className="flex items-center justify-between gap-2 rounded border border-slate-300 bg-slate-50/70 px-2 py-0.5 text-[8pt] leading-tight text-slate-800">
                  <div className="min-w-0 flex-1">
                    <strong>{t.instructionsLabel}:</strong>{' '}
                    {isEnglish && layout.tfSingleColumnMode
                      ? t.instructionsBody.replace('a–d', 'a–j')
                      : t.instructionsBody}
                  </div>
                  <div className="flex shrink-0 flex-col justify-center gap-0.5 border-l border-slate-300 pl-2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 leading-none">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        className="block shrink-0"
                        aria-hidden="true"
                      >
                        <circle cx="8" cy="8" r="6" fill="#000000" stroke="#94a3b8" strokeWidth="1" />
                      </svg>
                      <span className="font-bold">{t.sampleRight}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 leading-none">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        className="block shrink-0"
                        aria-hidden="true"
                      >
                        <circle cx="8" cy="8" r="6" fill="#ffffff" stroke="#94a3b8" strokeWidth="1" />
                        <path d="M5 5 L11 11 M11 5 L5 11" stroke="#000000" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                      <span>{t.sampleWrong}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Score box */}
              <div className="flex w-[66px] shrink-0 flex-col items-center justify-between rounded border border-black px-1.5 py-1 text-center">
                <span className="text-[8pt] font-bold uppercase text-black">{t.scoreLabel}</span>
                <div className="my-0.5 h-6 w-full" />
                <span className="text-[7pt] text-slate-500">/ 10</span>
              </div>
            </div>
          </div>

          {/* QR Code Frame (tightly fitted without trailing blank whitespace) */}
          <div className="flex w-[124px] shrink-0 flex-col items-center justify-center rounded border border-black px-1.5 py-1 text-center">
            {qrUrl ? (
              <img
                src={qrUrl}
                alt={`QR OMR ${quiz.share_code}`}
                className="h-[106px] w-[106px] object-contain"
              />
            ) : (
              <div className="flex h-[106px] w-[106px] items-center justify-center bg-slate-100 text-[8pt] text-slate-500">
                QR
              </div>
            )}
            <span className="mt-0.5 max-w-full truncate text-[6.5pt] font-bold uppercase tracking-wide text-black">
              {t.scanToGrade} • {quiz.share_code}
            </span>
          </div>
        </div>
      </div>

      {/* PRECISION OMR BUBBLE GRID SVG */}
      <div className="mt-1 w-full">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="mx-auto block h-auto w-full max-w-full select-none"
          style={timesFontStyle}
          role="img"
          aria-label={t.sheetTitle}
        >
          {/* Pure white background for contrast & paper reference */}
          <rect x={0} y={0} width={layout.width} height={layout.height} fill="#ffffff" />

          {/* 4 Large Outer Corner Fiducial Squares (Global Perspective Frame) */}
          {(
            [
              layout.outerMarkers.tl,
              layout.outerMarkers.tr,
              layout.outerMarkers.br,
              layout.outerMarkers.bl,
            ] as const
          ).map((pt, idx) => (
            <rect
              key={`outer-${idx}`}
              x={pt.x - outerHalf}
              y={pt.y - outerHalf}
              width={layout.outerMarkerSize}
              height={layout.outerMarkerSize}
              fill="#000000"
            />
          ))}

          {/* Question Clusters (Part I MCQ, Part II True/False, Part III Short Answer) */}
          {layout.clusters.map((cluster) => {
            const firstY = cluster.questions[0]?.numberY ?? cluster.markers.tl.y + 60;

            return (
              <g key={`cluster-${cluster.clusterIndex}`}>
                {/* Very subtle guide frame inside local markers (never touches fiducials) */}
                <rect
                  x={cluster.x}
                  y={cluster.markers.tl.y + localHalf + 4}
                  width={cluster.width}
                  height={
                    cluster.markers.bl.y -
                    localHalf -
                    4 -
                    (cluster.markers.tl.y + localHalf + 4)
                  }
                  rx={8}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={1.5}
                />

                {/* 4 Local Cluster Fiducials (Ministry 2025 style anti-warp) */}
                {(
                  [
                    cluster.markers.tl,
                    cluster.markers.tr,
                    cluster.markers.br,
                    cluster.markers.bl,
                  ] as const
                ).map((mPt, mIdx) => (
                  <rect
                    key={`loc-${cluster.clusterIndex}-${mIdx}`}
                    x={mPt.x - localHalf}
                    y={mPt.y - localHalf}
                    width={cluster.markerSize}
                    height={cluster.markerSize}
                    fill="#000000"
                  />
                ))}

                {cluster.kind === 'mcq' ? (
                  <>
                    {/* Faint divider after row 5 (5th item) for fast visual alignment */}
                    {cluster.questions.length > 5 && (
                      <line
                        x1={cluster.x + 14}
                        y1={
                          (firstY +
                            4 * ((cluster.questions[1]?.numberY ?? firstY + 68) - firstY) +
                            (cluster.questions[5]?.numberY ?? firstY + 340)) /
                          2
                        }
                        x2={cluster.x + cluster.width - 14}
                        y2={
                          (firstY +
                            4 * ((cluster.questions[1]?.numberY ?? firstY + 68) - firstY) +
                            (cluster.questions[5]?.numberY ?? firstY + 340)) /
                          2
                        }
                        stroke="#e2e8f0"
                        strokeWidth={1.5}
                        strokeDasharray="6 4"
                      />
                    )}

                    {/* MCQ Question Rows */}
                    {cluster.questions.map((qSpec) => (
                      <g key={`q-${qSpec.questionNumber}`}>
                        <text
                          x={qSpec.numberX}
                          y={qSpec.numberY + (qSpec.isMultiSelect ? 3 : 8)}
                          textAnchor="end"
                          fontSize={24}
                          fontWeight="bold"
                          fill="#1e293b"
                          style={timesFontStyle}
                        >
                          {`${qSpec.questionNumber}.`}
                        </text>
                        {qSpec.isMultiSelect && (
                          <text
                            x={qSpec.numberX}
                            y={qSpec.numberY + 17}
                            textAnchor="end"
                            fontSize={10.5}
                            fontStyle="italic"
                            fill="#92400e"
                            style={timesFontStyle}
                          >
                            {t.multiSelectTag}
                          </text>
                        )}

                        {qSpec.bubbles.map((b) => (
                          <g key={`b-${qSpec.questionNumber}-${b.label}`}>
                            <circle
                              cx={b.cx}
                              cy={b.cy}
                              r={b.r}
                              fill="#ffffff"
                              stroke="#94a3b8"
                              strokeWidth={2.4}
                            />
                            <text
                              x={b.cx}
                              y={b.cy + 7.5}
                              textAnchor="middle"
                              fontSize={21}
                              fontWeight="bold"
                              fill="#94a3b8"
                              style={timesFontStyle}
                            >
                              {b.label}
                            </text>
                          </g>
                        ))}
                      </g>
                    ))}
                  </>
                ) : cluster.kind === 'multi_select' ? (
                  <>
                    {/* Part II Multi-Select Header & Divider */}
                    <text
                      x={cluster.x + cluster.width / 2}
                      y={cluster.markers.tl.y + 34}
                      textAnchor="middle"
                      fontSize={14}
                      fontWeight="bold"
                      fill="#4338ca"
                      style={timesFontStyle}
                    >
                      {`${t.multiClusterPrefix} (${cluster.startQuestion}–${cluster.endQuestion})`}
                    </text>

                    {cluster.multiQuestions.length > 5 && (
                      <line
                        x1={cluster.x + 14}
                        y1={
                          ((cluster.multiQuestions[0]?.numberY ?? cluster.markers.tl.y + 60) +
                            4 *
                              ((cluster.multiQuestions[1]?.numberY ?? cluster.markers.tl.y + 128) -
                                (cluster.multiQuestions[0]?.numberY ?? cluster.markers.tl.y + 60)) +
                            (cluster.multiQuestions[5]?.numberY ?? cluster.markers.tl.y + 400)) /
                          2
                        }
                        x2={cluster.x + cluster.width - 14}
                        y2={
                          ((cluster.multiQuestions[0]?.numberY ?? cluster.markers.tl.y + 60) +
                            4 *
                              ((cluster.multiQuestions[1]?.numberY ?? cluster.markers.tl.y + 128) -
                                (cluster.multiQuestions[0]?.numberY ?? cluster.markers.tl.y + 60)) +
                            (cluster.multiQuestions[5]?.numberY ?? cluster.markers.tl.y + 400)) /
                          2
                        }
                        stroke="#e2e8f0"
                        strokeWidth={1.5}
                        strokeDasharray="6 4"
                      />
                    )}

                    {cluster.multiQuestions.map((mSpec) => {
                      const bubbleR = mSpec.bubbles[0]?.r ?? 20;
                      const bubbleTextFont = Math.max(15, Math.round(bubbleR * 0.95));
                      const bubbleTextOffset = Math.round(bubbleTextFont * 0.35);
                      return (
                        <g key={`ms-${mSpec.questionNumber}`}>
                          <text
                            x={mSpec.numberX}
                            y={mSpec.numberY + 7}
                            textAnchor="end"
                            fontSize={22}
                            fontWeight="bold"
                            fill="#1e293b"
                            style={timesFontStyle}
                          >
                            {`${mSpec.questionNumber}.`}
                          </text>
                          {mSpec.bubbles.map((b) => (
                            <g key={`ms-b-${mSpec.questionNumber}-${b.label}`}>
                              <circle
                                cx={b.cx}
                                cy={b.cy}
                                r={b.r}
                                fill="#ffffff"
                                stroke="#818cf8"
                                strokeWidth={2.4}
                              />
                              <text
                                x={b.cx}
                                y={b.cy + bubbleTextOffset}
                                textAnchor="middle"
                                fontSize={bubbleTextFont}
                                fontWeight="bold"
                                fill="#6366f1"
                                style={timesFontStyle}
                              >
                                {b.label}
                              </text>
                            </g>
                          ))}
                        </g>
                      );
                    })}
                  </>
                ) : cluster.kind === 'true_false' ? (
                  <>
                    {/* Part II True/False Question Blocks (paired a–d or single-column a–j) */}
                    {cluster.tfQuestions.map((tfSpec) => {
                      const bubbleR = tfSpec.subItems[0]?.bubbles[0]?.r ?? 22;
                      const headerFont = Math.max(17, Math.round(bubbleR * 0.95));
                      const subLabelFont = Math.max(17, Math.round(bubbleR * 1.04));
                      const bubbleTextFont = Math.max(15, Math.round(bubbleR * 0.95));
                      const bubbleTextOffset = Math.round(bubbleTextFont * 0.35);

                      return (
                        <g key={`tf-${tfSpec.questionNumber}`}>
                          <text
                            x={tfSpec.headerX}
                            y={tfSpec.headerY + 7}
                            textAnchor="start"
                            fontSize={headerFont}
                            fontWeight="bold"
                            fill="#0f172a"
                            style={timesFontStyle}
                          >
                            {isEnglish ? `Q${tfSpec.questionNumber}` : `Câu ${tfSpec.questionNumber}`}
                          </text>

                          {tfSpec.subItems.map((sub) => (
                            <g key={`tf-${tfSpec.questionNumber}-${sub.label}`}>
                              <text
                                x={sub.labelX}
                                y={sub.rowY + bubbleTextOffset}
                                textAnchor="end"
                                fontSize={subLabelFont}
                                fontWeight="bold"
                                fill="#1e293b"
                                style={timesFontStyle}
                              >
                                {`${sub.label})`}
                              </text>

                              {sub.bubbles.map((b, optIdx) => (
                                <g key={`tf-b-${tfSpec.questionNumber}-${sub.label}-${optIdx}`}>
                                  <circle
                                    cx={b.cx}
                                    cy={b.cy}
                                    r={b.r}
                                    fill="#ffffff"
                                    stroke="#94a3b8"
                                    strokeWidth={2.4}
                                  />
                                  <text
                                    x={b.cx}
                                    y={b.cy + bubbleTextOffset}
                                    textAnchor="middle"
                                    fontSize={bubbleTextFont}
                                    fontWeight="bold"
                                    fill="#94a3b8"
                                    style={timesFontStyle}
                                  >
                                    {t.tfBubbleLabels[optIdx]}
                                  </text>
                                </g>
                              ))}
                            </g>
                          ))}

                          {tfSpec.dividerY !== undefined && (
                            <line
                              x1={cluster.x + 14}
                              y1={tfSpec.dividerY}
                              x2={cluster.x + cluster.width - 14}
                              y2={tfSpec.dividerY}
                              stroke={layout.tfSingleColumnMode ? '#e2e8f0' : '#cbd5e1'}
                              strokeWidth={layout.tfSingleColumnMode ? 1.5 : 1.6}
                              strokeDasharray="6 4"
                            />
                          )}
                        </g>
                      );
                    })}
                  </>
                ) : cluster.kind === 'dropdown_match' ? (
                  <>
                    {/* Part V Dropdown Match Cluster (Vertical Columns a, b, c...) */}
                    {cluster.dropdownQuestions.map((ddSpec) => {
                      const bubbleR = ddSpec.subItems[0]?.bubbles[0]?.r ?? 18;
                      const bubbleTextFont = Math.max(15, Math.round(bubbleR * 0.95));
                      const bubbleTextOffset = Math.round(bubbleTextFont * 0.35);
                      return (
                        <g key={`dd-${ddSpec.questionNumber}`}>
                          <text
                            x={ddSpec.headerX}
                            y={ddSpec.headerY}
                            textAnchor="middle"
                            fontSize={18}
                            fontWeight="bold"
                            fill="#0f172a"
                            style={timesFontStyle}
                          >
                            {`${t.dropdownClusterPrefix} • ${isEnglish ? 'Q' : 'Câu'} ${ddSpec.questionNumber}`}
                          </text>
                          {ddSpec.subItems.map((sub) => (
                            <g key={`dd-${ddSpec.questionNumber}-sub-${sub.subIndex}`}>
                              <text
                                x={sub.labelX}
                                y={sub.rowY}
                                textAnchor="middle"
                                fontSize={18}
                                fontWeight="bold"
                                fill="#0f766e"
                                style={timesFontStyle}
                              >
                                {`${sub.label})`}
                              </text>
                              {sub.bubbles.map((b) => (
                                <g
                                  key={`dd-${ddSpec.questionNumber}-sub-${sub.subIndex}-b-${b.optionIndex}`}
                                >
                                  <circle
                                    cx={b.cx}
                                    cy={b.cy}
                                    r={b.r}
                                    fill="#ffffff"
                                    stroke="#94a3b8"
                                    strokeWidth={2.2}
                                  />
                                  <text
                                    x={b.cx}
                                    y={b.cy + bubbleTextOffset}
                                    textAnchor="middle"
                                    fontSize={bubbleTextFont}
                                    fontWeight="bold"
                                    fill="#94a3b8"
                                    style={timesFontStyle}
                                  >
                                    {b.label}
                                  </text>
                                </g>
                              ))}
                            </g>
                          ))}
                        </g>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {/* Part III Short Answer Question Blocks (paired 2 per cluster, 4 cols x 12 rows MoET 2025) */}
                    {cluster.shortQuestions.length > 1 && (
                      <line
                        x1={cluster.x + cluster.width / 2}
                        y1={cluster.markers.tl.y + localHalf + 12}
                        x2={cluster.x + cluster.width / 2}
                        y2={cluster.markers.bl.y - localHalf - 12}
                        stroke="#cbd5e1"
                        strokeWidth={1.6}
                        strokeDasharray="6 4"
                      />
                    )}
                    {cluster.shortQuestions.map((shortSpec) => {
                      const bubbleR = shortSpec.columns[0]?.bubbles[0]?.r ?? 18;
                      const headerFont = Math.max(16, Math.min(20, Math.round(bubbleR * 0.95)));
                      const bubbleTextFont = Math.max(15, Math.round(bubbleR * 0.96));
                      const bubbleTextOffset = Math.round(bubbleTextFont * 0.34);
                      const slotMinX = shortSpec.columns[0].boxX - 2;
                      const slotMaxX = shortSpec.columns[3].boxX + shortSpec.columns[3].boxWidth + 2;

                      return (
                        <g key={`sa-${shortSpec.questionNumber}`}>
                          <text
                            x={shortSpec.headerX}
                            y={shortSpec.headerY}
                            textAnchor="middle"
                            fontSize={headerFont}
                            fontWeight="bold"
                            fill="#0f172a"
                            style={timesFontStyle}
                          >
                            {isEnglish ? `Q${shortSpec.questionNumber}` : `Câu ${shortSpec.questionNumber}`}
                          </text>

                          {shortSpec.columns.map((colSpec) => (
                            <g key={`sa-${shortSpec.questionNumber}-col-${colSpec.colIndex}`}>
                              <rect
                                x={colSpec.boxX}
                                y={colSpec.boxY}
                                width={colSpec.boxWidth}
                                height={colSpec.boxHeight}
                                rx={4}
                                fill="#ffffff"
                                stroke="#475569"
                                strokeWidth={1.8}
                              />
                              {colSpec.bubbles.map((b) => {
                                const isSpecialRow = b.rowIndex <= 1;
                                const glyphFont = isSpecialRow
                                  ? Math.max(20, Math.round(bubbleR * 1.25))
                                  : bubbleTextFont;
                                const glyphOffsetY =
                                  b.char === ','
                                    ? Math.round(glyphFont * 0.14)
                                    : b.char === '-'
                                      ? Math.round(glyphFont * 0.28)
                                      : bubbleTextOffset;
                                return (
                                  <g
                                    key={`sa-b-${shortSpec.questionNumber}-${colSpec.colIndex}-${b.rowIndex}`}
                                  >
                                    <circle
                                      cx={b.cx}
                                      cy={b.cy}
                                      r={b.r}
                                      fill="#ffffff"
                                      stroke="#94a3b8"
                                      strokeWidth={2.2}
                                    />
                                    <text
                                      x={b.cx}
                                      y={b.cy + glyphOffsetY}
                                      textAnchor="middle"
                                      fontSize={glyphFont}
                                      fontWeight="bold"
                                      fill="#94a3b8"
                                      style={timesFontStyle}
                                    >
                                      {b.char === '-' ? '–' : b.char}
                                    </text>
                                  </g>
                                );
                              })}
                            </g>
                          ))}

                          <line
                            x1={slotMinX}
                            y1={shortSpec.specialRowDividerY}
                            x2={slotMaxX}
                            y2={shortSpec.specialRowDividerY}
                            stroke="#cbd5e1"
                            strokeWidth={1.4}
                            strokeDasharray="4 3"
                          />
                        </g>
                      );
                    })}
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Minimal footer */}
      <div
        style={timesFontStyle}
        className="mt-2.5 pt-0.5 text-center text-[8pt] italic text-slate-600"
      >
        {t.footerNote}
      </div>
    </section>
  );
};
