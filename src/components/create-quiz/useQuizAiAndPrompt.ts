import { useMemo, useState } from 'react';
import type React from 'react';
import {
  ALL_ENGLISH_PART_CONFIGS,
  applyBatchToQuizParams,
  AZURE_BATCH_TARGET_SIZE,
  buildConvertRawQuizPrompt,
  buildCopyPastePrompt,
  convertRawQuizWithAI,
  DEFAULT_ENGLISH_PARTS,
  DEFAULT_GRAMMAR_ENGLISH_PARTS,
  DEFAULT_IELTS_ENGLISH_PARTS,
  DEFAULT_PET_LISTENING_PARTS,
  DEFAULT_PET_WRITING_PARTS,
  DEFAULT_THPT_ENGLISH_PARTS,
  DEFAULT_TOEIC_ENGLISH_PARTS,
  DEFAULT_TOEIC_LISTENING_PARTS,
  DEFAULT_VSTEP_ENGLISH_PARTS,
  DEFAULT_VSTEP_LISTENING_PARTS,
  generateQuizWithAI,
  getEnglishCertificateConfigs,
  getEnglishPartsTotal,
  getPersonalGeminiKey,
  normalizeAndAuditConvertedQuestions,
  parseQuestionsFromRawJson,
  planQuizBatches,
  rebalanceMcqCorrectIndices,
  repairJsonWithAI,
  resolveEnglishCertificateId,
  THPT_ENGLISH_PART_CONFIGS,
  type AiProviderMode,
  type ConvertImportAuditReport,
  type DifficultyRatios,
  type EnglishPartKey,
  type EnglishPartsSelection,
  type EnglishSkillId,
  type PromptDifficulty,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from '../../lib/ai';
import { lintQuizDraftDetailed, type QuizTroubleshootIssue } from '../../lib/editorTroubleshoot';
import type {
  Course,
  DraftQuestion,
  GradeLevel,
  QuizFormat,
  QuizLanguage,
  Visibility,
} from '../../types/database';
import { parseUploadedSourceFiles } from './quizAiSourceHelpers';
import {
  EDGE_BINARY_LIMIT_BYTES,
  formatBytes,
  GEMINI_INLINE_BINARY_LIMIT_BYTES,
  isAudioUploadedItem,
  MAX_FILES,
  type UploadedFileItem,
} from './quizDraftHelpers';

interface UseQuizAiAndPromptParams {
  courseId: string;
  selectedCourse: Course | undefined;
  selectedCourseName: string;
  isEnglishCourse: boolean;
  isEducationPsychCourse: boolean;
  isThptCourse: boolean;
  personalKeyPresent: boolean;
  title: string;
  setTitle: (val: string) => void;
  description: string;
  topic: string;
  sourceText: string;
  uploadedFiles: UploadedFileItem[];
  setUploadedFiles: React.Dispatch<React.SetStateAction<UploadedFileItem[]>>;
  quizFormat: QuizFormat;
  mcqPartCount: number;
  tfQuestionCount: number;
  shortAnswerPartCount: number;
  multiSelectPartCount: number;
  dropdownMatchPartCount: number;
  tfSubItemCount: TrueFalseSubItemOption;
  questionCount: number;
  difficulty: PromptDifficulty;
  customDifficultyRatios: DifficultyRatios;
  quizPurpose: QuizPurpose;
  quizLanguage: QuizLanguage;
  gradeLevel: GradeLevel;
  englishParts: EnglishPartsSelection;
  setEnglishParts: React.Dispatch<React.SetStateAction<EnglishPartsSelection>>;
  setTimeLimit: (val: number) => void;
  activeTab: 'ai' | 'prompt' | 'manual';
  promptMode: 'generate' | 'convert';
  convertHasAnswers: boolean;
  convertExplanationMode: 'generate' | 'keep_existing';
  rawJsonInput: string;
  setRawJsonInput: (val: string) => void;
  visibility: Visibility;
  questions: DraftQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<DraftQuestion[]>>;
  pushDiscreteUndoCheckpoint: () => void;
  recordRecentCourse: (id: string) => void;
  recordHistory: (entries: { title?: string; topic?: string; description?: string }) => void;
  setGenerating: (v: boolean) => void;
  setAiBatchProgress: (
    p: { current: number; total: number; label: string } | null,
  ) => void;
  setImportingJson: (v: boolean) => void;
  setCopiedPrompt: (v: boolean) => void;
  setLintIssues: (issues: QuizTroubleshootIssue[] | null) => void;
  setInspectIssuesMode: (v: boolean) => void;
  setAiStatus: (msg: string) => void;
  setError: (msg: string) => void;
}

export function useQuizAiAndPrompt(params: UseQuizAiAndPromptParams) {
  const {
    courseId,
    selectedCourse,
    selectedCourseName,
    isEnglishCourse,
    isEducationPsychCourse,
    isThptCourse,
    personalKeyPresent,
    title,
    setTitle,
    description,
    topic,
    sourceText,
    uploadedFiles,
    setUploadedFiles,
    quizFormat,
    mcqPartCount,
    tfQuestionCount,
    shortAnswerPartCount,
    multiSelectPartCount,
    dropdownMatchPartCount,
    tfSubItemCount,
    questionCount,
    difficulty,
    customDifficultyRatios,
    quizPurpose,
    quizLanguage,
    gradeLevel,
    englishParts,
    setEnglishParts,
    setTimeLimit,
    activeTab,
    promptMode,
    convertHasAnswers,
    convertExplanationMode,
    rawJsonInput,
    setRawJsonInput,
    visibility,
    questions,
    setQuestions,
    pushDiscreteUndoCheckpoint,
    recordRecentCourse,
    recordHistory,
    setGenerating,
    setAiBatchProgress,
    setImportingJson,
    setCopiedPrompt,
    setLintIssues,
    setInspectIssuesMode,
    setAiStatus,
    setError,
  } = params;

  const [aiProvider, setAiProvider] = useState<AiProviderMode>(() =>
    personalKeyPresent ? 'gemini' : 'azure',
  );
  const [azureModel, setAzureModel] = useState<string>('gpt-5.4-nano');
  const [geminiModel, setGeminiModel] = useState<string>('auto');
  const [convertInstruction, setConvertInstruction] = useState<string>('');
  const [convertImportReport, setConvertImportReport] =
    useState<ConvertImportAuditReport | null>(null);

  const totalUploadedSize = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  const binaryFiles = uploadedFiles.filter((f) => f.kind === 'binary' && f.base64);
  const totalBinarySize = binaryFiles.reduce((sum, f) => sum + f.size, 0);
  const exceedsEdgeLimit =
    aiProvider === 'gemini' && !personalKeyPresent && totalBinarySize > EDGE_BINARY_LIMIT_BYTES;

  const combinedTextContent = [
    ...uploadedFiles
      .filter((f) => f.kind === 'text' && f.extractedText)
      .map((f) => `--- Nội dung từ tệp ${f.name} ---\n${f.extractedText}`),
    sourceText.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    setError('');

    const { nextItems, finalCount, errorMessage } = await parseUploadedSourceFiles({
      selectedFiles,
      existingFilesCount: uploadedFiles.length,
      existingTotalSize: totalUploadedSize,
    });
    if (nextItems.length > 0) {
      setUploadedFiles((prev) => [...prev, ...nextItems]);
    }
    if (errorMessage) {
      setError(errorMessage);
    } else if (nextItems.length > 0) {
      setAiStatus(`Đã thêm ${nextItems.length} tệp tài liệu (${finalCount}/${MAX_FILES} tệp).`);
    }
  };

  const handleRemoveFile = (id: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.id !== id));
    setError('');
  };

  const activeEnglishCertId = resolveEnglishCertificateId({
    courseCode: selectedCourse?.code,
    courseName: selectedCourseName,
  });

  const activeEnglishConfigs = useMemo(
    () =>
      isThptCourse
        ? THPT_ENGLISH_PART_CONFIGS
        : getEnglishCertificateConfigs(activeEnglishCertId),
    [isThptCourse, activeEnglishCertId],
  );

  const scopedEnglishParts = useMemo(() => {
    const out: EnglishPartsSelection = {};
    for (const cfg of activeEnglishConfigs) {
      const val = Number(englishParts[cfg.key]);
      if (Number.isFinite(val) && val > 0) {
        out[cfg.key] = Math.min(cfg.maxCount, Math.max(1, Math.round(val)));
      }
    }
    return out;
  }, [activeEnglishConfigs, englishParts]);

  const activeEnglishPartsCount = useMemo(
    () =>
      activeEnglishConfigs.filter((cfg) => {
        const val = Number(scopedEnglishParts[cfg.key]);
        return Number.isFinite(val) && val > 0;
      }).length,
    [activeEnglishConfigs, scopedEnglishParts],
  );

  const englishTotalQuestions = useMemo(
    () => Math.max(1, getEnglishPartsTotal(scopedEnglishParts, isThptCourse ? 'thpt' : 'pet')),
    [scopedEnglishParts, isThptCourse],
  );

  const handleToggleEnglishPart = (key: EnglishPartKey) => {
    const cfg = ALL_ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    setEnglishParts((prev) => {
      const current = Number(prev[key]);
      const isActive = Number.isFinite(current) && current > 0;
      if (isActive) {
        const remainingCount = activeEnglishConfigs.filter((c) => {
          if (c.key === key) return false;
          const v = Number(prev[c.key]);
          return Number.isFinite(v) && v > 0;
        }).length;
        if (remainingCount === 0) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: cfg.defaultCount };
    });
  };

  const handleChangeEnglishPartCount = (key: EnglishPartKey, rawValue: number) => {
    const cfg = ALL_ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    const clamped = Number.isFinite(rawValue)
      ? Math.min(cfg.maxCount, Math.max(1, Math.round(rawValue)))
      : 1;
    setEnglishParts((prev) => ({
      ...prev,
      [key]: clamped,
    }));
  };

  const handleToggleEnglishSkill = (skill: EnglishSkillId) => {
    if (isThptCourse) return;
    const skillConfigs = getEnglishCertificateConfigs(activeEnglishCertId, skill);
    if (skillConfigs.length === 0) return;

    setEnglishParts((prev) => {
      const isSkillActive = skillConfigs.some((c) => {
        const val = Number(prev[c.key]);
        return Number.isFinite(val) && val > 0;
      });

      if (isSkillActive) {
        const otherSkillActive = activeEnglishConfigs.some((c) => {
          if (c.skill === skill) return false;
          const val = Number(prev[c.key]);
          return Number.isFinite(val) && val > 0;
        });
        if (!otherSkillActive) return prev;
        const next = { ...prev };
        for (const c of skillConfigs) {
          delete next[c.key];
        }
        return next;
      }

      const next = { ...prev };
      for (const c of skillConfigs) {
        next[c.key] = c.defaultCount;
      }
      return next;
    });
  };

  const handleApplyThptEnglishPreset = () => {
    setEnglishParts({ ...DEFAULT_THPT_ENGLISH_PARTS });
    setTimeLimit(50);
  };

  const handleApplyEnglishCertPreset = (
    presetId:
      | 'pet'
      | 'toeic'
      | 'vstep'
      | 'ielts'
      | 'grammar'
      | 'toeic_listening'
      | 'pet_listening'
      | 'pet_writing'
      | 'vstep_listening',
  ) => {
    if (presetId === 'toeic') {
      setEnglishParts({ ...DEFAULT_TOEIC_ENGLISH_PARTS });
      setTimeLimit(45);
    } else if (presetId === 'vstep') {
      setEnglishParts({ ...DEFAULT_VSTEP_ENGLISH_PARTS });
      setTimeLimit(30);
    } else if (presetId === 'ielts') {
      setEnglishParts({ ...DEFAULT_IELTS_ENGLISH_PARTS });
      setTimeLimit(30);
    } else if (presetId === 'grammar') {
      setEnglishParts({ ...DEFAULT_GRAMMAR_ENGLISH_PARTS });
      setTimeLimit(25);
    } else if (presetId === 'toeic_listening') {
      setEnglishParts({ ...DEFAULT_TOEIC_LISTENING_PARTS });
      setTimeLimit(25);
    } else if (presetId === 'pet_listening') {
      setEnglishParts({ ...DEFAULT_PET_LISTENING_PARTS });
      setTimeLimit(30);
    } else if (presetId === 'pet_writing') {
      setEnglishParts({ ...DEFAULT_PET_WRITING_PARTS });
      setTimeLimit(45);
    } else if (presetId === 'vstep_listening') {
      setEnglishParts({ ...DEFAULT_VSTEP_LISTENING_PARTS });
      setTimeLimit(30);
    } else {
      setEnglishParts({ ...DEFAULT_ENGLISH_PARTS });
      setTimeLimit(45);
    }
  };

  const totalRequestedQuestions = isEnglishCourse
    ? englishTotalQuestions
    : quizFormat === 'mixed_gdpt_2025'
      ? Math.max(
          1,
          mcqPartCount +
            tfQuestionCount +
            shortAnswerPartCount +
            multiSelectPartCount +
            dropdownMatchPartCount,
        )
      : quizFormat === 'true_false_only'
        ? tfQuestionCount
        : quizFormat === 'short_answer_only'
          ? shortAnswerPartCount
          : questionCount;

  const handleGenerateAI = async () => {
    setError('');
    setAiStatus('');
    const isConvertAction = promptMode === 'convert';
    if (!combinedTextContent.trim() && binaryFiles.length === 0 && (isConvertAction || !topic.trim())) {
      setError(
        isConvertAction
          ? 'Hãy dán nội dung đề có sẵn hoặc tải tệp PDF/Ảnh/Audio (.mp3/.wav/.m4a) lên để AI chuyển đổi sang JSON.'
          : 'Hãy nhập chủ đề, dán tài liệu hoặc tải tệp PDF/DOCX/Ảnh/Audio lên để AI tạo đề.',
      );
      return;
    }
    if (aiProvider === 'azure' && binaryFiles.length > 0) {
      setError(
        'Azure AI Server hiện chỉ xử lý nội dung văn bản (DOCX, TXT/MD hoặc text dán). Để AI đọc trực tiếp tệp PDF / Ảnh / Audio (.mp3/.wav/.m4a), hãy chuyển sang "Gemini API Key cá nhân" hoặc dùng tab Copy Prompt.',
      );
      return;
    }
    if (aiProvider === 'gemini' && !personalKeyPresent) {
      setError(
        'Bạn chưa nhập Gemini API Key cá nhân. Hãy thêm key trong Hồ sơ/Cài đặt hoặc chọn nguồn "Azure AI Server (Miễn phí - Không cần Key)".',
      );
      return;
    }
    if (aiProvider === 'gemini' && totalBinarySize > GEMINI_INLINE_BINARY_LIMIT_BYTES) {
      setError(
        `Tổng dung lượng tệp PDF/Ảnh/Audio (${formatBytes(totalBinarySize)}) đang vượt ngưỡng ~14.5MB xử lý inline trực tiếp của Gemini API. Hãy nén nhẹ hoặc chia nhỏ tệp theo từng Part, hoặc dùng tab Copy Prompt.`,
      );
      return;
    }
    if (exceedsEdgeLimit) {
      setError(
        `Tổng dung lượng tệp đính kèm (${formatBytes(totalBinarySize)}) đang vượt ngưỡng ~6MB của Edge Function dùng chung. Hãy xóa bớt tệp, nhập Gemini API Key cá nhân trong Cài đặt (hỗ trợ tối đa 14.5MB inline), hoặc chuyển sang tab Copy Prompt.`,
      );
      return;
    }

    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    setGenerating(true);
    try {
      const mappedFiles = binaryFiles.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        base64: f.base64!,
      }));

      if (isConvertAction) {
        const questionOffset = questions.length;
        const { questions: converted, source, model } = await convertRawQuizWithAI({
          courseName: selectedCourse?.name || selectedCourseName,
          courseCode: selectedCourse?.code,
          courseCategory: selectedCourse?.category,
          courseSchool: selectedCourse?.school ?? undefined,
          gradeLevel: isThptCourse ? gradeLevel : null,
          language: quizLanguage,
          hasAnswers: convertHasAnswers,
          explanationMode: convertExplanationMode,
          customInstruction: convertInstruction,
          attachedFileNames: binaryFiles.map((f) => f.name),
          hasAudioAttached: binaryFiles.some((f) => isAudioUploadedItem(f)),
          textContent: combinedTextContent,
          files: mappedFiles,
          aiProvider,
          azureModel,
          geminiModel,
        });

        const { questions: auditedConverted, report: auditedReport } =
          normalizeAndAuditConvertedQuestions(converted, { questionOffset });

        pushDiscreteUndoCheckpoint();
        const nextQuestions = [...questions, ...auditedConverted];
        setQuestions(nextQuestions);
        setConvertImportReport(auditedReport);
        const detectedIssues = lintQuizDraftDetailed({
          title,
          courseId,
          questions: nextQuestions,
          visibility,
        });
        if (detectedIssues.length > 0) {
          setLintIssues(detectedIssues);
        }
        if (!title.trim()) {
          setTitle(
            topic.trim()
              ? `${topic.trim()} (${selectedCourseName})`
              : `Đề chuyển đổi ${selectedCourseName}`,
          );
        }
        const sourceLabel =
          source === 'azure-server' ? 'Azure AI Server' : 'Gemini Key cá nhân';
        setAiStatus(
          `Đã chuyển đổi xong ${auditedConverted.length} câu hỏi sang JSON chuẩn (${sourceLabel}${
            model ? ` • ${model}` : ''
          }). Hãy kiểm tra danh sách rà soát bên dưới trước khi lưu!`,
        );
        return;
      }

      const { questions: generated, source, model } = await generateQuizWithAI(
        {
          courseName: selectedCourseName,
          courseCode: selectedCourse?.code,
          courseCategory: selectedCourse?.category,
          courseSchool: selectedCourse?.school ?? undefined,
          topic: topic.trim() || title.trim(),
          quizFormat: isEnglishCourse ? 'mcq_only' : quizFormat,
          mcqCount: isEnglishCourse ? undefined : mcqPartCount,
          trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
          shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
          multiSelectCount: isEnglishCourse ? undefined : multiSelectPartCount,
          dropdownMatchCount: isEnglishCourse ? undefined : dropdownMatchPartCount,
          tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : 4,
          englishParts: isEnglishCourse ? scopedEnglishParts : undefined,
          textContent: combinedTextContent,
          files: mappedFiles,
          questionCount: totalRequestedQuestions,
          difficulty,
          customDifficultyRatios: difficulty === 'custom' ? customDifficultyRatios : undefined,
          purpose: quizPurpose,
          language: quizLanguage,
          gradeLevel: isThptCourse ? gradeLevel : null,
          aiProvider,
          azureModel,
          geminiModel,
        },
        {
          onBatchProgress: setAiBatchProgress,
        },
      );

      pushDiscreteUndoCheckpoint();
      setQuestions((prev) => [...prev, ...generated]);
      if (!title.trim()) {
        setTitle(
          topic.trim()
            ? `Ôn tập ${topic.trim()} (${selectedCourseName})`
            : `Đề ôn tập ${selectedCourseName}`,
        );
      }
      const sourceLabel =
        source === 'azure-server'
          ? 'Azure AI Server'
          : source === 'personal-key'
            ? 'Gemini Key cá nhân'
            : 'AI chung của lớp';
      setAiStatus(
        `Đã tạo xong ${generated.length} câu hỏi (${sourceLabel}${
          model ? ` • ${model}` : ''
        }). Hãy kiểm tra nhanh bên dưới trước khi lưu!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi gọi AI tạo đề.');
    } finally {
      setGenerating(false);
      setAiBatchProgress(null);
    }
  };

  const promptParams = {
    courseName: selectedCourseName,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    courseSchool: selectedCourse?.school,
    topic: topic.trim() || title.trim() || selectedCourseName,
    quizFormat: isEnglishCourse ? ('mcq_only' as const) : quizFormat,
    mcqCount: isEnglishCourse ? undefined : mcqPartCount,
    trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
    shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
    multiSelectCount: isEnglishCourse ? undefined : multiSelectPartCount,
    dropdownMatchCount: isEnglishCourse ? undefined : dropdownMatchPartCount,
    tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : (4 as const),
    englishParts: isEnglishCourse ? scopedEnglishParts : undefined,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
    questionCount: totalRequestedQuestions,
    difficulty,
    customDifficultyRatios: difficulty === 'custom' ? customDifficultyRatios : undefined,
    purpose: quizPurpose,
    language: quizLanguage,
    gradeLevel: isThptCourse ? gradeLevel : null,
  };

  const promptText = buildCopyPastePrompt(promptParams);
  const convertPromptText = buildConvertRawQuizPrompt({
    courseName: selectedCourse?.name,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    courseSchool: selectedCourse?.school,
    gradeLevel: isThptCourse ? gradeLevel : null,
    language: quizLanguage,
    hasAnswers: convertHasAnswers,
    explanationMode: convertExplanationMode,
    customInstruction: convertInstruction,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
    hasAudioAttached: binaryFiles.some((f) => isAudioUploadedItem(f)),
  });
  const promptBatches = planQuizBatches(promptParams);
  const aiRequestBatchCount = planQuizBatches(
    promptParams,
    aiProvider === 'azure' ? { maxBatchSize: AZURE_BATCH_TARGET_SIZE } : undefined,
  ).length;
  const batchPrompts =
    promptBatches.length > 1
      ? promptBatches.map((b) => buildCopyPastePrompt(applyBatchToQuizParams(promptParams, b)))
      : [];

  const handleCopyPrompt = () => {
    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    const textToCopy =
      activeTab === 'prompt' && promptMode === 'convert' ? convertPromptText : promptText;
    navigator.clipboard.writeText(textToCopy);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleCopyBatchPrompt = (text: string) => {
    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    navigator.clipboard.writeText(text);
  };

  const handleImportJson = async (overrideRaw?: string) => {
    const input = (overrideRaw ?? rawJsonInput).trim();
    if (!input) {
      setError('Vui lòng dán nội dung JSON hoặc chọn tệp .json để nhập câu hỏi.');
      return;
    }
    setError('');
    setImportingJson(true);
    try {
      let parsed: DraftQuestion[];
      try {
        parsed = parseQuestionsFromRawJson(input);
      } catch (parseErr) {
        if (getPersonalGeminiKey()) {
          parsed = await repairJsonWithAI(input);
        } else {
          throw parseErr;
        }
      }
      const { questions: repairedParsed, report: auditedReport } =
        normalizeAndAuditConvertedQuestions(parsed, { questionOffset: questions.length });
      const balancedParsed =
        promptMode === 'convert' && convertHasAnswers
          ? repairedParsed
          : rebalanceMcqCorrectIndices(repairedParsed);
      pushDiscreteUndoCheckpoint();
      const nextQuestions = [...questions, ...balancedParsed];
      setQuestions(nextQuestions);
      setConvertImportReport(auditedReport);
      const detectedIssues = lintQuizDraftDetailed({
        title,
        courseId,
        questions: nextQuestions,
        visibility,
      });
      const missingImgCount = auditedReport.missingImageIndices.length;
      if (detectedIssues.length > 0) {
        setLintIssues(detectedIssues);
        setInspectIssuesMode(true);
      } else {
        setLintIssues(null);
      }
      if (!overrideRaw) setRawJsonInput('');
      setAiStatus(
        missingImgCount > 0
          ? `Đã nhập thành công ${balancedParsed.length} câu hỏi từ JSON! Có ${missingImgCount} câu cần bổ sung hình ảnh từ đề gốc — bấm từng câu trong báo cáo bên dưới để nhảy tới dán Ctrl+V.`
          : `Đã nhập thành công ${balancedParsed.length} câu hỏi từ JSON!`,
      );
    } catch (err) {
      if (overrideRaw) setRawJsonInput(overrideRaw);
      setError(err instanceof Error ? err.message : 'JSON không đúng định dạng.');
    } finally {
      setImportingJson(false);
    }
  };

  const handleJsonFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      await handleImportJson(content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp .json.');
    }
  };

  return {
    aiProvider,
    setAiProvider,
    azureModel,
    setAzureModel,
    geminiModel,
    setGeminiModel,
    convertInstruction,
    setConvertInstruction,
    convertImportReport,
    totalUploadedSize,
    binaryFiles,
    totalBinarySize,
    exceedsEdgeLimit,
    scopedEnglishParts,
    activeEnglishPartsCount,
    englishTotalQuestions,
    totalRequestedQuestions,
    promptText,
    convertPromptText,
    promptBatches,
    aiRequestBatchCount,
    batchPrompts,
    handleFileUpload,
    handleRemoveFile,
    handleGenerateAI,
    handleToggleEnglishPart,
    handleToggleEnglishSkill,
    handleChangeEnglishPartCount,
    handleApplyThptEnglishPreset,
    handleApplyEnglishCertPreset,
    handleCopyPrompt,
    handleCopyBatchPrompt,
    handleImportJson,
    handleJsonFileUpload,
  };
}
