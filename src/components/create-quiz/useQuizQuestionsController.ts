import { useMemo } from 'react';
import type React from 'react';
import {
  autoFixQuizQuestionsSafe,
  formatQuizIssuePromptForAI,
  type QuizTroubleshootIssue,
} from '../../lib/editorTroubleshoot';
import type { Course, DraftQuestion, QuestionType, Visibility } from '../../types/database';
import { balanceMcqAnswerPositions } from './quizBalanceHelpers';
import {
  parseStrictEditableQuestionsJson,
  preserveQuestionTempIdsOnBulkApply,
  serializeDraftQuestionForJson,
} from './quizDraftHelpers';
import {
  buildBlankDraftQuestion,
  cloneDuplicatedQuestion,
  downloadQuizJsonFile,
  mapAddShortAnswerVariant,
  mapAddTrueFalseSubItem,
  mapOptionUpdate,
  mapRemoveShortAnswerVariant,
  mapRemoveTrueFalseSubItem,
  mapShortAnswerItemUpdate,
  mapSwitchQuestionType,
  mapTrueFalseAnswerUpdate,
} from './quizQuestionMutations';
import {
  computeLintHighlightsByTempId,
  computeQuizQuestionSummary,
  runCombinedQuizLint,
} from './quizTroubleshootHelpers';

interface UseQuizQuestionsControllerParams {
  title: string;
  description: string;
  courseId: string;
  visibility: Visibility;
  timeLimit: number;
  selectedCourse: Course | undefined;
  selectedCourseName: string;
  questions: DraftQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<DraftQuestion[]>>;
  lintIssues: QuizTroubleshootIssue[] | null;
  setLintIssues: (issues: QuizTroubleshootIssue[] | null) => void;
  inspectIssuesMode: boolean;
  setInspectIssuesMode: (v: boolean) => void;
  copiedIssuePromptId: string | null;
  setCopiedIssuePromptId: React.Dispatch<React.SetStateAction<string | null>>;
  collapsedIds: Record<string, boolean>;
  setCollapsedIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setPreviewIdx: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  showBulkJsonEditor: boolean;
  setShowBulkJsonEditor: (v: boolean) => void;
  bulkJsonText: string;
  setBulkJsonText: (val: string) => void;
  setBulkJsonError: (val: string) => void;
  setCopiedBulkJson: (v: boolean) => void;
  questionJsonDrafts: Record<string, string>;
  setQuestionJsonDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setQuestionJsonErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setCopiedQuestionJsonId: React.Dispatch<React.SetStateAction<string | null>>;
  pushDiscreteUndoCheckpoint: () => void;
  setAiStatus: (msg: string) => void;
  setError: (msg: string) => void;
}

export function useQuizQuestionsController(params: UseQuizQuestionsControllerParams) {
  const {
    title,
    description,
    courseId,
    visibility,
    timeLimit,
    selectedCourse,
    selectedCourseName,
    questions,
    setQuestions,
    lintIssues,
    setLintIssues,
    inspectIssuesMode,
    setInspectIssuesMode,
    setCopiedIssuePromptId,
    collapsedIds,
    setCollapsedIds,
    setPreviewIdx,
    showBulkJsonEditor,
    setShowBulkJsonEditor,
    bulkJsonText,
    setBulkJsonText,
    setBulkJsonError,
    setCopiedBulkJson,
    questionJsonDrafts,
    setQuestionJsonDrafts,
    setQuestionJsonErrors,
    setCopiedQuestionJsonId,
    pushDiscreteUndoCheckpoint,
    setAiStatus,
    setError,
  } = params;

  const buildBulkJsonString = (list: DraftQuestion[] = questions): string =>
    JSON.stringify({ questions: list.map(serializeDraftQuestionForJson) }, null, 2);

  const handleRunQuizLint = (
    overrideQuestions: DraftQuestion[] = questions,
    overrideTitle: string = title,
    overrideCourseId: string = courseId,
  ) => {
    setLintIssues(
      runCombinedQuizLint({
        title: overrideTitle,
        description,
        courseId: overrideCourseId,
        courseCode: selectedCourse?.code,
        courseName: selectedCourseName,
        questions: overrideQuestions,
        visibility,
      }),
    );
  };

  const handleAutoFixQuizSafe = (targetTempId?: string) => {
    pushDiscreteUndoCheckpoint();
    const { questions: fixedQuestions, fixCount } = autoFixQuizQuestionsSafe(
      questions,
      targetTempId,
    );
    if (fixCount === 0) {
      setAiStatus('Không còn lỗi cơ học nào có thể tự sửa an toàn.');
      return;
    }
    setQuestions(fixedQuestions);
    handleRunQuizLint(fixedQuestions);
    setAiStatus(
      `Đã tự sửa an toàn ${fixCount} lỗi định dạng (bấm Hoàn tác Ctrl+Z nếu muốn quay lại).`,
    );
  };

  const handleRemoveDuplicateQuizQuestion = (issue: QuizTroubleshootIssue) => {
    if (
      !window.confirm(
        `Xóa Câu ${issue.qIndex + 1} bị trùng lặp? Bạn vẫn có thể bấm Hoàn tác (Ctrl+Z) nếu đổi ý.`,
      )
    ) {
      return;
    }
    pushDiscreteUndoCheckpoint();
    const nextQuestions = questions.filter((q) => q.tempId !== issue.tempId);
    setQuestions(nextQuestions);
    handleRunQuizLint(nextQuestions);
    setAiStatus(`Đã xóa Câu ${issue.qIndex + 1} bị trùng (có thể bấm Hoàn tác Ctrl+Z).`);
  };

  const handleJumpAndFocusIssue = (issue: QuizTroubleshootIssue) => {
    setInspectIssuesMode(true);
    if (issue.tempId === 'quiz') {
      const targetSelector =
        issue.targetField === 'title' ? '[data-quiz-field="title"]' : '#quiz-metadata-card';
      const el = document.querySelector<HTMLElement>(targetSelector);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (issue.targetField === 'title') {
        setTimeout(() => el?.focus({ preventScroll: true }), 120);
      }
      return;
    }
    setCollapsedIds((prev) => ({ ...prev, [issue.tempId]: false }));
    requestAnimationFrame(() => {
      setTimeout(() => {
        const card = document.getElementById(`draft-q-${issue.tempId}`);
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (issue.targetField && card) {
          const fieldEl = card.querySelector<HTMLElement>(
            `[data-field="${issue.targetField}"]`,
          );
          fieldEl?.focus({ preventScroll: true });
        }
      }, 70);
    });
  };

  const handleCopyQuizIssueForAI = (issue: QuizTroubleshootIssue) => {
    const qItem = questions.find((q) => q.tempId === issue.tempId);
    if (!qItem) return;
    const text = formatQuizIssuePromptForAI(qItem, issue.qIndex, issue);
    navigator.clipboard.writeText(text);
    setCopiedIssuePromptId(issue.id);
    window.setTimeout(() => {
      setCopiedIssuePromptId((curr) => (curr === issue.id ? null : curr));
    }, 1800);
  };

  const lintHighlightsByTempId = useMemo(
    () => computeLintHighlightsByTempId(inspectIssuesMode, lintIssues),
    [inspectIssuesMode, lintIssues],
  );

  const questionSummary = useMemo(
    () => computeQuizQuestionSummary(questions, selectedCourse?.code, selectedCourseName, title),
    [questions, selectedCourse?.code, selectedCourseName, title],
  );

  const allCollapsed = useMemo(
    () => questions.length > 0 && questions.every((q) => Boolean(collapsedIds[q.tempId])),
    [questions, collapsedIds],
  );

  const handleToggleCollapseAll = () => {
    if (allCollapsed) {
      setCollapsedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    questions.forEach((q) => {
      next[q.tempId] = true;
    });
    setCollapsedIds(next);
  };

  const handleMoveQuestion = (qIdx: number, direction: -1 | 1) => {
    const targetIdx = qIdx + direction;
    if (targetIdx < 0 || targetIdx >= questions.length) return;
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => {
      const next = [...prev];
      [next[qIdx], next[targetIdx]] = [next[targetIdx], next[qIdx]];
      return next;
    });
  };

  const handleBalanceMcqAnswers = () => {
    const { questions: balanced, counts, changedCount, mcqCount } =
      balanceMcqAnswerPositions(questions);
    if (mcqCount === 0) {
      setError('Chưa có câu trắc nghiệm (MCQ) nào để đảo đều đáp án.');
      return;
    }
    pushDiscreteUndoCheckpoint();
    setQuestions(balanced);
    setError('');
    setAiStatus(
      `Đã đảo đều ${mcqCount} câu MCQ (cập nhật ${changedCount} câu) • Phân bổ A:${counts[0]} / B:${counts[1]} / C:${counts[2]} / D:${counts[3]}`,
    );
  };

  const handleSmartPasteImport = (parsed: DraftQuestion[], mode: 'append' | 'replace') => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => (mode === 'replace' ? parsed : [...prev, ...parsed]));
    setError('');
    setAiStatus(`Đã nạp ${parsed.length} câu hỏi từ văn bản thô (không tốn quota AI).`);
  };

  const handleImportFromQuiz = (picked: DraftQuestion[]) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => [...prev, ...picked]);
    setError('');
    setAiStatus(`Đã thêm ${picked.length} câu hỏi từ bộ đề có sẵn.`);
  };

  const handleDuplicateQuestion = (qIdx: number) => {
    const src = questions[qIdx];
    if (!src) return;
    pushDiscreteUndoCheckpoint();
    const newTempId = crypto.randomUUID();
    const cloned = cloneDuplicatedQuestion(src, newTempId);
    setQuestions((prev) => {
      const next = [...prev];
      next.splice(qIdx + 1, 0, cloned);
      return next;
    });
    requestAnimationFrame(() => {
      document.getElementById(`draft-q-${newTempId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  };

  const handleToggleBulkJsonEditor = () => {
    setBulkJsonError('');
    if (!showBulkJsonEditor) {
      setBulkJsonText(buildBulkJsonString());
      setShowBulkJsonEditor(true);
    } else {
      setShowBulkJsonEditor(false);
    }
  };

  const handleCopyBulkJson = () => {
    navigator.clipboard.writeText(bulkJsonText);
    setCopiedBulkJson(true);
    setTimeout(() => setCopiedBulkJson(false), 1800);
  };

  const handleApplyBulkJson = () => {
    setBulkJsonError('');
    setError('');
    try {
      const normalized = parseStrictEditableQuestionsJson(bulkJsonText);
      const preserved = preserveQuestionTempIdsOnBulkApply(questions, normalized);
      pushDiscreteUndoCheckpoint();
      setQuestions(preserved);
      setQuestionJsonDrafts({});
      setQuestionJsonErrors({});
      setShowBulkJsonEditor(false);
      setAiStatus(`Đã áp dụng thành công ${preserved.length} câu hỏi từ JSON!`);
    } catch (err) {
      setBulkJsonError(err instanceof Error ? err.message : 'Dữ liệu JSON không hợp lệ.');
    }
  };

  const handleToggleSingleQuestionJson = (q: DraftQuestion) => {
    const isEditingJson = questionJsonDrafts[q.tempId] !== undefined;
    if (isEditingJson) {
      setQuestionJsonDrafts((prev) => {
        const next = { ...prev };
        delete next[q.tempId];
        return next;
      });
      setQuestionJsonErrors((prev) => {
        const next = { ...prev };
        delete next[q.tempId];
        return next;
      });
      return;
    }

    setPreviewIdx((prev) => ({ ...prev, [q.tempId]: false }));
    setQuestionJsonDrafts((prev) => ({
      ...prev,
      [q.tempId]: JSON.stringify(serializeDraftQuestionForJson(q), null, 2),
    }));
    setQuestionJsonErrors((prev) => {
      const next = { ...prev };
      delete next[q.tempId];
      return next;
    });
  };

  const handleCopySingleQuestionJson = (tempId: string) => {
    const raw = questionJsonDrafts[tempId] ?? '';
    navigator.clipboard.writeText(raw);
    setCopiedQuestionJsonId(tempId);
    setTimeout(() => setCopiedQuestionJsonId((curr) => (curr === tempId ? null : curr)), 1800);
  };

  const handleApplySingleQuestionJson = (qIdx: number, tempId: string) => {
    const raw = questionJsonDrafts[tempId] ?? '';
    try {
      const [normalized] = parseStrictEditableQuestionsJson(raw, { singleQuestion: true });
      pushDiscreteUndoCheckpoint();
      setQuestions((prev) =>
        prev.map((item, idx) => (idx === qIdx ? { ...normalized, tempId } : item)),
      );
      setQuestionJsonDrafts((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
      setQuestionJsonErrors((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
    } catch (err) {
      setQuestionJsonErrors((prev) => ({
        ...prev,
        [tempId]: err instanceof Error ? err.message : 'JSON câu hỏi không hợp lệ.',
      }));
    }
  };

  const handleExportJson = () => {
    downloadQuizJsonFile({
      title,
      selectedCourseName,
      description,
      timeLimit,
      questions,
    });
  };

  const addBlankQuestion = (type: QuestionType = 'mcq') => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => [...prev, buildBlankDraftQuestion(type)]);
  };

  const updateTrueFalseAnswer = (qIdx: number, subIdx: number, val: boolean) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapTrueFalseAnswerUpdate(prev, qIdx, subIdx, val));
  };

  const addTrueFalseSubItem = (qIdx: number) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapAddTrueFalseSubItem(prev, qIdx));
  };

  const removeTrueFalseSubItem = (qIdx: number, subIdx: number) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapRemoveTrueFalseSubItem(prev, qIdx, subIdx));
  };

  const switchQuestionType = (qIdx: number, nextType: QuestionType) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapSwitchQuestionType(prev, qIdx, nextType));
  };

  const updateShortAnswerItem = (qIdx: number, ansIdx: number, val: string) => {
    setQuestions((prev) => mapShortAnswerItemUpdate(prev, qIdx, ansIdx, val));
  };

  const addShortAnswerVariant = (qIdx: number) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapAddShortAnswerVariant(prev, qIdx));
  };

  const removeShortAnswerVariant = (qIdx: number, ansIdx: number) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => mapRemoveShortAnswerVariant(prev, qIdx, ansIdx));
  };

  const updateQuestion = (idx: number, patch: Partial<DraftQuestion>) => {
    const targetTempId = questions[idx]?.tempId;
    const isDiscretePatch =
      'correct_index' in patch ||
      'correct_indices' in patch ||
      'difficulty' in patch ||
      'image_url' in patch ||
      ('options' in patch &&
        Array.isArray(patch.options) &&
        patch.options.length !== questions[idx]?.options.length);
    if (isDiscretePatch) {
      pushDiscreteUndoCheckpoint();
    }
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
    if ('image_url' in patch && patch.image_url && targetTempId && lintIssues) {
      const nextIssues = lintIssues.filter(
        (it) => !(it.tempId === targetTempId && it.kind === 'missing_image'),
      );
      if (nextIssues.length !== lintIssues.length) {
        setLintIssues(nextIssues.length > 0 ? nextIssues : null);
      }
    }
  };

  const updateOption = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) => mapOptionUpdate(prev, qIdx, optIdx, val));
  };

  return {
    buildBulkJsonString,
    handleRunQuizLint,
    handleAutoFixQuizSafe,
    handleRemoveDuplicateQuizQuestion,
    handleJumpAndFocusIssue,
    handleCopyQuizIssueForAI,
    lintHighlightsByTempId,
    questionSummary,
    allCollapsed,
    handleToggleCollapseAll,
    handleMoveQuestion,
    handleBalanceMcqAnswers,
    handleSmartPasteImport,
    handleImportFromQuiz,
    handleDuplicateQuestion,
    handleToggleBulkJsonEditor,
    handleCopyBulkJson,
    handleApplyBulkJson,
    handleToggleSingleQuestionJson,
    handleCopySingleQuestionJson,
    handleApplySingleQuestionJson,
    handleExportJson,
    addBlankQuestion,
    updateTrueFalseAnswer,
    addTrueFalseSubItem,
    removeTrueFalseSubItem,
    switchQuestionType,
    updateShortAnswerItem,
    addShortAnswerVariant,
    removeShortAnswerVariant,
    updateQuestion,
    updateOption,
  };
}
