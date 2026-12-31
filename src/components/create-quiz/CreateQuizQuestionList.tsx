import React from 'react';
import type { AiImageEngine } from '../../lib/cfDataApi';
import { getContiguousPassageBounds } from '../../lib/listeningAudio';
import type { Course, DraftQuestion, QuestionType } from '../../types/database';
import { JsonBatchModal } from './JsonBatchModal';
import { QuestionEditorCard } from './QuestionEditorCard';

interface CreateQuizQuestionListProps {
  questions: DraftQuestion[];
  selectedCourse: Course | undefined;
  targetQuestionId: string | null;
  imageEngine?: AiImageEngine;
  onChangeImageEngine?: (engine: AiImageEngine) => void;
  canUsePremiumAi?: boolean;
  previewIdx: Record<string, boolean>;
  setPreviewIdx: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  collapsedIds: Record<string, boolean>;
  setCollapsedIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  showBulkJsonEditor: boolean;
  setShowBulkJsonEditor: (v: boolean) => void;
  bulkJsonText: string;
  setBulkJsonText: (v: string) => void;
  bulkJsonError: string;
  setBulkJsonError: (v: string) => void;
  copiedBulkJson: boolean;
  buildBulkJsonString: () => string;
  onCopyBulkJson: () => void;
  onApplyBulkJson: () => void;
  questionJsonDrafts: Record<string, string>;
  setQuestionJsonDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  questionJsonErrors: Record<string, string>;
  setQuestionJsonErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  copiedQuestionJsonId: string | null;
  lintHighlightsByTempId: Map<
    string,
    { hasIssue: boolean; optionWarnings: Record<number, string> }
  >;
  onSwitchType: (qIdx: number, nextType: QuestionType) => void;
  onUpdateQuestion: (idx: number, patch: Partial<DraftQuestion>) => void;
  onUpdatePassageRange?: (startIdx: number, endIdx: number, nextPassage: string) => void;
  onUpdateOption: (qIdx: number, optIdx: number, val: string) => void;
  onUpdateTrueFalseAnswer: (qIdx: number, subIdx: number, val: boolean) => void;
  onAddTrueFalseSubItem: (qIdx: number) => void;
  onRemoveTrueFalseSubItem: (qIdx: number, subIdx: number) => void;
  onUpdateShortAnswerItem: (qIdx: number, ansIdx: number, val: string) => void;
  onAddShortAnswerVariant: (qIdx: number) => void;
  onRemoveShortAnswerVariant: (qIdx: number, ansIdx: number) => void;
  onMoveQuestion: (qIdx: number, direction: -1 | 1) => void;
  onDuplicateQuestion: (qIdx: number) => void;
  onDeleteQuestion: (qIdx: number) => void;
  onToggleSingleQuestionJson: (q: DraftQuestion) => void;
  onCopySingleQuestionJson: (tempId: string) => void;
  onApplySingleQuestionJson: (qIdx: number, tempId: string) => void;
}

export const CreateQuizQuestionList: React.FC<CreateQuizQuestionListProps> = ({
  questions,
  selectedCourse,
  targetQuestionId,
  imageEngine,
  onChangeImageEngine,
  canUsePremiumAi,
  previewIdx,
  setPreviewIdx,
  collapsedIds,
  setCollapsedIds,
  showBulkJsonEditor,
  setShowBulkJsonEditor,
  bulkJsonText,
  setBulkJsonText,
  bulkJsonError,
  setBulkJsonError,
  copiedBulkJson,
  buildBulkJsonString,
  onCopyBulkJson,
  onApplyBulkJson,
  questionJsonDrafts,
  setQuestionJsonDrafts,
  questionJsonErrors,
  setQuestionJsonErrors,
  copiedQuestionJsonId,
  lintHighlightsByTempId,
  onSwitchType,
  onUpdateQuestion,
  onUpdatePassageRange,
  onUpdateOption,
  onUpdateTrueFalseAnswer,
  onAddTrueFalseSubItem,
  onRemoveTrueFalseSubItem,
  onUpdateShortAnswerItem,
  onAddShortAnswerVariant,
  onRemoveShortAnswerVariant,
  onMoveQuestion,
  onDuplicateQuestion,
  onDeleteQuestion,
  onToggleSingleQuestionJson,
  onCopySingleQuestionJson,
  onApplySingleQuestionJson,
}) => {
  return (
    <>
      {showBulkJsonEditor && (
        <JsonBatchModal
          questionCount={questions.length}
          bulkJsonText={bulkJsonText}
          setBulkJsonText={setBulkJsonText}
          bulkJsonError={bulkJsonError}
          clearBulkJsonError={() => setBulkJsonError('')}
          copiedBulkJson={copiedBulkJson}
          onCopyBulkJson={onCopyBulkJson}
          onReloadFromForm={() => {
            setBulkJsonText(buildBulkJsonString());
            setBulkJsonError('');
          }}
          onCancel={() => {
            setBulkJsonError('');
            setShowBulkJsonEditor(false);
          }}
          onApply={onApplyBulkJson}
        />
      )}

      {questions.map((q, qIdx) => (
        <div
          key={q.tempId}
          id={`question-editor-${q.tempId}`}
          className={
            targetQuestionId === q.tempId
              ? 'rounded-2xl ring-2 ring-rose-400 ring-offset-2 dark:ring-rose-500 dark:ring-offset-slate-950'
              : undefined
          }
        >
          <QuestionEditorCard
            q={q}
            qIdx={qIdx}
            totalQuestionsCount={questions.length}
            contiguousPassageRange={getContiguousPassageBounds(questions, qIdx)}
            prevPassage={qIdx > 0 ? questions[qIdx - 1]?.passage : undefined}
            courseCode={selectedCourse?.code}
            courseName={selectedCourse?.name}
            imageEngine={imageEngine}
            onChangeImageEngine={onChangeImageEngine}
            canUsePremiumAi={canUsePremiumAi}
            isPreview={Boolean(previewIdx[q.tempId])}
            isCollapsed={Boolean(collapsedIds[q.tempId])}
            canMoveUp={qIdx > 0}
            canMoveDown={qIdx < questions.length - 1}
            isEditingSingleJson={questionJsonDrafts[q.tempId] !== undefined}
            singleJsonDraft={questionJsonDrafts[q.tempId] ?? ''}
            singleJsonError={questionJsonErrors[q.tempId]}
            isCopiedSingleJson={copiedQuestionJsonId === q.tempId}
            isLintFlagged={Boolean(lintHighlightsByTempId.get(q.tempId)?.hasIssue)}
            lintOptionWarnings={lintHighlightsByTempId.get(q.tempId)?.optionWarnings}
            onSwitchType={onSwitchType}
            onUpdateQuestion={onUpdateQuestion}
            onUpdatePassageRange={onUpdatePassageRange}
            onUpdateOption={onUpdateOption}
            onUpdateTrueFalseAnswer={onUpdateTrueFalseAnswer}
            onAddTrueFalseSubItem={onAddTrueFalseSubItem}
            onRemoveTrueFalseSubItem={onRemoveTrueFalseSubItem}
            onUpdateShortAnswerItem={onUpdateShortAnswerItem}
            onAddShortAnswerVariant={onAddShortAnswerVariant}
            onRemoveShortAnswerVariant={onRemoveShortAnswerVariant}
            onTogglePreview={(tempId) =>
              setPreviewIdx((prev) => ({ ...prev, [tempId]: !prev[tempId] }))
            }
            onToggleCollapse={(tempId) =>
              setCollapsedIds((prev) => ({ ...prev, [tempId]: !prev[tempId] }))
            }
            onMoveUp={(idx) => onMoveQuestion(idx, -1)}
            onMoveDown={(idx) => onMoveQuestion(idx, 1)}
            onDuplicate={onDuplicateQuestion}
            onDelete={onDeleteQuestion}
            onToggleSingleJson={onToggleSingleQuestionJson}
            onChangeSingleJsonDraft={(tempId, val) => {
              setQuestionJsonDrafts((prev) => ({ ...prev, [tempId]: val }));
              if (questionJsonErrors[tempId]) {
                setQuestionJsonErrors((prev) => {
                  const next = { ...prev };
                  delete next[tempId];
                  return next;
                });
              }
            }}
            onCopySingleJson={onCopySingleQuestionJson}
            onApplySingleJson={onApplySingleQuestionJson}
          />
        </div>
      ))}
    </>
  );
};
