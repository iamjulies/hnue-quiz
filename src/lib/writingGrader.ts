import type { Question } from '../types/database';
import { generateWritingEvaluationJson } from './ai/client';
import {
  countEnglishWords,
  doesStoryStartWithOpeningSentence,
  enforceWritingGradeRules,
  parseWritingResponse,
  parseWritingTask,
  type WritingChoiceOption,
  type WritingErrorCorrection,
  type WritingGradeResult,
} from './writingTasks';

const WRITING_GRADE_GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    contentScore: { type: 'NUMBER' },
    contentFeedbackVi: { type: 'STRING' },
    communicativeScore: { type: 'NUMBER' },
    communicativeFeedbackVi: { type: 'STRING' },
    organisationScore: { type: 'NUMBER' },
    organisationFeedbackVi: { type: 'STRING' },
    languageScore: { type: 'NUMBER' },
    languageFeedbackVi: { type: 'STRING' },
    checklistPassed: { type: 'ARRAY', items: { type: 'STRING' } },
    checklistMissing: { type: 'ARRAY', items: { type: 'STRING' } },
    errors: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          wrong: { type: 'STRING' },
          suggestion: { type: 'STRING' },
          explanationVi: { type: 'STRING' },
          category: { type: 'STRING' },
        },
      },
    },
    overallFeedbackVi: { type: 'STRING' },
    modelAnswer: { type: 'STRING' },
  },
  required: [
    'contentScore',
    'contentFeedbackVi',
    'communicativeScore',
    'communicativeFeedbackVi',
    'organisationScore',
    'organisationFeedbackVi',
    'languageScore',
    'languageFeedbackVi',
    'checklistPassed',
    'checklistMissing',
    'errors',
    'overallFeedbackVi',
    'modelAnswer',
  ],
};

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(cleaned);
  if (direct) return direct;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParse(cleaned.slice(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }
  throw new Error('Phản hồi chấm bài Writing từ AI không đúng định dạng JSON.');
}

function buildRubricInstructions(params: {
  effectiveTaskType: 'email' | 'article' | 'story';
  openingSentence?: string;
}): string {
  const taskSpecificRules =
    params.effectiveTaskType === 'email'
      ? [
          'LOẠI BÀI: Cambridge B1 PET Writing Part 1 — EMAIL.',
          '- Content (tối đa 1.25đ): Kiểm tra đối chiếu ĐỦ 4/4 notes đề bài (4 ý bắt buộc). Thiếu 1 note trừ còn tối đa 0.75–1.00; thiếu 2+ notes trừ mạnh; lạc đề hoàn toàn -> contentScore = 0.00.',
          '- Communicative Achievement (tối đa 1.25đ): Đúng định dạng Email thân mật/bán trang trọng (có lời chào mở đầu kiểu Hi/Dear..., kết thư Best wishes/See you soon + tên), giọng điệu tự nhiên với người nhận.',
          '- Language (tối đa 1.25đ): Kiểm tra cấu trúc gợi ý/mời mọc tự nhiên (suggest + V-ing, How about + V-ing?, Why don\'t we..., Let\'s...), từ vựng B1 chính xác.',
        ]
      : params.effectiveTaskType === 'article'
        ? [
            'LOẠI BÀI: Cambridge B1 PET Writing Part 2 — ARTICLE.',
            '- Content (tối đa 1.25đ): Trả lời đầy đủ các câu hỏi gợi mở trong thông báo tạp chí/website. Lạc đề hoàn toàn -> contentScore = 0.00.',
            '- Communicative Achievement (tối đa 1.25đ): BẮT BUỘC có Tiêu đề (Title) hấp dẫn, văn phong bài báo chia sẻ với độc giả (hỏi/kêu gọi độc giả, câu cảm thán tự nhiên). CẤM mở bài kiểu thư tín "Dear..." hay "Write back soon" (nếu mở kiểu Email, trừ điểm CA!).',
            '- Language (tối đa 1.25đ): Từ vựng B1 phong phú, cấu trúc khuyên/gợi ý/miêu tả (suggest + V-ing, How about + V-ing?, I believe that...).',
          ]
        : [
            'LOẠI BÀI: Cambridge B1 PET Writing Part 2 — STORY.',
            `- Content (tối đa 1.25đ): Bắt buộc bám sát câu mở đầu đề cho ("${params.openingSentence || ''}") và phát triển thành câu chuyện có mở đầu – diễn biến/cao trào – kết thúc hợp lý. Lạc đề hoàn toàn -> contentScore = 0.00.`,
            '- Communicative Achievement (tối đa 1.25đ): BẮT BUỘC giữ NGUYÊN VĂN câu mở đầu (opening sentence) ngay đầu câu chuyện, kể chuyện mạch lạc hấp dẫn có cảm xúc/cao trào.',
            '- Language (tối đa 1.25đ): Kiểm soát nhất quán hệ thống thì quá khứ (Past Simple, Past Continuous, Past Perfect), động từ/trạng từ kể chuyện tự nhiên (suddenly, luckily, excitedly...).',
          ];

  return [
    'Bạn là Giám khảo chính thức kỳ thi Cambridge B1 Preliminary (PET) Writing.',
    'Hãy chấm bài làm của thí sinh theo đúng Ma trận 4 tiêu chí × 1.25 điểm = 5.00 điểm.',
    '',
    'THANG ĐIỂM BẮT BUỘC CHO TỪNG TIÊU CHÍ (CHỈ ĐƯỢC CHỌN MỘT TRONG CÁC MỐC SAU):',
    '[0.00, 0.25, 0.50, 0.75, 1.00, 1.25]',
    '- QUY TẮC CỨNG: Nếu contentScore === 0.00 (lạc đề hoàn toàn hoặc không liên quan đề bài) thì tổng điểm bài thi chắc chắn là 0.00.',
    '- Độ dài chuẩn mục tiêu của bài PET Writing là ~100 từ (vùng an toàn 90–120 từ). Nếu quá ngắn (<75 từ) khiến ý sơ sài/lỗi cấu trúc hoặc quá dài (>140 từ) lan man, hãy phản ánh rõ trong nhận xét và trừ điểm hợp lý ở Content/Organisation/Language.',
    '',
    ...taskSpecificRules,
    '- Organisation (tối đa 1.25đ): Chia đoạn rõ ràng (mở bài, thân bài, kết bài), sử dụng từ nối B1 chính xác (however, although, because, so, after that, finally, furthermore...); ĐẶC BIỆT BẮT LỖI kép "although ... but ..." / "because ... so ..." và lỗi dấu câu/run-on.',
    '',
    'YÊU CẦU ĐẦU RA JSON THUẦN (CHỈ TRẢ VỀ 1 OBJECT JSON HỢP LỆ, KHÔNG MARKDOWN FENCE):',
    '{',
    '  "contentScore": 1.00,',
    '  "contentFeedbackVi": "Nhận xét chi tiết bằng tiếng Việt về mức độ đủ ý...",',
    '  "communicativeScore": 1.00,',
    '  "communicativeFeedbackVi": "Nhận xét bằng tiếng Việt về định dạng và giọng văn...",',
    '  "organisationScore": 1.00,',
    '  "organisationFeedbackVi": "Nhận xét bằng tiếng Việt về bố cục và từ nối...",',
    '  "languageScore": 1.00,',
    '  "languageFeedbackVi": "Nhận xét bằng tiếng Việt về ngữ pháp và từ vựng...",',
    '  "checklistPassed": ["Đã trả lời note 1...", "Có lời chào và kết thư chuẩn..."],',
    '  "checklistMissing": ["Chưa đề xuất địa điểm cụ thể cho note 3..."],',
    '  "errors": [{"wrong": "đoạn sai trích nguyên văn", "suggestion": "cách sửa đúng B1+", "explanationVi": "giải thích ngắn gọn bằng tiếng Việt", "category": "Grammar|Vocabulary|Organisation|Spelling"}],',
    '  "overallFeedbackVi": "Tổng kết 2-3 câu ngắn gọn + gợi ý nâng band điểm...",',
    '  "modelAnswer": "Viết 1 bài mẫu hoàn chỉnh khoảng 95–115 từ tiếng Anh đạt mức Xuất sắc B1+/B2 khớp đề bài."',
    '}',
  ].join('\n');
}

export async function gradeSingleWritingTask(params: {
  question: Question;
  rawResponse: string;
  isLoggedIn: boolean;
}): Promise<WritingGradeResult> {
  const task = parseWritingTask(params.question);
  const defaultOpt: WritingChoiceOption | undefined =
    task.kind === 'part2_choice'
      ? 'article'
      : task.kind === 'part2_article'
        ? 'article'
        : task.kind === 'part2_story'
          ? 'story'
          : undefined;
  const parsedResp = parseWritingResponse(params.rawResponse, defaultOpt);
  const chosenOption =
    task.kind === 'part2_choice' ? parsedResp.selectedOption ?? 'article' : defaultOpt;
  const essayText = parsedResp.text.trim();
  const wordCount = countEnglishWords(essayText);

  const effectiveTaskType: 'email' | 'article' | 'story' =
    task.kind === 'part1_email'
      ? 'email'
      : chosenOption === 'story' || task.kind === 'part2_story'
        ? 'story'
        : 'article';

  const fallbackModelAnswer = (params.question.explanation || '').trim();

  // If blank or fewer than 5 words, grade deterministically without wasting API quota.
  if (wordCount < 5) {
    return enforceWritingGradeRules(
      {
        contentScore: 0,
        contentFeedbackVi:
          wordCount === 0
            ? 'Thí sinh chưa nhập bài viết (0 từ).'
            : `Bài viết quá ngắn (${wordCount} từ), chưa đủ nội dung để chấm theo chuẩn Cambridge PET (~100 từ).`,
        communicativeScore: 0,
        communicativeFeedbackVi: 'Chưa hình thành cấu trúc bài viết hoàn chỉnh.',
        organisationScore: 0,
        organisationFeedbackVi: 'Chưa có bố cục đoạn văn và liên kết câu.',
        languageScore: 0,
        languageFeedbackVi: 'Chưa đủ dữ liệu ngôn ngữ để đánh giá.',
        checklistPassed: [],
        checklistMissing: ['Hoàn thành bài viết tối thiểu ~90–120 từ theo đúng yêu cầu đề bài.'],
        errors: [],
        overallFeedbackVi:
          'Bài chưa đạt yêu cầu tối thiểu (Content = 0.00) nên điểm bài viết là 0.00/5.00.',
        modelAnswer: fallbackModelAnswer,
      },
      {
        taskKind: task.kind,
        chosenOption,
        wordCount,
        gradedByModel: 'rule-check',
      },
    );
  }

  let taskPromptDescription = '';
  if (effectiveTaskType === 'email' && task.email) {
    taskPromptDescription = [
      `TASK INSTRUCTION: ${task.instruction}`,
      `FROM: ${task.email.from}`,
      `SUBJECT: ${task.email.subject}`,
      `EMAIL BODY:\n${task.email.body}`,
      `4 REQUIRED NOTES:\n${task.email.notes.map((n, i) => `${i + 1}. ${n}`).join('\n')}`,
    ].join('\n\n');
  } else if (effectiveTaskType === 'article' && task.article) {
    taskPromptDescription = [
      `TASK: Write an Article (~100 words)`,
      `ANNOUNCEMENT: ${task.article.announcementHeader} — ${task.article.title}`,
      task.article.noticeBody,
    ].join('\n\n');
  } else if (effectiveTaskType === 'story' && task.story) {
    const startCheck = doesStoryStartWithOpeningSentence(essayText, task.story.openingSentence);
    taskPromptDescription = [
      `TASK: Write a Story (~100 words)`,
      `INSTRUCTION: ${task.story.instruction}`,
      `MANDATORY OPENING SENTENCE: "${task.story.openingSentence}"`,
      `AUTO-CHECK OPENING SENTENCE MATCH: ${startCheck.matchesExact ? 'EXACT_MATCH' : startCheck.matchesLoose ? 'MINOR_PUNCTUATION_DIFF' : 'MISSING_OR_CHANGED'}`,
    ].join('\n\n');
  } else {
    taskPromptDescription = `${params.question.passage || ''}\n\n${params.question.content || ''}`.trim();
  }

  const instructions = buildRubricInstructions({
    effectiveTaskType,
    openingSentence: effectiveTaskType === 'story' ? task.story?.openingSentence : undefined,
  });

  const userPrompt = [
    '=== ĐỀ BÀI CAMBRIDGE B1 PET ===',
    taskPromptDescription,
    '',
    `=== BÀI LÀM CỦA THÍ SINH (${wordCount} từ) ===`,
    essayText,
  ].join('\n');

  const rawAi = await generateWritingEvaluationJson({
    instructions,
    prompt: userPrompt,
    isLoggedIn: params.isLoggedIn,
    responseSchema: WRITING_GRADE_GEMINI_SCHEMA,
    maxOutputTokens: 2600,
  });

  const parsedJson = extractJsonObject(rawAi.text);
  const errorsRaw: WritingErrorCorrection[] = Array.isArray(parsedJson.errors)
    ? parsedJson.errors.map((e) => {
        const eo = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
        return {
          wrong: String(eo.wrong ?? ''),
          suggestion: String(eo.suggestion ?? ''),
          explanationVi: String(eo.explanationVi ?? ''),
          category: eo.category ? String(eo.category) : undefined,
        };
      })
    : [];

  return enforceWritingGradeRules(
    {
      contentScore: parsedJson.contentScore,
      contentFeedbackVi: String(parsedJson.contentFeedbackVi ?? ''),
      communicativeScore: parsedJson.communicativeScore,
      communicativeFeedbackVi: String(parsedJson.communicativeFeedbackVi ?? ''),
      organisationScore: parsedJson.organisationScore,
      organisationFeedbackVi: String(parsedJson.organisationFeedbackVi ?? ''),
      languageScore: parsedJson.languageScore,
      languageFeedbackVi: String(parsedJson.languageFeedbackVi ?? ''),
      checklistPassed: Array.isArray(parsedJson.checklistPassed)
        ? parsedJson.checklistPassed.map(String)
        : [],
      checklistMissing: Array.isArray(parsedJson.checklistMissing)
        ? parsedJson.checklistMissing.map(String)
        : [],
      errors: errorsRaw,
      overallFeedbackVi: String(parsedJson.overallFeedbackVi ?? ''),
      modelAnswer: String(parsedJson.modelAnswer ?? '').trim() || fallbackModelAnswer,
    },
    {
      taskKind: task.kind,
      chosenOption,
      wordCount,
      gradedByModel: rawAi.modelUsed,
    },
  );
}
