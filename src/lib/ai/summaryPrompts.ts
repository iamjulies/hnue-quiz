import type { QuizLanguage } from '../../types/database';
import { buildTopicDirectiveSection } from './prompts';
import {
  detectPromptProfile,
  isStatisticsCourseContext,
  isThptPromptContext,
  type GenerateStudyNoteParams,
  type PromptProfile,
} from './courseProfiles';

function getStudyNoteProfileSection(
  profile: PromptProfile,
  courseLabel: string,
  isStatisticsCourse = false,
): string[] {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ TÓM TẮT MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Dùng danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ.',
        '- Toàn bộ công thức hóa học, ion, phương trình phản ứng viết bằng mhchem dạng $\\ce{...}$ hoặc $$\\ce{...}$$; công thức lượng tử/nhiệt động/tính toán dùng LaTeX $...$ hoặc $$...$$.',
        '- Bao phủ đúng trọng tâm phân môn: Hóa đại cương / Cấu tạo chất & Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế).',
        '- Nên có bảng tổng hợp phản ứng, điều kiện, hiện tượng hoặc cấu trúc để dễ so sánh và ôn thi.',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        return [
          'ĐẶC THÙ TÓM TẮT THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):',
          '- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\bar{x}$, $\\sigma^2$, $\\chi^2$, $\\Phi(z)$, $H_0/H_1$, $p$-value).',
          '- Hệ thống hóa 5 mảng trọng tâm: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ) & tham số/thống kê mẫu; (3) Khoảng ước lượng; (4) Kiểm định giả thuyết & sai lầm loại I/II ($\\alpha, \\beta$); (5) Tương quan & Hồi quy.',
          '- Kèm bảng đối chiếu công thức ước lượng, tiêu chuẩn kiểm định và cách đọc giá trị tới hạn ($z, t, \\chi^2$).',
        ];
      }
      return [
        'ĐẶC THÙ TÓM TẮT TOÁN HỌC / TIN HỌC (BẮT BUỘC):',
        '- Mọi công thức, định lý, ma trận, tích phân, giới hạn viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\det(A)$); đoạn mã/cú pháp Tin học đặt trong backticks.',
        '- Hệ thống hóa định nghĩa, điều kiện áp dụng, các bước biến đổi/thuật toán, độ phức tạp (nếu là Tin học) và bảng đối chiếu các dạng bài.',
      ];
    case 'english':
      return [
        'ĐẶC THÙ TÓM TẮT TIẾNG ANH CHUẨN CAMBRIDGE B1 (PET) & DESTINATION B1 (BẮT BUỘC):',
        '- Trình bày hệ thống Vocabulary (kèm nghĩa Tiếng Việt ngắn gọn), Collocations, Phrasal Verbs, Idioms/Prepositions và Grammar Structures trọng tâm.',
        '- Dùng bảng Markdown đối chiếu các cặp từ/cấu trúc dễ nhầm lẫn kèm ví dụ tiếng Anh tự nhiên trình độ A2–B1 và giải thích Tiếng Việt ngắn gọn.',
      ];
    case 'politics_law':
      return [
        'ĐẶC THÙ TÓM TẮT LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP (BẮT BUỘC):',
        '- Hệ thống hóa chính xác khái niệm, phạm trù, quy luật, nguyên tắc, điều luật hoặc mốc lịch sử theo văn phong giáo trình; ưu tiên bảng so sánh và gạch đầu dòng mạch lạc, không lạm dụng LaTeX.',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÓM TẮT TÂM LÍ HỌC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):',
        '- Hệ thống hóa khái niệm, quy luật tâm lí/giáo dục, quy trình tổ chức dạy học & đánh giá theo CT GDPT 2018; kèm bảng so sánh và gợi ý xử lý tình huống sư phạm điển hình.',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ TÓM TẮT HỌC PHẦN "${courseLabel}":`,
        '- Hệ thống hóa kiến thức chuẩn xác theo đúng chuyên ngành của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ Hóa học nếu học phần không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật.',
      ];
  }
}

function buildStudyNoteLanguageSection(language?: QuizLanguage, profile?: PromptProfile): string[] {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):',
      '- Toàn bộ "title", "summary" và "content" viết bằng Tiếng Anh học thuật rõ ràng, chuẩn xác (phù hợp sinh viên hệ K / lớp giảng dạy bằng Tiếng Anh).',
    ];
  }
  return [
    'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):',
    '- Viết TOÀN BỘ "title", "summary" và "content" (lý thuyết, định nghĩa, định lý, bảng so sánh, quy trình, công thức và mục cuối `## Key Exam Focus & Common Pitfalls`) bằng Tiếng Anh học thuật chuẩn chuyên ngành (phù hợp sinh viên hệ K tại HNUE).',
    '- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); giữ nguyên Markdown `##` và công thức LaTeX/KaTeX ($\\ce{...}$, $...$, $$...$$).',
  ];
}

export function buildStudyNoteInstruction(params: GenerateStudyNoteParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length);

  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const profile = detectPromptProfile(courseLabel, params.topic, {
    courseCode: params.courseCode,
    courseCategory: params.courseCategory,
    textContent: params.textContent,
  });
  const isStatisticsCourse = isStatisticsCourseContext({
    courseName: courseLabel,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isThptCourse = isThptPromptContext({ courseCode: params.courseCode });
  const closingSectionHeading =
    params.language === 'en'
      ? '## Key Exam Focus & Common Pitfalls'
      : '## Điểm trọng tâm dễ ra thi';

  const thptGradeRule =
    isThptCourse && params.gradeLevel === '10'
      ? '- PHẠM VI KHỐI LỚP: Tập trung đúng kiến thức Chương trình GDPT 2018 Lớp 10.'
      : isThptCourse && params.gradeLevel === '11'
        ? '- PHẠM VI KHỐI LỚP: Tập trung đúng kiến thức Chương trình GDPT 2018 Lớp 11.'
        : isThptCourse && params.gradeLevel === '12'
          ? '- PHẠM VI KHỐI LỚP: Tập trung đúng kiến thức Chương trình GDPT 2018 Lớp 12.'
          : isThptCourse
            ? '- PHẠM VI KHỐI LỚP: Hệ thống hóa trọng tâm ôn thi Tốt nghiệp THPT theo Chương trình GDPT 2018.'
            : '';

  const lines = [
    isThptCourse
      ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseLabel}.`
      : `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseLabel}.`,
    isThptCourse
      ? 'Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, bám sát Chương trình GDPT 2018 (Bộ GD&ĐT), tối ưu để học sinh ôn thi Tốt nghiệp THPT nhanh và chính xác.'
      : 'Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, chuẩn sư phạm đại học, tối ưu để sinh viên ôn thi trắc nghiệm nhanh và chính xác.',
    thptGradeRule,
    ...buildTopicDirectiveSection(params.topic || '', 'study_note'),
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Tổng hợp trung thực và đầy đủ từ tệp đính kèm/nội dung được cung cấp; ưu tiên kiến thức cốt lõi, định nghĩa, định lý, công thức, phản ứng, bảng số liệu bài tập và lập luận trong tài liệu (tránh sa đà trích dẫn cỡ mẫu khảo sát minh họa vụn vặt).'
      : '',
    ...getStudyNoteProfileSection(profile, courseLabel, isStatisticsCourse),
    ...buildStudyNoteLanguageSection(params.language, profile),
    'MINH HỌA TRỰC QUAN BẰNG CODE (KHUYẾN KHÍCH KHI CẦN):',
    profile === 'chemistry'
      ? '- Cấu trúc phân tử Hóa học hữu cơ 2D: có thể nhúng block ```smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1) để hệ thống tự vẽ công thức cấu tạo 2D.'
      : '',
    '- Sơ đồ tư duy (mindmap), Lưu đồ quy trình (flowchart TD/LR), Dòng thời gian (timeline) cho Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học: ưu tiên dùng block ```mermaid (BẮT BUỘC bọc nhãn tiếng Việt có dấu/ngoặc trong dấu ngoặc kép, VD: A["Nhãn tiếng Việt"] để tránh lỗi parser).',
    '- Biểu đồ số liệu (Thống kê, Hóa lý) & Đồ thị hàm số (Toán học): dùng block ```chart chứa JSON chuẩn (type: "bar" | "line" | "pie" với labels/series; hoặc type: "function" với xDomain/yDomain/functions: [{ expr, label }]).',
    '- Hình học phẳng, mạch điện, sơ đồ thí nghiệm, giản đồ năng lượng: có thể nhúng block ```svg gọn nhẹ có viewBox="0 0 360 220" (hoặc tỉ lệ cân đối), dùng stroke="currentColor" và fill="currentColor" (kèm màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị sắc nét trên cả Light lẫn Dark/GUTS mode (tuyệt đối không dùng <script> hay link ngoài).',
    'YÊU CẦU CẤU TRÚC & ĐỊNH DẠNG (BẮT BUỘC):',
    '- "title": Tiêu đề ngắn gọn, rõ chủ đề/chương của học phần.',
    '- "summary": 1–2 câu tóm tắt phạm vi kiến thức cốt lõi (hỗ trợ $...$ nếu cần).',
    `- "content": Văn bản Markdown chuẩn gồm các tiêu đề \`##\` (\`## 1. ...\`, \`## 2. ...\`), gạch đầu dòng ngắn gọn, bảng Markdown so sánh khi phù hợp, công thức rõ ràng, và cuối bài BẮT BUỘC có mục \`${closingSectionHeading}\` liệt kê các bẫy/lưu ý dễ nhầm khi làm bài.`,
    '- TUYỆT ĐỐI KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] vào tiêu đề, mô tả hay nội dung.',
  ];

  return lines.filter(Boolean).join('\n');
}

export function buildStudyNoteCopyPrompt(params: GenerateStudyNoteParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';
  const closingSectionHeading =
    params.language === 'en'
      ? '## Key Exam Focus & Common Pitfalls'
      : '## Điểm trọng tâm dễ ra thi';

  return `${buildStudyNoteInstruction(params)}

YÊU CẦU ĐẦU RA MARKDOWN ĐỂ COPY-PASTE (BẮT BUỘC TUÂN THỦ):
- Xuất TOÀN BỘ bài tóm tắt dưới dạng Markdown hoàn chỉnh vào DUY NHẤT 1 khối code block ngoài cùng (KHÔNG thêm lời chào hay giải thích bên ngoài khối code block).
- QUAN TRỌNG CHỐNG VỠ KHỐI: Nếu bên trong bài viết có chứa block con (\`\`\`mermaid, \`\`\`chart, \`\`\`svg, \`\`\`smiles hoặc code block), hãy bọc khối ngoài cùng bằng 4 dấu backtick (\`\`\`\`markdown ... \`\`\`\`); nếu không có block con thì dùng \`\`\`markdown ... \`\`\`.
- Mở đầu bên trong code block bằng tiêu đề \`# Tên bài tóm tắt\`, tiếp theo là dòng mô tả ngắn, các mục \`## ...\`, bảng biểu/công thức, và kết thúc bằng \`${closingSectionHeading}\`.
${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để hệ thống hóa thành bản tóm tắt chuẩn.)'
    : '(Hãy hệ thống hóa kiến thức chuẩn giáo trình đại học về chủ đề trên)')
}`;
}
