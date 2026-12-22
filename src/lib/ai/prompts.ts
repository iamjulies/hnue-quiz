import {
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
} from '../scoring';
import type { QuizFormat, QuizLanguage } from '../../types/database';
import {
  buildDifficultyPromptLine,
  detectPromptProfile,
  getEnglishPartsTotal,
  isMatrixCourseContext,
  isPhilosophyCourseContext,
  isStatisticsCourseContext,
  resolveDifficultyDistribution,
  sanitizeEnglishParts,
  type EnglishFocus,
  type EnglishPartsSelection,
  type GenerateQuizParams,
  type PromptProfile,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from './courseProfiles';

function getEnglishFocusLines(englishFocus: EnglishFocus = 'mixed_pet'): string[] {
  switch (englishFocus) {
    case 'pet_part1':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 1 (Short Texts / Notices / Emails), KHÔNG trộn các dạng khác:',
        '  * Mỗi câu hỏi là một văn bản ngắn độc lập (biển báo, thông báo, tin nhắn, ghi chú hoặc email ngắn dài 30–60 từ) bọc trong blockquote Markdown (thêm `> ` ở đầu mỗi dòng trong trường "passage").',
        '  * "content" hỏi thông điệp, mục đích hoặc yêu cầu của văn bản (VD: "What does this notice say?", "Why did Mark write this email?"); 4 options diễn đạt lại ý nghĩa (paraphrase), tránh lặp nguyên văn từ khóa.',
      ];
    case 'pet_part3':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 3 (Reading Comprehension), KHÔNG tạo câu Cloze điền chỗ trống hay câu ngữ pháp rời:',
        '  * Biên soạn bài đọc hoàn chỉnh dài 220–320 từ (nếu nhiều hơn 6 câu có thể chia 2 bài đọc, mỗi bài dùng cho 4–5 câu liên tiếp) và gán nguyên văn bài đọc GIỐNG HỆT NHAU từng ký tự vào trường "passage" của từng câu trong nhóm.',
        '  * Các câu hỏi kiểm tra đúng kỹ năng PET Part 3: detail (paraphrased), writer\'s attitude/purpose, inference và main idea.',
      ];
    case 'pet_part5':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 5 (4-option Multiple-Choice Cloze), KHÔNG tạo câu đọc hiểu ý chính hay câu ngữ pháp đơn lẻ:',
        '  * Biên soạn đoạn văn hoàn chỉnh dài 130–180 từ có các chỗ trống đánh số (1), (2), (3)... tương ứng với từng câu hỏi (nếu số câu > 8 có thể chia 2 đoạn văn, mỗi đoạn 5–6 chỗ trống) và gán nguyên văn đoạn văn GIỐNG HỆT NHAU từng ký tự vào "passage" của các câu trong nhóm.',
        '  * "content" chỉ rõ vị trí chỗ trống (VD: "Question (1): Choose the word that best fits gap (1)."); 4 options BẮT BUỘC cùng từ loại và hợp ngữ pháp chỗ trống, kiểm tra collocations, phrasal verbs, prepositions, linking words.',
      ];
    case 'vocab_grammar':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc dạng Vocabulary & Grammar in Context theo chuẩn Destination B1 / Cambridge PET, KHÔNG viết đoạn văn đọc hiểu hay bài Cloze nhiều câu:',
        '  * Tất cả câu hỏi để "passage": "" (mỗi câu là câu đơn/ngữ cảnh ngắn độc lập có chỗ trống _____ hoặc hỏi cách dùng tương đương).',
        '  * Bám sát từ vựng, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ trong tài liệu; 4 options cùng cấu trúc/từ loại, độ dài tương đương, chứa lỗi gây nhầm ở trình độ A2–B1; mỗi câu dùng ngữ cảnh độc lập, không lặp lại hay gợi ý đáp án cho câu khác.',
      ];
    case 'mixed_pet':
    default:
      return [
        '- Phân bổ câu hỏi bám sát tài liệu theo đúng các dạng bài chuẩn Cambridge B1 Preliminary (PET) & Destination B1:',
        '  * PET Part 1 (Short Texts / Notices / Emails): Các đoạn thông báo, tin nhắn, email ngắn (30–60 từ) đặt trong "passage", hỏi ý nghĩa hoặc mục đích.',
        '  * PET Part 3 (Reading Comprehension): Đoạn văn (200–320 từ) đặt trong "passage" dùng chung cho 4–5 câu hỏi về detail (paraphrased), writer\'s attitude/purpose, inference, main idea (gán nguyên văn "passage" giống hệt nhau giữa các câu trong nhóm).',
        '  * PET Part 5 (Multiple-Choice Cloze): Đoạn văn (130–180 từ) có các chỗ trống (1), (2), (3)... đặt trong "passage" (giống hệt nhau giữa các câu trong nhóm), kiểm tra collocations, phrasal verbs, prepositions, linking words (4 options phải cùng từ loại và hợp ngữ pháp chỗ trống).',
        '  * Vocabulary & Grammar in Context: Các câu đơn lẻ ("passage": "") chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 phương án có độ dài tương đương, dễ gây nhầm lẫn ở trình độ B1.',
      ];
  }
}

function buildEnglishPartsSummary(parts: EnglishPartsSelection): string {
  const segments: string[] = [];
  if (parts.pet_part1) {
    segments.push(`${parts.pet_part1} câu PET Part 1 (Short Texts/Emails)`);
  }
  if (parts.pet_part3) {
    segments.push(
      `${parts.pet_part3} câu PET Part 3 (Reading Comprehension${
        parts.pet_part3 > 6 ? ' - 2 bài đọc' : ' - 1 bài đọc'
      })`,
    );
  }
  if (parts.pet_part5) {
    segments.push(
      `${parts.pet_part5} câu PET Part 5 (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn Cloze, tổng ${parts.pet_part5} chỗ trống`
          : `1 đoạn Cloze ${parts.pet_part5} chỗ trống`
      })`,
    );
  }
  if (parts.vocab_grammar) {
    segments.push(`${parts.vocab_grammar} câu Vocabulary & Grammar in Context (Destination B1)`);
  }
  return segments.join(' + ');
}

function getEnglishPartsPromptLines(parts: EnglishPartsSelection): string[] {
  const activeCount = getEnglishPartsTotal(parts);
  const unselectedLabels: string[] = [];
  if (!parts.pet_part1) unselectedLabels.push('PET Part 1');
  if (!parts.pet_part3) unselectedLabels.push('PET Part 3');
  if (!parts.pet_part5) unselectedLabels.push('PET Part 5 Cloze');
  if (!parts.vocab_grammar) unselectedLabels.push('Vocabulary & Grammar đơn lẻ');

  const lines: string[] = [
    `- PHÂN BỔ CHÍNH XÁC THEO TỪNG PHẦN (BẮT BUỘC ĐỦ ${activeCount} CÂU):`,
  ];

  if (parts.pet_part1) {
    lines.push(
      `  1) PET Part 1 — ĐÚNG ${parts.pet_part1} CÂU (Short Texts / Notices / Emails):`,
      '     * Mỗi câu là 1 văn bản ngắn độc lập (biển báo, thông báo, tin nhắn, ghi chú hoặc email ngắn dài 30–60 từ) bọc trong blockquote Markdown (thêm `> ` ở đầu mỗi dòng trong "passage").',
      '     * "content" hỏi thông điệp, mục đích hoặc yêu cầu của văn bản (VD: "What does this notice say?", "Why did Mark write this email?"); 4 options diễn đạt lại ý nghĩa (paraphrase), tránh lặp nguyên văn từ khóa.',
    );
  }
  if (parts.pet_part3) {
    lines.push(
      `  2) PET Part 3 — ĐÚNG ${parts.pet_part3} CÂU (Reading Comprehension):`,
      `     * Biên soạn bài đọc hoàn chỉnh dài 220–320 từ (${
        parts.pet_part3 > 6
          ? `chia thành 2 bài đọc, tổng cộng đúng ${parts.pet_part3} câu`
          : `1 bài đọc dùng chung cho cả ${parts.pet_part3} câu liên tiếp`
      }) và gán nguyên văn bài đọc GIỐNG HỆT NHAU từng ký tự vào trường "passage" của từng câu trong nhóm.`,
      "     * Câu hỏi kiểm tra đúng kỹ năng PET Part 3: detail (paraphrased), writer's attitude/purpose, inference và main idea.",
    );
  }
  if (parts.pet_part5) {
    lines.push(
      `  3) PET Part 5 — ĐÚNG ${parts.pet_part5} CÂU (4-option Multiple-Choice Cloze):`,
      `     * Biên soạn đoạn văn hoàn chỉnh dài 130–180 từ có các chỗ trống đánh số (1), (2), (3)... (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn văn, mỗi đoạn 5–6 chỗ trống, tổng cộng đúng ${parts.pet_part5} chỗ trống`
          : `1 đoạn văn có đúng ${parts.pet_part5} chỗ trống tương ứng ${parts.pet_part5} câu`
      }) và gán nguyên văn đoạn văn GIỐNG HỆT NHAU từng ký tự vào "passage" của các câu trong nhóm.`,
      '     * "content" chỉ rõ vị trí chỗ trống (VD: "Question (1): Choose the word that best fits gap (1)."); 4 options BẮT BUỘC cùng từ loại và hợp ngữ pháp chỗ trống, kiểm tra collocations, phrasal verbs, prepositions, linking words.',
    );
  }
  if (parts.vocab_grammar) {
    lines.push(
      `  4) Vocabulary & Grammar in Context — ĐÚNG ${parts.vocab_grammar} CÂU (Destination B1 / PET):`,
      '     * Để "passage": "" cho toàn bộ nhóm câu này (mỗi câu là 1 câu đơn/ngữ cảnh ngắn độc lập có chỗ trống _____ hoặc hỏi cách dùng tương đương).',
      '     * Chỉ bám cùng chủ điểm/từ vựng mục tiêu, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ của bài học; TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 options cùng cấu trúc/từ loại, độ dài tương đương.',
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(
      `- TUYỆT ĐỐI KHÔNG tạo các dạng không được chọn: ${unselectedLabels.join(', ')}.`,
    );
  }

  return lines;
}

function getProfilePromptSection(
  profile: PromptProfile,
  courseLabel: string,
  englishFocus?: EnglishFocus,
  englishParts?: EnglishPartsSelection,
  isMatrixCourse = false,
  isStatisticsCourse = false,
  hasHardQuestions = true,
  language: QuizLanguage = 'vi',
  isPhilosophyCourse = false,
): string[] {
  const highCogLine = hasHardQuestions
    ? '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.'
    : '- Câu mức Thông hiểu / Vận dụng vừa tập trung kiểm tra hiểu đúng bản chất định luật, điều kiện áp dụng và tính toán gọn sạch (KHÔNG ra bài toán Vận dụng cao đánh đố).';

  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        '- Công thức hóa học, ion, phương trình dùng mhchem dạng $\\ce{...}$ (hoặc $$\\ce{...}$$ đứng riêng dòng); công thức toán/lượng tử/nhiệt động dùng LaTeX $...$ hoặc $$...$$.',
        '- BAO PHỦ ĐÚNG PHÂN MÔN: Với Hóa đại cương / Cấu tạo chất & Lượng tử, khai thác chuẩn trọng tâm & bẫy của de Broglie, 4 số lượng tử ($n, l, m_l, m_s$), quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử; với Nhiệt động/Động hóa/Hữu cơ, bám chuẩn dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế.',
        '- KHÓA RÕ QUY ƯỚC (TRÁNH TRANH CÃI): Khi câu hỏi liên quan đến quy ước có thể khác nhau giữa các giáo trình, BẮT BUỘC nêu rõ ngay trong đề bài (VD: thứ tự điền $m_l$ từ $-l \\to +l$, spin $+1/2$ trước, trạng thái $(g)/(l)/(s)/(aq)$, hoặc giản đồ MO có/không xét trộn lẫn $s$-$p$).',
        highCogLine,
        '- Phương án nhiễu dựa trên lỗi sai phổ biến môn Hóa (nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu $\\Delta H/\\Delta G/\\Delta S$, nhầm hiệu ứng chắn Slater, nhầm hình học VSEPR/bậc liên kết MO, chất dư/hết, nhầm danh pháp IUPAC).',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        const decimalSample = language === 'en' ? '0.05' : '0,05';
        const decimalRule =
          language === 'en'
            ? 'dùng dấu chấm thập phân (VD: 0.05, 1.96)'
            : 'dùng dấu phẩy thập phân (VD: 0,05; 1,96)';
        return [
          'ĐẶC THÙ THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):',
          `- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\bar{x}$, $\\sigma^2$, $\\chi^2$, $\\Phi(z)$); thống nhất ${decimalRule}.`,
          highCogLine,
          '- Tạo phương án nhiễu từ lỗi sai thống kê thường gặp (nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, nhầm sai lầm loại I/II, sai bước làm tròn hoặc quy đổi %) và giữ cùng định dạng biểu diễn ở cả 4 phương án.',
          '- BAO PHỦ ĐỦ 5 MẢNG TRỌNG TÂM MATH137:',
          '  1) Xác suất cơ sở & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$): tính xác suất, kỳ vọng, phương sai, chuẩn hóa $Z$.',
          '  2) Mẫu ngẫu nhiên & thang đo: phân loại 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ); phân biệt tổng thể, mẫu, tham số vs thống kê mẫu; tác động của ngoại lai (outlier).',
          '  3) Khoảng ước lượng: xây dựng/diễn giải khoảng tin cậy, tìm ngược cỡ mẫu $n$ hoặc độ lệch chuẩn khi cho trước độ rộng khoảng.',
          `  4) Kiểm định giả thuyết ($H_0/H_1$, $p$-value, sai lầm loại I/II): lập giả thuyết 1 phía/2 phía, kết luận với mức ý nghĩa $\\alpha = ${decimalSample}$, phân biệt sai lầm loại I ($\\alpha$) và loại II ($\\beta$).`,
          '  5) Tương quan & Hồi quy: đọc bảng output, diễn giải hệ số góc $b$ trong $\\hat{y} = a + bx$ và hệ số xác định $R^2$.',
          '- BẮT BUỘC TRA BẢNG & LÀM TRÒN: Mọi câu tính toán có dùng giá trị tới hạn ($z, t, \\chi^2, \\Phi(z)$) BẮT BUỘC ghi sẵn giá trị tra bảng ngay trong đề bài và nêu rõ quy tắc làm tròn.',
        ];
      }

      return [
        isMatrixCourse
          ? 'ĐẶC THÙ TOÁN HỌC / ĐẠI SỐ TUYẾN TÍNH (BẮT BUỘC):'
          : 'ĐẶC THÙ TOÁN HỌC / TIN HỌC (BẮT BUỘC):',
        isMatrixCourse
          ? '- Mọi công thức toán, ma trận, định thức, hệ phương trình viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}$).'
          : '- Mọi công thức toán, tích phân, xác suất viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\int_a^b f(x)\\,dx$); nếu là môn Tin học, đặt đoạn mã/cú pháp ngắn trong backticks `...`.',
        highCogLine,
        isMatrixCourse
          ? '- Tạo phương án nhiễu từ các lỗi sai biến đổi đại số thường gặp (sai dấu, nhầm thứ tự nhân ma trận, thiếu điều kiện khả nghịch) và giữ cùng định dạng biểu diễn ở cả 4 phương án.'
          : '- Tạo phương án nhiễu từ các lỗi sai tính toán hoặc tư duy thuật toán thường gặp (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai công thức biến đổi) và giữ cùng định dạng biểu diễn ở cả 4 phương án.',
        ...(isMatrixCourse
          ? [
              'RÀNG BUỘC MÔN MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160) — FORM KTHP 60 PHÚT (24 MCQ × 0,25đ + 8 TLN × 0,5đ = 10đ) & KHÔNG MÁY TÍNH CẦM TAY (BẮT BUỘC TUÂN THỦ):',
              '- Chuẩn KTHP MATH160 (60 phút): Mức độ phân loại CAO HƠN đề kiểm tra giữa kỳ (tăng tỉ trọng biến đổi đại số khéo léo, biện luận tham số, suy luận từ đẳng thức ma trận & ánh xạ/trị riêng). Tuy nhiên TUYỆT ĐỐI KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY: mọi câu tính toán (định thức, ma trận nghịch đảo, hạng ma trận, nhân/lũy thừa ma trận, hệ phương trình tuyến tính, trị riêng/vectơ riêng, số phức...) BẮT BUỘC tính được bằng tay gọn nhẹ trong 1–2 phút ra số nguyên hoặc phân số đơn giản.',
              '- RIÊNG CÂU TRẢ LỜI NGẮN ("short_answer", 0,5đ/câu): Đáp số BẮT BUỘC là 1 số nguyên hoặc số thập phân gọn TỐI ĐA 4 KÝ TỰ (VD: -3, 12, 0,5, -1,5); tuyệt đối KHÔNG yêu cầu viết cả ma trận, vectơ hay biểu thức phân số cồng kềnh vào ô trả lời ngắn (hãy hỏi định thức, vết trace, hạng r(A), phần tử a_{ij} của A^{-1}, tham số m, hoặc tổng các nghiệm/trị riêng).',
              '- Ưu tiên số nguyên nhỏ (chủ yếu từ -3 đến 3), bố trí nhiều số 0, 1, -1, ma trận tam giác, đối xứng hoặc có quy luật đặc biệt; chọn det(A) đẹp (như ±1, ±2, ±3) để nghịch đảo/nghiệm không ra phân số cồng kềnh; đa thức đặc trưng ưu tiên ký hiệu $P_A(\\lambda) = \\det(A - \\lambda I)$ có nghiệm nguyên đẹp; với câu acgumen số phức phải ghi rõ khoảng acgumen chính (VD: $(-\\pi, \\pi]$).',
              '- VECTƠ RIÊNG: Với câu hỏi tìm vectơ riêng, bắt buộc 4 phương án đôi một KHÔNG tỉ lệ với nhau (tuyệt đối tránh tạo phương án nhiễu là bội $t\\vec{v} \\neq \\vec{0}$ của đáp án đúng).',
              '- TUYỆT ĐỐI TRÁNH ra ma trận 3×3, 4×4 toàn số lớn/lẻ lộn xộn hoặc phép tính số học phức tạp phải dùng máy tính cầm tay.',
              '- ĐA DẠNG 5 KỸ THUẬT RA ĐỀ TRẮC NGHIỆM TOÁN CAO CẤP HNUE:',
              '  1) Nhận diện mệnh đề / Đếm số mệnh đề đúng: Kiểm tra bản chất lý thuyết hoặc cho 3–4 mệnh đề rồi hỏi "Có bao nhiêu mệnh đề đúng?" (bẫy bỏ sót điều kiện ma trận vuông, $\\det(A) \\neq 0$, hoặc đánh đồng giao hoán $AB = BA$).',
              '  2) Tính tay nhanh: Định thức, hạng, vết (trace), phần tử của $A^{-1}$, tích ma trận, nghiệm hệ.',
              '  3) Biện luận tham số: Tìm $m$ để khả nghịch, hạng bằng $r$, hệ có nghiệm duy nhất/vô nghiệm/vô số nghiệm/không tầm thường, hoặc chéo hóa được (bẫy đáp án thỏa điều kiện cần nhưng thiếu điều kiện đủ như số chiều không gian riêng).',
              '  4) Khái quát hóa & Lũy thừa cao: Ma trận cấp $n \\times n$, $A^{2026}$, định thức quy nạp/Vandermonde (bẫy $n-1$ vs $n+1$, dấu $(-1)^n$ vs $(-1)^{n(n-1)/2}$).',
              '  5) Suy luận ngược từ đẳng thức ma trận: Cho $A^2 - 3A + 2I = O$ rồi hỏi $A^{-1}$, $\\det(A+I)$ hoặc giá trị riêng (bẫy chia trực tiếp cho ma trận hoặc suy từ $A^2=A$ ra $A=I,O$ mà quên trường hợp suy biến).',
              '- BẪY KINH ĐIỂN THEO 6 CHƯƠNG MATH160 (TÍCH HỢP VÀO PHƯƠNG ÁN NHIỄU):',
              '  * Ánh xạ & Phép thế: Ngược thứ tự $g \\circ f$, nhân phép thế từ trái sang phải, đếm thiếu nghịch thế làm sai dấu $\\text{sgn}(\\sigma)$.',
              '  * Ma trận, Định thức & Nghịch đảo: Nhầm vị trí nhân $AX = B \\Rightarrow X = BA^{-1}$, nhầm $(AB)^T = A^T B^T$, quên $k^n$ trong $\\det(kA) = k^n \\det(A)$, quên chuyển vị $A_{ji}$ khi lấy phần tử $(i,j)$ của $A^{-1}$.',
              '  * Hạng & Hệ PTTT: Nhầm $r(AB) \\le \\min\\{r(A), r(B)\\}$ thành dấu bằng; tưởng $\\det(A) = 0$ luôn vô nghiệm thay vì có thể vô số nghiệm.',
              '  * Trị riêng, VTR & Chéo hóa: Chọn $\\vec{0}$ làm VTR, xếp lệch thứ tự cột $P$ và $D$, nhầm $D = P^{-1}AP$ với $PAP^{-1}$.',
              '- DẠNG BÀI CHUẨN THEO ĐỀ CƯƠNG BÀI TẬP MATH160 (LƯU Ý PHỦ ĐỀU & GIẢI TAY 1–2 PHÚT):',
              '  * Hệ PTTT & Không gian nghiệm: Hệ thuần nhất tìm hệ nghiệm cơ sở / số chiều không gian nghiệm; tìm tham số $m, a$ để hệ có nghiệm duy nhất, vô nghiệm, vô số nghiệm, hoặc hệ thuần nhất có nghiệm không tầm thường.',
              '  * Phương trình ma trận & Khả nghịch: Giải phương trình ma trận $AX = B$, $XA = B$, $AXC = I_3$; tìm tham số $k$ để ma trận khả nghịch.',
              '  * Tham số GTR–VTR & Chéo hóa – Lũy thừa: Tìm $m$ để $X = (1; m)^T$ là vectơ riêng; tìm $m$ để $\\lambda$ cho trước là giá trị riêng; chéo hóa $P^{-1}CP = D$ và tính lũy thừa $A^n$ ($A^{10}, A^{2026}$) nhờ chéo hóa ($A^n = P D^n P^{-1}$).',
              '- BÀI TOÁN VẬN DỤNG THỰC TẾ (ƯU TIÊN CHO CÂU MỨC "hard" VÀ CÂU "short_answer"):',
              '  * Dạng 1 — Cân bằng phản ứng hóa học bằng hệ PTTT thuần nhất: Cho phương trình phản ứng hóa học (viết bằng `$\\ce{...}$`), yêu cầu xác định hệ số nguyên dương tối giản của một chất hoặc tổng các hệ số cân bằng (số nguyên nhỏ, giải tay nhanh).',
              '  * Dạng 2 — Phân bổ nguồn lực / Sản xuất: Cho cơ sở sản xuất 2–3 loại sản phẩm (A, B, C) từ 2–3 nguyên liệu với định mức và tổng tồn kho, yêu cầu tìm số lượng/số mẻ của một sản phẩm hoặc tổng số mẻ khi dùng hết nguyên liệu (số liệu thiết kế để giải tay ra số nguyên đẹp).',
              '  * Dạng 3 — Chuỗi Markov / Ma trận chuyển dịch thị phần (ứng dụng GTR–VTR): Cho tỉ lệ chuyển dịch giữa 2 trạng thái/hãng A và B qua mỗi kỳ (và trạng thái ban đầu $x_0$ nếu cần), yêu cầu lập ma trận chuyển dịch $P$, tìm trị riêng/vectơ riêng, hoặc tính thị phần cân bằng dài hạn / thị phần sau 1–2 kỳ (nếu là "short_answer" thì đáp số đẹp dạng phần trăm hoặc thập phân ≤ 4 ký tự như `0,6`, `40`, `0,75`).',
              '- CẤU TRÚC 4 PHƯƠNG ÁN NHIỄU ĐẶC TRƯNG: Ưu tiên dùng bộ đối xứng 2 cặp cho câu tham số (VD: `m = 1`, `m = -1`, `m ≠ 1`, `m ≠ -1`) hoặc bộ lũy tiến theo bước giải (kết quả trung gian / quên đổi dấu hoặc chuyển vị / đáp án đúng / sai dấu).',
              '- Trong trường "explanation", trình bày ngắn gọn mẹo biến đổi / cách tính tay nhanh (như khai triển theo dòng/cột nhiều số 0, biến đổi sơ cấp, tính chất định thức...).',
            ]
          : []),
      ];
    case 'english': {
      const hasCustomParts = getEnglishPartsTotal(englishParts) > 0;
      return [
        'ĐẶC THÙ TIẾNG ANH CHUẨN CAMBRIDGE B1 PRELIMINARY (PET) & DESTINATION B1 (BẮT BUỘC):',
        '- Toàn bộ "passage" (nếu có), "content" và 4 "options" viết 100% bằng Tiếng Anh tự nhiên chuẩn CEFR A2–B1 (British/International English). Riêng "explanation" viết bằng Tiếng Việt ngắn gọn, chỉ rõ từ vựng/collocation/cấu trúc ngữ pháp hoặc dẫn chứng trong đoạn văn.',
        '- CHỐNG LỘ ĐÁP ÁN CHÉO GIỮA CÁC PHẦN (BẮT BUỘC): Các câu Vocabulary & Grammar chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG được trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; không để nội dung hay từ khóa giữa các phần gợi ý hoặc làm lộ đáp án chéo cho nhau.',
        ...(hasCustomParts
          ? getEnglishPartsPromptLines(englishParts!)
          : getEnglishFocusLines(englishFocus)),
      ];
    }
    case 'politics_law':
      return [
        isPhilosophyCourse
          ? 'ĐẶC THÙ TRIẾT HỌC MÁC – LÊNIN (PHIS105 — CHUẨN ĐỀ THI HNUE, BẮT BUỘC):'
          : 'ĐẶC THÙ TRIẾT HỌC / LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP BẬC ĐẠI HỌC (BẮT BUỘC):',
        '- Dùng văn phong tiếng Việt học thuật chuẩn giáo trình; bám sát chính xác khái niệm, phạm trù, quy luật (hoặc điều luật / mốc lịch sử nếu thuộc môn Pháp luật/Lịch sử), phần dẫn cô đọng không dài dòng loãng ý, không lạm dụng LaTeX không cần thiết.',
        '- ĐA DẠNG CẤU TRÚC CÂU HỎI: Kết hợp linh hoạt giữa: (1) Hoàn thiện mệnh đề / luận điểm kinh điển; (2) Xác định phát biểu đúng hoặc "chưa chuẩn xác" (tuyệt đối KHÔNG dùng phủ định kép); (3) Sắp xếp thứ tự / tiến trình nhận thức hoặc phát triển (VD: trực quan sinh động -> tư duy trừu tượng -> thực tiễn); (4) Phân tích tình huống & giải mã ngữ liệu vận dụng Triết học (đặc biệt cho câu mức "medium" và "hard").',
        ...(isPhilosophyCourse
          ? [
              '- BẮT BUỘC ĐA DẠNG 3 DẠNG NGỮ LIỆU VẬN DỤNG CHUẨN ĐỀ THI TRIẾT HỌC HNUE (cho câu mức medium / hard):',
              '  1) Ngữ liệu tư tưởng / học thuyết cổ điển: Trích dẫn ngắn gọn luận điểm/học thuyết (VD: học thuyết Âm dương, Ngũ hành, tư tưởng triết học cổ phương Đông/phương Tây) để người học xác định nội dung, nguyên lý hoặc quy luật tương ứng của phép biện chứng duy vật.',
              '  2) Ngữ liệu thơ ca / ca dao / tục ngữ / hình tượng văn học: Đưa 1 đoạn thơ ngắn (kèm dịch nghĩa rõ ràng nếu là thơ Hán-Việt) hoặc câu tục ngữ/hình tượng tự nhiên giàu ẩn dụ để nhận diện nguyên lý, quy luật, cặp phạm trù hoặc lập trường phương pháp luận (Biện chứng khách quan / Siêu hình / Duy tâm...). Chỉ trích nguyên văn câu quen thuộc chắc chắn đúng, hoặc diễn đạt tình huống văn học rõ nghĩa, TUYỆT ĐỐI KHÔNG tự bịa sai tác phẩm kinh điển.',
              '  3) Tình huống thực tiễn sư phạm / chuyển đổi số / sản xuất đời sống: Mô tả tình huống cụ thể (VD: giáo viên ứng dụng AI vào dạy học, nông dân làm vụ mùa theo quy luật tự nhiên, chuyển đổi công nghệ...) và hỏi bài học triết học / nguyên tắc phương pháp luận thể hiện qua tình huống đó (Nguyên tắc toàn diện, Nguyên tắc phát triển, Nguyên tắc lịch sử – cụ thể, Biện chứng khách quan...).',
              '  * RÀNG BUỘC ĐÁP ÁN CÂU NGỮ LIỆU: 4 phương án trả lời phải cùng cấp độ khái niệm triết học (ngắn gọn, ngang tầm trừu tượng, không lộ đáp án); phần "explanation" phải phân tích rõ vì sao chi tiết trong ngữ liệu ánh xạ đúng vào nguyên lý/quy luật đó.',
            ]
          : []),
        '- TRÁNH HỌC VẸT & CHỐNG PHƯƠNG ÁN GỘP: Tránh hỏi học vẹt kiểu "Theo tác giả X ở trang Y...", tuyệt đối KHÔNG dùng phương án "Tất cả đều đúng", "Cả A và B", đảm bảo 4 phương án có ranh giới khái niệm rõ ràng.',
        '- KỸ THUẬT TẠO PHƯƠNG ÁN NHIỄU (DISTRACTORS) SẮC BÉN:',
        '  * Đánh tráo thuật ngữ gần nghĩa/dễ nhầm (thế giới quan ↔ phương pháp luận, tồn tại xã hội ↔ ý thức xã hội, điều kiện ↔ nguyên nhân, cái chung ↔ cái tất nhiên);',
        '  * Đảo ngược vế quan hệ nhân–quả hoặc quan hệ vật chất–ý thức;',
        '  * Dùng đúng hệ từ khóa học thuật (biện chứng, khách quan, thực tiễn, vận động) nhưng ghép sai logic quan hệ;',
        '  * Dùng góc nhìn khoa học thường thức/vật lý hẹp để bẫy tư duy phạm trù triết học khái quát (VD: đồng nhất vật chất với vật thể cụ thể hay vận động với di chuyển cơ học);',
        '  * Bóp méo phạm vi áp dụng một cách tinh tế nhưng vẫn tránh lạm dụng các từ tuyệt đối lộ liễu (luôn luôn, tất cả, duy nhất) để chống đoán mò.',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÂM LÍ HỌC GIÁO DỤC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):',
        '- ĐA DẠNG ĐỦ 3 TẦNG NHẬN THỨC:',
        '  * Nhận biết: Xác định khái niệm/thuật ngữ từ mô tả hiện tượng tâm lí, phân loại/dấu hiệu đặc trưng theo lứa tuổi, tác giả & học thuyết/quy luật phát triển tâm lí (gắn với bản chất quy luật, không hỏi học vẹt kiểu "Theo tác giả X ở trang Y...").',
        '  * Thông hiểu – So sánh: So sánh cặp khái niệm dễ nhầm (động cơ ↔ hứng thú, ghi nhớ máy móc ↔ ghi nhớ có ý nghĩa, nhận thức ↔ tự ý thức), hỏi nguyên nhân – cơ chế biến đổi tâm lí lứa tuổi, và dạng 3 đúng – 1 lệch bản chất ("chưa chính xác / ngoại trừ", tuyệt đối KHÔNG dùng phủ định kép).',
        '  * Vận dụng – Xử lý tình huống sư phạm: Kể tình huống lớp học/gia đình ngắn gọn cô đọng (giữ "passage" cho tình huống dùng chung nhiều câu nếu cần); yêu cầu rút ra kết luận sư phạm từ quy luật tâm lí hoặc chọn cách ứng xử tối ưu/mang tính giáo dục nhất trong 4 cách phản ứng theo định hướng CT GDPT 2018.',
        '- KỸ THUẬT TẠO PHƯƠNG ÁN NHIỄU (DISTRACTORS) ĐẶC THÙ TLHGD:',
        '  * Bẫy bẻ từ khóa vai trò: Đánh tráo mức độ vai trò giữa các yếu tố phát triển nhân cách (VD: "tiền đề vật chất", "vai trò chủ đạo", "quyết định trực tiếp" ↔ "quyết định tuyệt đối", "yếu tố duy nhất");',
        '  * Bẫy 4 phương án đều "có lý": Cả 4 phương án đều nói điều đúng về mặt sư phạm/đạo đức, nhưng chỉ 1 phương án giải quyết đúng trọng tâm câu hỏi đặt ra;',
        '  * Bẫy lệch lứa tuổi / thiếu ý: Dùng đặc điểm đúng ở lứa tuổi khác (VD: đặc điểm THCS gán cho THPT) hoặc chỉ đúng một phần khái niệm làm phương án nhiễu; đảm bảo 4 phương án có ranh giới khái niệm rõ ràng.',
        '- Với câu hỏi xác định khái niệm, quy luật, đặc điểm, nguyên tắc hoặc kĩ năng: 4 phương án chỉ nêu ngắn gọn tên khái niệm/kĩ năng ngang tầm trừu tượng với 3 phương án nhiễu; CẤM TUYỆT ĐỐI chêm chú thích, định nghĩa hay liên hệ trong ngoặc đơn (...) hoặc vế phụ vào riêng đáp án đúng.',
        '- TUYỆT ĐỐI KHÔNG hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (VD: cỡ mẫu khảo sát "615 học sinh...", tên địa phương khảo sát hay tỉ lệ % điều tra cục bộ); chỉ khai thác bản chất tâm lí, quy luật, nguyên tắc, kĩ năng và vận dụng sư phạm.',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ HỌC PHẦN "${courseLabel}":`,
        '- Giữ đúng văn phong, hệ khái niệm và kiến thức chuẩn của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ/thuật ngữ của môn Hóa học nếu đề không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật; hỗ trợ trường "passage" cho nhóm câu hỏi dùng chung đoạn văn bản/tình huống.',
      ];
  }
}

export function resolveQuizFormatCounts(params: {
  quizFormat?: QuizFormat;
  questionCount?: number;
  mcqCount?: number;
  trueFalseCount?: number;
  shortAnswerCount?: number;
  multiSelectCount?: number;
  dropdownMatchCount?: number;
  isEnglish?: boolean;
}): {
  format: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  multiSelectCount: number;
  dropdownMatchCount: number;
  totalCount: number;
} {
  const totalFallback = Math.max(1, Math.round(Number(params.questionCount) || 10));
  if (params.isEnglish || !params.quizFormat || params.quizFormat === 'mcq_only') {
    return {
      format: 'mcq_only',
      mcqCount: totalFallback,
      trueFalseCount: 0,
      shortAnswerCount: 0,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: totalFallback,
    };
  }
  if (params.quizFormat === 'true_false_only') {
    const tf = Math.max(1, Math.round(Number(params.trueFalseCount ?? totalFallback) || 4));
    return {
      format: 'true_false_only',
      mcqCount: 0,
      trueFalseCount: tf,
      shortAnswerCount: 0,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: tf,
    };
  }
  if (params.quizFormat === 'short_answer_only') {
    const sa = Math.max(1, Math.round(Number(params.shortAnswerCount ?? totalFallback) || 6));
    return {
      format: 'short_answer_only',
      mcqCount: 0,
      trueFalseCount: 0,
      shortAnswerCount: sa,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: sa,
    };
  }
  let mcq = Math.max(0, Math.round(Number(params.mcqCount ?? 12)));
  let tf = Math.max(0, Math.round(Number(params.trueFalseCount ?? 2)));
  const sa = Math.max(0, Math.round(Number(params.shortAnswerCount ?? 0)));
  const ms = Math.max(0, Math.round(Number(params.multiSelectCount ?? 0)));
  const dm = Math.max(0, Math.round(Number(params.dropdownMatchCount ?? 0)));
  if (!Number.isFinite(mcq)) mcq = 0;
  if (!Number.isFinite(tf)) tf = 0;
  const safeSa = Number.isFinite(sa) ? sa : 0;
  const safeMs = Number.isFinite(ms) ? ms : 0;
  const safeDm = Number.isFinite(dm) ? dm : 0;
  if (mcq + tf + safeSa + safeMs + safeDm <= 0) {
    return {
      format: 'mixed_gdpt_2025',
      mcqCount: 12,
      trueFalseCount: 2,
      shortAnswerCount: 0,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: 14,
    };
  }
  return {
    format: 'mixed_gdpt_2025',
    mcqCount: mcq,
    trueFalseCount: tf,
    shortAnswerCount: safeSa,
    multiSelectCount: safeMs,
    dropdownMatchCount: safeDm,
    totalCount: mcq + tf + safeSa + safeMs + safeDm,
  };
}

function resolveTrueFalseSubSpec(
  isEducationPsych: boolean,
  rawSubOption?: TrueFalseSubItemOption,
): {
  isVariable: boolean;
  fixedCount: number | null;
  rangeText: string;
} {
  if (!isEducationPsych) {
    return { isVariable: false, fixedCount: 4, rangeText: '4 ý (a, b, c, d)' };
  }
  if (typeof rawSubOption === 'number' && rawSubOption >= 4 && rawSubOption <= 10) {
    const n = Math.round(rawSubOption);
    return {
      isVariable: n !== 4,
      fixedCount: n,
      rangeText: `${n} ý (a–${getTrueFalseSubLabel(n - 1)})`,
    };
  }
  return {
    isVariable: true,
    fixedCount: null,
    rangeText: '4–10 ý (a–j)',
  };
}

function getTrueFalseGdptRules(opts?: {
  isEducationPsych?: boolean;
  tfSubItemCount?: TrueFalseSubItemOption;
  tfQuestionCount?: number;
  hasHardQuestions?: boolean;
}): string[] {
  const isPsych = Boolean(opts?.isEducationPsych);
  const spec = resolveTrueFalseSubSpec(isPsych, opts?.tfSubItemCount);
  const tfCount = opts?.tfQuestionCount ?? 1;
  const hasHard = opts?.hasHardQuestions ?? true;

  if (!isPsych) {
    return [
      'QUY TẮC CÂU ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025):',
      '- Gán "question_type": "true_false", "correct_index": 0; "content" nêu 1 ngữ cảnh chung (ngữ liệu dài đặt vào "passage"); "options" gồm đúng 4 mệnh đề khẳng định độc lập.',
      `- Tăng dần tư duy: a) Nhận biết -> b) Thông hiểu -> c) Vận dụng -> d) ${hasHard ? 'Vận dụng cao' : 'Vận dụng vừa / Tổng hợp'}.`,
      '- "tf_answers" gồm 4 boolean khớp 1-1; phân bố đa dạng (2Đ-2S, 3Đ-1S, 1Đ-3S, tránh lặp 1 mẫu cố định); "explanation" giải thích đủ 4 dòng a)–d).',
    ];
  }

  const countInstruction = spec.fixedCount
    ? `${spec.fixedCount} mệnh đề khẳng định độc lập (a–${getTrueFalseSubLabel(spec.fixedCount - 1)})`
    : '4–10 mệnh đề khẳng định độc lập (biến thiên K trong [4, 10])';

  const tfDiversityRule =
    !spec.fixedCount && tfCount > 1
      ? '- Phân bổ đa dạng số lượng ý K (4–10) giữa các câu, KHÔNG ra tất cả các câu cùng số ý.'
      : '';

  const tfAnswersRule = spec.fixedCount
    ? `- "tf_answers" có đúng ${spec.fixedCount} boolean khớp 1-1 với "options"; phân bố đa dạng (2Đ-2S, 3Đ-1S, 1Đ-3S...).`
    : '- "tf_answers" có độ dài đúng bằng số phần tử trong "options" (4–10), khớp 1-1; phân bố đa dạng.';

  const tfExplanationRule = spec.fixedCount
    ? `- "explanation" giải thích đủ ${spec.fixedCount} dòng a)–${getTrueFalseSubLabel(spec.fixedCount - 1)}).`
    : '- "explanation" giải thích đủ K dòng từ a) đến hết K ý.';

  return [
    `QUY TẮC CÂU ĐÚNG / SAI (${spec.rangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE):`,
    '- Gán "question_type": "true_false", "correct_index": 0; "content" nêu 1 bối cảnh chung (ngữ liệu dài đặt vào "passage").',
    tfCount > 1
      ? '- Kết hợp cả tình huống sư phạm thực tế và nhận định lý thuyết cốt lõi (bẫy cặp từ khóa bản chất: lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể...).'
      : '- Có thể dùng tình huống sư phạm thực tế hoặc nhận định lý thuyết cốt lõi (bẫy cặp từ khóa bản chất: lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể...).',
    `- "options" chứa ${countInstruction}.`,
    tfDiversityRule,
    tfAnswersRule,
    tfExplanationRule,
  ].filter(Boolean);
}

function getShortAnswerGdptRules(isMatrixCourse: boolean, shortCount = 1): string[] {
  return [
    'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026, BẮT BUỘC):',
    '- Gán "question_type": "short_answer", "options": [], "correct_index": 0.',
    '- Trường "short_answers" là mảng chứa đáp số chuẩn duy nhất ở phần tử đầu tiên (VD: ["0,5"], ["-1,5"], ["12,4"], ["2025"]).',
    '- Đáp số trong "short_answers" BẮT BUỘC là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN gọn TỐI ĐA 4 KÝ TỰ (tính cả dấu "-" và dấu ","; viết kiểu Việt Nam dùng dấu ","; TUYỆT ĐỐI KHÔNG ghi phân số a/b, căn thức, π/e, chữ cái hay đơn vị).',
    '- Nếu kết quả lí thuyết là phân số vô hạn, căn thức hoặc số mũ quá lớn/quá nhỏ (10^{-18}, 10^{-34}...), đề bài ("content") BẮT BUỘC ghi rõ hằng số vật lý cần dùng, đơn vị quy đổi hoặc đặt dạng $a \\times 10^{-n}$ (yêu cầu tìm $a$), kèm quy cách làm tròn (VD: "làm tròn đến hàng phần mười/phần trăm") sao cho đáp số cuối ≤ 4 ký tự.',
    shortCount > 1
      ? '- KHÓA TRẦN DẠNG ĐẾM MỆNH ĐỀ: Tối đa 1–2 câu dạng đếm mệnh đề đúng (4–6 phát biểu (1)–(6), đáp số nguyên); phần lớn còn lại ưu tiên bài toán định lượng tính toán.'
      : '- Có thể dùng bài toán tính toán định lượng hoặc câu đếm số lượng mệnh đề đúng (đáp số nguyên).',
    '- Trong "explanation", trình bày từng bước giải trước khi chốt "short_answers" và chỉ làm tròn ở bước cuối cùng.',
    ...(isMatrixCourse
      ? [
          '- ĐẶC BIỆT (MÔN MA TRẬN KHÔNG MÁY TÍNH): mọi phép tính trong câu trả lời ngắn BẮT BUỘC tính được bằng tay gọn nhẹ ra số nguyên hoặc số thập phân đơn giản (như -1,5; 0,5; 2,5; 12).',
        ]
      : []),
  ];
}

function buildLanguagePromptSection(language?: QuizLanguage, profile?: PromptProfile): string[] {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ BỘ ĐỀ — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):',
      '- Toàn bộ "passage", "content", "options" và cả "explanation" đều viết 100% bằng Tiếng Anh học thuật rõ ràng, súc tích (không trộn tiếng Việt).',
    ];
  }
  return [
    'NGÔN NGỮ BỘ ĐỀ — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):',
    '- Viết TOÀN BỘ nội dung câu dẫn ("content"), các phương án trả lời ("options"), đoạn văn/tình huống ("passage" nếu có) và các mệnh đề Đúng/Sai bằng Tiếng Anh học thuật chuẩn chuyên ngành của học phần này.',
    '- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán học/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); TUYỆT ĐỐI KHÔNG dịch word-by-word gượng gạo từ tiếng Việt.',
    '- Trường "explanation": viết ngắn gọn, rõ ràng, súc tích bằng Tiếng Anh học thuật (vẫn giữ nguyên cấu trúc JSON, quy tắc chống nhiễu và công thức LaTeX/KaTeX như $\\ce{...}$ hoặc $...$).',
  ];
}

function buildPurposePromptSection(purpose?: QuizPurpose): string[] {
  if (purpose === 'learn_new') {
    return [
      'CHẾ ĐỘ BỘ ĐỀ — HỌC BÀI MỚI (DẪN DẮT TIẾP THU KIẾN THỨC, BẮT BUỘC TUÂN THỦ):',
      '- Thứ tự câu hỏi: BẮT BUỘC sắp xếp tuyến tính theo đúng tiến trình bài học: Khái niệm / Định nghĩa nền -> Bản chất / Đặc điểm / Cơ chế -> Ví dụ minh họa cụ thể -> So sánh phân biệt ý dễ nhầm.',
      '- Phong cách câu hỏi: Hỏi trực diện vào trọng tâm cốt lõi, giúp người mới đọc tài liệu hiểu bản chất; hạn chế tối đa bẫy chữ nghĩa đánh đố tiểu tiết hay câu đếm số lượng mệnh đề quá lắt léo gây nản.',
      '- Phong cách "explanation" (Gia sư giảng bài): Viết rõ ràng, dễ hiểu như đang giảng lại bài mới (nêu khái niệm cốt lõi + giải thích vì sao đáp án đúng, vì sao các ý kia dễ nhầm + mẹo nhớ nhanh nếu có).',
    ];
  }
  return [
    'CHẾ ĐỘ BỘ ĐỀ — KIỂM TRA (ĐỀ THI THỰC CHIẾN, BẮT BUỘC TUÂN THỦ):',
    '- Thứ tự & Neo quota độ khó: Có thể sinh theo khối thứ tự ("easy" trước -> "medium" -> "hard") để giữ chính xác tuyệt đối số lượng câu từng mức độ; hệ thống sẽ tự trộn khi thi, nên các câu BẮT BUỘC phải độc lập hoàn toàn (không gợi ý hay làm lộ đáp án cho nhau).',
    '- Phong cách câu hỏi: Áp dụng đầy đủ kỹ thuật bẫy thi cử (đánh tráo thuật ngữ gần nghĩa, câu đếm số lượng 4–6 nhận định, tình huống vận dụng / biện luận ngược); giới hạn câu phủ định tối đa ~15–20% đề và viết hoa rõ từ phủ định (KHÔNG đúng, CHƯA chính xác).',
    '- Phong cách "explanation" (Đáp án chấm thi): Câu lý thuyết giữ gọn 1–2 câu chỉ thẳng căn cứ đúng/sai; câu tính toán định lượng hoặc câu nhiều nhận định (4–6 ý) viết 2–4 câu nêu ngắn gọn công thức trung gian hoặc kết luận đúng–sai từng ý trước khi chốt "correct_index".',
  ];
}

export function buildTopicDirectiveSection(
  topic: string,
  task: 'quiz' | 'study_note' = 'quiz',
): string[] {
  const clean = topic.trim();
  if (!clean) return [];

  if (task === 'study_note') {
    return [
      `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1 — TÔN TRỌNG TUYỆT ĐỐI): "${clean}".`,
      '- Toàn bộ bản tóm tắt phải xoay quanh trực tiếp chủ đề/phạm vi trên (chiếm 90%–99% dung lượng), phản ánh đúng tinh thần và yêu cầu riêng của tác giả thay vì dàn trải chung chung.',
      '- Nếu tác giả chỉ định rõ chỉ tập trung lý thuyết/khái niệm hoặc chỉ tập trung công thức/bài tập/dạng toán, hãy bám sát 99% theo đúng định hướng đó.',
    ];
  }

  return [
    `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ CHO TOÀN BỘ ĐỀ (ƯU TIÊN SỐ 1 — GHI ĐÈ MỌI TỶ LỆ MẶC ĐỊNH NẾU XUNG ĐỘT): "${clean}".`,
    '- Hãy xem dòng chỉ thị trên là kim chỉ nam thể hiện ý đồ riêng của người ra đề và tôn trọng tính chủ thể đặc sắc đó một cách linh hoạt, không rập khuôn cứng nhắc theo khuôn mẫu chung:',
    '  1) Về phạm vi kiến thức/chương/mục: Nếu tác giả nêu rõ chương, phần, hoặc mảng kiến thức cụ thể, tối thiểu 90%–95% số câu hỏi trong đề PHẢI tập trung xoáy sâu vào đúng phạm vi đó (chỉ mượn kiến thức nền ngoài phạm vi khi thật sự cần làm cầu nối logic).',
    '  2) Về thiên hướng Lý thuyết vs. Bài tập/Tính toán: Nếu chỉ thị nhấn mạnh chỉ tập trung lý thuyết/bản chất/khái niệm -> ~99% số câu phải là lý thuyết, phân tích bản chất (không tự ý chèn bài tập tính toán dài dòng; nếu có con số thì chỉ dùng để minh họa khái niệm lý thuyết). Ngược lại, nếu chỉ thị nhấn mạnh chỉ tập trung bài tập/tính toán/áp dụng thực tế -> ~99% số câu phải là bài tập vận dụng, tính toán, xử lý tình huống (rất ít hoặc gần như không có câu hỏi định nghĩa suông).',
    '  3) Về sắc thái/yêu cầu đặc thù khác (ví dụ: bẫy hay nhầm, so sánh đối chiếu, gắn thực tiễn sư phạm/nghề nghiệp...): Bám sát tinh thần đó xuyên suốt toàn đề để tạo ra bộ đề đúng \'chất\' mà tác giả mong muốn.',
  ];
}

export function buildQuizSystemInstruction(params: GenerateQuizParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length) ||
    Boolean(params.fileBase64);

  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const profile = detectPromptProfile(courseLabel, params.topic, params);
  const isMatrixCourse = isMatrixCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isStatisticsCourse = isStatisticsCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isEducationPsych = isEducationPsychCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isPhilosophyCourse = isPhilosophyCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const tfSubSpec = resolveTrueFalseSubSpec(isEducationPsych, params.tfSubItemCount);
  const sanitizedParts = sanitizeEnglishParts(params.englishParts);
  const partsTotal = getEnglishPartsTotal(sanitizedParts);
  const resolvedFormat = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });
  const effectiveCount =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolvedFormat.totalCount;
  const difficultyDist = resolveDifficultyDistribution(
    params.difficulty,
    effectiveCount,
    params.customDifficultyRatios,
  );
  const hasHardQuestions = difficultyDist.hardCount > 0;
  const englishBreakdown =
    profile === 'english' && partsTotal > 0 ? buildEnglishPartsSummary(sanitizedParts) : '';

  const educationPsychMcqDistributionRule =
    isEducationPsych && resolvedFormat.mcqCount > 0
      ? [
          '- ĐA DẠNG DẠNG CÂU PHẦN I TLGD HNUE (BẮT BUỘC):',
          '  * Bổ sung dạng CÂU TRÍCH DẪN PHÁT BIỂU / QUAN ĐIỂM KINH ĐIỂN (VD: câu nói nổi tiếng của J. Watson, J. Piaget, L.X. Vưgotxki, "Trẻ em không phải người lớn thu nhỏ lại"...) yêu cầu xác định trường phái/học thuyết tâm lí hoặc chỉ ra hạt nhân hợp lí / sai lầm trong quan điểm đó.',
          '  * Kết hợp hài hòa CÂU HỎI NGẮN GỌN TRỰC DIỆN ("Đặc điểm nào không...", "Vì sao...", "Phản ánh đầy đủ nhất...", "Quy luật nào...") với CÂU HỎI TÌNH HUỐNG SƯ PHẠM thực tế; giữ văn phong súc tích, đúng thuật ngữ giáo trình HNUE.',
          ...(resolvedFormat.mcqCount >= 60
            ? (() => {
                const theoryCount = Math.round(resolvedFormat.mcqCount * 0.625);
                const scenarioCount = resolvedFormat.mcqCount - theoryCount;
                return [
                  `- PHÂN BỔ NỘI DUNG PHẦN I TLGD (BẮT BUỘC): Trong ${resolvedFormat.mcqCount} câu 4 lựa chọn, phân bổ rõ ~60–65% câu hỏi lý thuyết (khoảng ${theoryCount} câu gồm câu trực diện và câu trích dẫn quan điểm kinh điển) và ~35–40% câu hỏi tình huống sư phạm (khoảng ${scenarioCount} câu tình huống thực tế trên lớp học, xử lí tâm lí học sinh & giao tiếp sư phạm).`,
                ];
              })()
            : []),
        ]
      : [];

  const educationPsychSixtyEightTfNote =
    isEducationPsych &&
    resolvedFormat.format === 'mixed_gdpt_2025' &&
    resolvedFormat.mcqCount >= 60 &&
    tfSubSpec.fixedCount === 4
      ? [
          `- GHI CHÚ THANG ĐIỂM TLGD: Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai chuẩn 4 ý (a, b, c, d), mỗi ý chấm tuyến tính đều nhau (với cấu trúc 64 câu ABCD + 4 câu Đ/S 4 ý thì mỗi ý Đúng/Sai và mỗi câu MCQ đều tương đương 0,125 điểm).`,
        ]
      : [];

  const hasCalculationFocus =
    profile === 'chemistry' || profile === 'math_it' || profile === 'general';

  const mcqRules =
    profile === 'english'
      ? [
          'QUY TẮC CỐT LÕI CHỐNG ĐOÁN MÒ & CHUẨN ĐỀ TIẾNG ANH (BẮT BUỘC):',
          '- Cả 4 options phải có độ dài, từ loại và cấu trúc ngữ pháp tương đương nhau (chênh lệch ≤ 20–30%).',
          '- KHÔNG chêm chú thích, định nghĩa, dịch nghĩa trong ngoặc đơn (...) vào riêng đáp án đúng; đẩy 100% giải thích xuống "explanation".',
          '- CẤM phương án gộp ("All of the above", "None of the above", "Both A and B").',
          '- CẤM BẪY "TỪ TUYỆT ĐỐI" LÀM LỘ ĐÁP ÁN SAI (BẮT BUỘC): Tránh dùng các từ lộ liễu để tạo phương án sai: only, never, always, every, completely, solely, exclusively, merely (và chỉ, chỉ có, chỉ khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối). KHÔNG thêm từ tuyệt đối để biến câu đúng thành sai; cả 4 options phải có giọng điệu trung tính, cân xứng ngang nhau. Tự kiểm tra: nếu người không học bài chỉ cần lọc bỏ phương án chứa only/never/always/chỉ/không bao giờ đã đoán trúng đáp án → phải viết lại ngay phương án nhiễu đó.',
          '- CÂN BẰNG SẮC THÁI TÍCH CỰC / TIÊU CỰC (CHỐNG ĐOÁN MÒ CẢM TÍNH): Tuyệt đối KHÔNG để đáp án đúng đứng lẻ loi 1 sắc thái đối lập với cả 3 phương án nhiễu (VD: 3 phương án nhiễu giọng tiêu cực/phê phán còn 1 mình đáp án đúng giọng tích cực/ngợi ca, hoặc ngược lại). Bắt buộc thiết kế 4 phương án theo 1 trong các cấu trúc cân bằng: (a) 4/4 cùng sắc thái tích cực (hoặc 4/4 cùng sắc thái tiêu cực); (b) 2 tích cực – 2 tiêu cực; hoặc (c) 3 cùng sắc thái – 1 khác sắc thái nhưng đáp án đúng nằm trong nhóm 3 câu cùng sắc thái.',
          '- KHÔNG copy nguyên văn cụm từ khóa trong câu dẫn/đoạn văn vào riêng đáp án đúng; diễn đạt lại (paraphrase) tương đương ở trình độ B1.',
          '- Tránh lặp cùng 1 vị trí "correct_index" nhiều câu liên tiếp; trình bày câu nhiều ý bằng \\n\\n tách câu dẫn và \\n cho từng ý.',
        ]
      : [
          ...(resolvedFormat.mcqCount > 0
            ? [
                'QUY TẮC CỐT LÕI CHO CÂU 4 LỰA CHỌN ("question_type": "mcq"):',
                '- Cả 4 phương án A, B, C, D tương đương về độ dài, văn phong và mức độ trừu tượng (chênh lệch ≤ 20–30%; ngoại trừ câu đếm số lượng hoặc tổ hợp ý).',
                '- KHÔNG chêm giải thích, định nghĩa hay ví dụ trong ngoặc đơn (...) vào riêng đáp án đúng; đẩy 100% diễn giải xuống "explanation".',
                '- CẤM phương án gộp ("Tất cả đều đúng", "Cả A và B đều đúng"); không copy từ khóa câu dẫn vào riêng đáp án đúng.',
                `- CẤM BẪY "TỪ TUYỆT ĐỐI" LÀM LỘ ĐÁP ÁN SAI (BẮT BUỘC): Tránh dùng các từ lộ liễu để tạo phương án sai: chỉ, chỉ có, chỉ khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối (và tiếng Anh: only, never, always, every, completely, solely, exclusively, merely). TUYỆT ĐỐI KHÔNG dùng chiêu thêm chữ "chỉ", "luôn luôn", "không bao giờ"... để biến một phát biểu đúng thành phương án sai; cả 4 phương án A, B, C, D phải giữ giọng điệu học thuật trung tính, cân xứng ngang nhau và phương án nhiễu chỉ sai do nhầm cơ chế, ngược chiều nhân–quả, sai điều kiện áp dụng hoặc đánh tráo khái niệm/thuật ngữ.${profile === 'math_it' || profile === 'chemistry' ? ' (Ngoại lệ duy nhất: từ đó thuộc nguyên văn định nghĩa/định lý chuẩn xác của môn Toán/Lý/Hóa).' : ''} Tự kiểm tra: nếu người không học bài chỉ cần lọc bỏ phương án có từ "chỉ / không bao giờ / hoàn toàn / only / never" đã đoán trúng đáp án → phải viết lại ngay phương án nhiễu đó.`,
                '- CÂN BẰNG SẮC THÁI TÍCH CỰC / TIÊU CỰC (CHỐNG ĐOÁN MÒ CẢM TÍNH): Tuyệt đối KHÔNG để đáp án đúng đứng lẻ loi 1 sắc thái đối lập với cả 3 phương án nhiễu (VD: 3 câu nhiễu giọng tiêu cực/phê phán còn 1 mình đáp án đúng giọng tích cực/ngợi ca, hoặc ngược lại). Bắt buộc thiết kế 4 phương án theo 1 trong các cấu trúc cân bằng sau: (a) 4/4 cùng sắc thái tích cực (hoặc 4/4 cùng sắc thái tiêu cực); (b) 2 tích cực – 2 tiêu cực; hoặc (c) 3 cùng sắc thái – 1 khác sắc thái nhưng đáp án đúng nằm trong nhóm 3 câu cùng sắc thái.',
                hasCalculationFocus
                  ? '- Câu hỏi ≥ 2 vế ưu tiên phương án đối xứng 2x2; câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án.'
                  : '- Câu hỏi ≥ 2 vế ưu tiên thiết kế 4 phương án đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm).',
                hasHardQuestions || params.purpose !== 'learn_new'
                  ? '- Câu nhiều nhận định (4–6 phát biểu (1)–(6)): ưu tiên chọn tổ hợp ý trộn lẫn số lượng ý (1, 2, 3, 4 ý — CẤM ra 4 phương án cùng số lượng ý kiểu C(4,3)); giới hạn dạng đếm số lượng ("Có bao nhiêu nhận định đúng/sai?") tối đa ~10–15% tổng số câu MCQ và BẮT BUỘC đánh giá rõ từng ý "(1) Đúng/Sai — ... (2) Đúng/Sai — ..." rồi cộng tổng trong "explanation" trước khi chốt "correct_index".'
                  : '',
                '- Với câu nhiều phát biểu (1)–(6) hoặc nhiều công thức, dùng \\n\\n tách câu dẫn, \\n cho mỗi ý và tách câu hỏi chốt xuống cuối.',
                '- Tránh lặp cùng 1 vị trí "correct_index" nhiều câu liên tiếp.',
                ...educationPsychMcqDistributionRule,
              ]
            : []),
          ...(resolvedFormat.trueFalseCount > 0
            ? [
                ...getTrueFalseGdptRules({
                  isEducationPsych,
                  tfSubItemCount: params.tfSubItemCount,
                  tfQuestionCount: resolvedFormat.trueFalseCount,
                  hasHardQuestions,
                }),
                ...educationPsychSixtyEightTfNote,
              ]
            : []),
          ...(resolvedFormat.shortAnswerCount > 0
            ? getShortAnswerGdptRules(isMatrixCourse, resolvedFormat.shortAnswerCount)
            : []),
          ...(resolvedFormat.multiSelectCount > 0
            ? [
                `- QUY TẮC CÂU CHỌN NHIỀU ĐÁP ÁN ĐÚNG ("question_type": "multi_select", ${resolvedFormat.multiSelectCount} câu): Mỗi câu có 4–6 phương án trong "options" và mảng "correct_indices" (gồm 2–4 chỉ số đúng, đánh số từ 0). Các phương án phải cùng loại/cấp độ và tránh trùng lặp ý; chấm đúng khít 100% mới đạt điểm. Phù hợp để hỏi tập hợp tính chất đúng, nhiều nhận định đồng thời đúng, hoặc nhiều nghiệm/giá trị thỏa mãn.`,
              ]
            : []),
          ...(resolvedFormat.dropdownMatchCount > 0
            ? [
                `- QUY TẮC CÂU GHÉP DROPDOWN ("question_type": "dropdown_match", ${resolvedFormat.dropdownMatchCount} câu): Đặt "options": [] và dùng mảng "match_items" gồm 2–5 mục { "label": "...", "choices": ["...", "..."], "answer": "..." } ("answer" phải khớp chính xác 1 phần tử trong "choices"). QUAN TRỌNG: tất cả các mục trong cùng 1 câu "dropdown_match" BẮT BUỘC dùng CHUNG MỘT ngân hàng "choices" giống hệt nhau (4–6 lựa chọn hợp lý, không trùng lặp, gồm đủ đáp án đúng của các mục và phương án nhiễu) để người làm không đoán loại trừ theo từng dòng. ĐƯỢC PHÉP và KHUYẾN KHÍCH viết công thức Toán ($...$) và Hóa học ($\\ce{...}$, VD: $\\ce{^{35}_{17}Cl^-}$, $e/m_e$, $a_{11}$) chuẩn LaTeX ngay trong "label", "choices" và "answer" (không viết ký tự thô kiểu 35_17Cl- hay e_0). Rất phù hợp cho: cân bằng hệ số phương trình hóa học (a =, b =, c =), tìm phần tử ma trận ($a_{11} =$, $a_{12} =$...), điền khuyết thuật ngữ/công thức, hoặc ghép định nghĩa với khái niệm.`,
              ]
            : []),
        ].filter(Boolean);

  const mixedPartDescriptions: string[] = [];
  if (resolvedFormat.mcqCount > 0) {
    mixedPartDescriptions.push(
      `Phần I gồm ${resolvedFormat.mcqCount} câu 4 lựa chọn A, B, C, D ("question_type": "mcq")`,
    );
  }
  if (resolvedFormat.multiSelectCount > 0) {
    mixedPartDescriptions.push(
      `${resolvedFormat.multiSelectCount} câu Chọn nhiều đáp án đúng ("question_type": "multi_select")`,
    );
  }
  if (resolvedFormat.trueFalseCount > 0) {
    mixedPartDescriptions.push(
      `Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai ${tfSubSpec.rangeText} ("question_type": "true_false")`,
    );
  }
  if (resolvedFormat.shortAnswerCount > 0) {
    mixedPartDescriptions.push(
      `Phần III gồm ${resolvedFormat.shortAnswerCount} câu Trả lời ngắn chuẩn số nguyên/thập phân THPT ("question_type": "short_answer")`,
    );
  }
  if (resolvedFormat.dropdownMatchCount > 0) {
    mixedPartDescriptions.push(
      `${resolvedFormat.dropdownMatchCount} câu Ghép nối Dropdown ("question_type": "dropdown_match")`,
    );
  }

  const leadPromptLine =
    profile === 'english'
      ? englishBreakdown
        ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng theo form Cambridge B1 Preliminary PET) gồm: ${englishBreakdown}.`
        : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) theo form Cambridge B1 Preliminary (PET).`
      : resolvedFormat.format === 'true_false_only'
        ? `Hãy biên soạn đúng ${resolvedFormat.trueFalseCount} câu hỏi TRẮC NGHIỆM ĐÚNG / SAI (${
            isEducationPsych
              ? `chuẩn TLGD HNUE, mỗi câu gồm 1 tình huống/ngữ cảnh và ${tfSubSpec.rangeText}`
              : 'chuẩn GDPT 2025, mỗi câu gồm 1 câu dẫn ngữ cảnh và 4 ý độc lập a, b, c, d'
          }) bằng tiếng Việt học thuật chuẩn xác.`
        : resolvedFormat.format === 'short_answer_only'
          ? `Hãy biên soạn đúng ${resolvedFormat.shortAnswerCount} câu hỏi TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — chuẩn GDPT 2025–2026, đáp số là số nguyên hoặc số thập phân tối đa 4 ký tự, không phân số hay đơn vị) bằng tiếng Việt học thuật chuẩn xác.`
          : resolvedFormat.format === 'mixed_gdpt_2025'
            ? `Hãy biên soạn đề thi kết hợp gồm ĐÚNG ${effectiveCount} CÂU theo đúng thứ tự bắt buộc: ${mixedPartDescriptions.join(', ')}.`
            : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng, "question_type": "mcq") bằng tiếng Việt học thuật chuẩn xác.`;

  const courseSchool = params.courseSchool?.trim();
  const isOtherSchool = Boolean(
    courseSchool &&
      courseSchool !== 'Trường Đại học Sư phạm Hà Nội' &&
      courseSchool !== 'Dùng chung / Trường khác',
  );

  const lines = [
    `Bạn là giảng viên đại học giàu kinh nghiệm${
      isOtherSchool ? ` tại ${courseSchool}` : ''
    }, chuyên sâu về học phần: ${courseLabel}.`,
    isOtherSchool
      ? `Bối cảnh đào tạo: Biên soạn theo chương trình và chuẩn đánh giá học phần "${courseLabel}" của ${courseSchool} (không áp đặt quy chuẩn riêng của ĐHSP Hà Nội).`
      : '',
    leadPromptLine,
    ...buildTopicDirectiveSection(params.topic || '', 'quiz'),
    params.batchInstruction ? `PHẠM VI LƯỢT SINH ĐỀ NÀY: ${params.batchInstruction}` : '',
    buildDifficultyPromptLine(params.difficulty, effectiveCount, params.customDifficultyRatios),
    ...buildPurposePromptSection(params.purpose),
    ...buildLanguagePromptSection(params.language, profile),
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU: Tôn trọng phạm vi tài liệu/đề cương đính kèm, KHÔNG tự ý ra thêm các mục đã được tinh giản trong tài liệu; không hỏi cỡ mẫu khảo sát vụn vặt và CẤM cụm tự quy chiếu như "theo tài liệu/bảng trên".'
      : 'NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo giáo trình đại học của học phần và chủ đề trên.',
    `- RÀO CHẮN TRÍCH DẪN, PASSAGE & XỬ LÝ HÌNH VẼ KHI ĐỌC PDF/ẢNH: Chỉ đặt trong ngoặc kép "..." khi chắc chắn nguyên văn từ tài liệu (nếu diễn giải lại ý thì dùng "Theo quan điểm của..."); nếu dùng chung "passage", mỗi câu vẫn phải độc lập hoàn toàn về đáp án (không phụ thuộc kết quả của câu khác khi trộn). CẤM hỏi dựa vào hình bên ngoài không có trong đề; khi tài liệu có hình vẽ/công thức/bảng cần giữ lại trong "content" hoặc "passage", xử lý theo 4 quy tắc bắt buộc sau:`,
    `  1) Bảng dữ kiện / Phổ / Output thống kê: Chuyển thẳng sang Bảng Markdown trong "passage" hoặc "content".`,
    `  2) Công thức cấu tạo Hóa học 2D: Chuyển sang block \`\`\`smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1); TUYỆT ĐỐI KHÔNG tự vẽ phân tử bằng SVG thủ công.`,
    `  3) Sơ đồ tư duy, Lưu đồ quy trình, Dòng thời gian (Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học): Dùng block \`\`\`mermaid (flowchart TD/LR, mindmap, timeline); BẮT BUỘC bọc mọi nhãn tiếng Việt có dấu hoặc ngoặc trong dấu ngoặc kép (VD: A["Khái niệm nền"]) để tránh lỗi parser Mermaid, và escape \\" và \\n đúng chuẩn JSON.`,
    `  4) Biểu đồ số liệu (Thống kê MATH137, Hóa lý) & Đồ thị hàm số (Toán học): Dùng block \`\`\`chart chứa JSON chuẩn: {"type":"bar"|"line"|"pie","title":"...","xLabel":"...","yLabel":"...","labels":["..."],"series":[{"name":"...","values":[1,2]}]} hoặc {"type":"function","title":"...","xDomain":[-5,5],"yDomain":[-5,5],"functions":[{"expr":"x^2 - 2*x","label":"y = x² - 2x"}]} (escape \\" và \\n trong chuỗi JSON).`,
    `  5) Hình học phẳng, Mạch điện, Sơ đồ thí nghiệm Vật lý/Hóa học: Có thể vẽ lại bằng block \`\`\`svg với quy tắc bắt buộc: luôn có viewBox="0 0 360 220" (hoặc tỉ lệ cân đối tương đương, không đặt kích thước px quá lớn); dùng stroke="currentColor" và fill="currentColor" cho nét vẽ và nhãn chữ chính (có thể dùng màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị rõ trên cả Light lẫn Dark/GUTS mode; escape đầy đủ \\" và \\n trong chuỗi JSON để không vỡ JSON.parse() (không dùng <script> hay link ngoài).`,
    `  4) Hình quá phức tạp (ảnh giải phẫu, bản đồ, máy móc, phổ phức tạp không thể vẽ SVG chuẩn): TUYỆT ĐỐI KHÔNG tự bịa SVG xấu — hãy đặt thêm "needs_image": true và "image_hint": "Mô tả ngắn hình cần dán (VD: Cần ảnh đồ thị câu 12 trong PDF)" trong object câu hỏi đó.`,
    '- KHÔNG dùng ví dụ minh họa trong prompt làm câu hỏi thật.',
    '- BẮT BUỘC VỚI MỌI CÂU TOÁN / TÍNH TOÁN (CẢ LÝ THUYẾT CÓ SỐ LIỆU): Phải tự thiết kế ngược từ đáp án đúng và tính nháp kiểm tra xong 100% TRƯỚC khi viết "content"; đảm bảo đề bài trong "content" khớp tuyệt đối từng con số, giả thiết với phép tính trong "explanation" và đáp án cuối cùng.',
    '- CẤM TUYỆT ĐỐI đưa lời độc thoại nội tâm, phân vân hay tự sửa đề vào "explanation" (cấm các cụm kiểu "Ồ khoan", "khoan đã", "Wait", "Let me fix", "sửa đề", "đổi dữ kiện", "thay đổi dữ kiện", "tốt nhất thay...", "kiểm tra lại...", "correct_index"). "explanation" CHỈ ĐƯỢC chứa lời giải cuối cùng sạch sẽ, mạch lạc và khớp 100% với đáp án.',
    ...getProfilePromptSection(
      profile,
      courseLabel,
      params.englishFocus,
      sanitizedParts,
      isMatrixCourse,
      isStatisticsCourse,
      hasHardQuestions,
      params.language,
      isPhilosophyCourse,
    ),
    ...mcqRules,
    'Trả về JSON hợp lệ theo schema được yêu cầu.',
  ];

  return lines.filter(Boolean).join('\n');
}

export interface ConvertRawQuizPromptParams {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  language?: QuizLanguage;
  hasAnswers: boolean;
  explanationMode: 'generate' | 'keep_existing';
}

export function buildConvertRawQuizPrompt(params: ConvertRawQuizPromptParams): string {
  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const language: QuizLanguage = params.language === 'en' ? 'en' : 'vi';
  const profile = detectPromptProfile(courseLabel, '', {
    courseCode: params.courseCode,
    courseCategory: params.courseCategory,
  });
  const isMatrixCourse = isMatrixCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
  });
  const isStatisticsCourse = isStatisticsCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
  });

  const subjectHints: string[] = [];
  if (profile === 'chemistry') {
    subjectHints.push(
      '- MÔN HÓA HỌC: Chuyển toàn bộ công thức hóa học, ion, đồng vị, phương trình phản ứng sang cú pháp mhchem $\\ce{...}$ (hoặc $$\\ce{...}$$ nếu đứng riêng dòng); công thức tính toán/lượng tử viết trong $...$.',
    );
  } else if (profile === 'math_it' || isMatrixCourse || isStatisticsCourse) {
    subjectHints.push(
      '- MÔN TOÁN / THỐNG KÊ / TIN HỌC: Chuyển toàn bộ công thức, phân số, tích phân, ký hiệu xác suất sang LaTeX chuẩn trong $...$ hoặc $$...$$; khi dùng môi trường nhiều dòng (\\begin{pmatrix}, \\begin{bmatrix}, \\begin{cases}...) trong chuỗi JSON, dấu xuống dòng bên trong BẮT BUỘC viết 4 gạch chéo \\\\\\\\ (để sau JSON.parse() còn lại \\\\).',
    );
  } else {
    subjectHints.push(
      '- CÔNG THỨC: Nếu đề gốc có công thức Toán viết bằng $...$, nếu có công thức Hóa học viết bằng $\\ce{...}$.',
    );
  }

  const lines = [
    `VAI TRÒ: Bạn là Chuyên gia số hóa đề thi cho hệ thống HNUE Quiz (Học phần: ${courseLabel}${params.courseCode ? ` — ${params.courseCode}` : ''}, Ngôn ngữ: ${language === 'en' ? 'Tiếng Anh học thuật (EN)' : 'Tiếng Việt (VI)'}).`,
    'NHIỆM VỤ: Chuyển đổi TOÀN BỘ 100% câu hỏi từ đề gốc tôi dán ở cuối thành MỘT mảng JSON hợp lệ duy nhất ([ ... ]).',
    '',
    'NGUYÊN TẮC BẮT BUỘC:',
    '- TUYỆT ĐỐI KHÔNG chào hỏi, KHÔNG bình luận, KHÔNG giải thích ngoài JSON; chỉ trả về duy nhất 1 JSON array hợp lệ (có thể bọc trong ```json ... ```).',
    '- KHÔNG cắt bớt câu, KHÔNG gộp câu, KHÔNG tự bịa thêm câu hỏi mới ngoài đề gốc.',
    '- BẢO TOÀN NỘI DUNG GỐC: Giữ nguyên ý nghĩa, dữ kiện, số liệu, hình vẽ/bảng biểu (nếu có đoạn văn/ngữ liệu dùng chung nhiều câu, đưa vào trường "passage" giống hệt nhau cho các câu trong nhóm) và đúng thứ tự các câu từ đề gốc.',
    '- LÀM SẠCH TIỀN TỐ THỪA: Tự động lược bỏ các tiền tố đánh số ở đầu khi đưa vào JSON như "Câu 1.", "Câu 1:", "Bài 1:", "Question 1.", và lược bỏ "A.", "B.", "C.", "D.", "a)", "b)", "c)", "d)" ở đầu các phần tử trong "options".',
    params.hasAnswers
      ? '- TRẠNG THÁI ĐÁP ÁN (ĐÃ CÓ SẴN): Đối chiếu chính xác đáp án đã đánh dấu trong đề gốc (*, in đậm, gạch chân, hoặc bảng đáp án cuối đề) để điền đúng "correct_index" / "correct_indices" / "tf_answers" / "short_answers" / "match_items[].answer". KHÔNG tự ý sửa đáp án gốc.'
      : '- TRẠNG THÁI ĐÁP ÁN (CHƯA CÓ ĐÁP ÁN): Đề gốc chưa kèm đáp án. Hãy tự giải cẩn thận từng câu và chốt chính xác tuyệt đối "correct_index" / "correct_indices" / "tf_answers" / "short_answers" / "match_items[].answer".',
    params.explanationMode === 'generate'
      ? `- GIẢI THÍCH ("explanation"): Tự viết giải thích ngắn gọn, rõ ý bằng ${language === 'en' ? 'Tiếng Anh học thuật' : 'Tiếng Việt'} (viết "explanation" trước khi chốt đáp án để đảm bảo khớp 100%; nếu đề gốc đã có lời giải thì giữ và tinh gọn lại).`
      : '- GIẢI THÍCH ("explanation"): CHỈ giữ lại lời giải thích đã có sẵn trong đề gốc; nếu câu nào không có lời giải thì để "explanation": "".',
    ...subjectHints,
    '- CHUẨN ESCAPE JSON: Trong chuỗi JSON, MỌI dấu gạch chéo ngược của LaTeX (\\\\frac, \\\\ce, \\\\text, \\\\nu, \\\\rightarrow, \\\\beta, \\\\alpha, \\\\sigma, \\\\{, \\\\}...) đều BẮT BUỘC escape thành \\\\ (2 gạch chéo) và xuống dòng trong chuỗi dùng \\n (KHÔNG xuống dòng vật lý bên trong chuỗi JSON) để JSON.parse() chạy sạch không lỗi.',
    '',
    'TỰ ĐỘNG PHÂN LOẠI ĐỦ 5 DẠNG CÂU HỎI CHUẨN (SCHEMA MẪU):',
    '1) Trắc nghiệm 4 lựa chọn ("question_type": "mcq"):',
    '   {"question_type":"mcq","passage":"","content":"...","options":["...","...","...","..."],"explanation":"...","correct_index":0,"difficulty":"medium"}',
    '2) Chọn nhiều đáp án đúng ("question_type": "multi_select" — khi đề yêu cầu chọn nhiều đáp án / từ 2 đáp án đúng trở lên trong 4–6 phương án):',
    '   {"question_type":"multi_select","passage":"","content":"...","options":["...","...","...","..."],"explanation":"...","correct_indices":[0,2],"difficulty":"medium"}',
    '3) Đúng / Sai nhiều ý ("question_type": "true_false" — 4 đến 10 mệnh đề a, b, c...):',
    '   {"question_type":"true_false","passage":"","content":"...","options":["Mệnh đề 1","Mệnh đề 2","Mệnh đề 3","Mệnh đề 4"],"explanation":"...","tf_answers":[true,false,true,false],"correct_index":0,"difficulty":"medium"}',
    `4) Trả lời ngắn / Điền số ("question_type": "short_answer" — đáp số gọn tối đa 4 ký tự, ${language === 'en' ? 'dùng dấu chấm thập phân VD "1.5"' : 'dùng dấu phẩy thập phân VD "1,5"'}):`,
    `   {"question_type":"short_answer","passage":"","content":"...","options":[],"explanation":"...","short_answers":["${language === 'en' ? '1.5' : '1,5'}"],"correct_index":0,"difficulty":"medium"}`,
    '5) Ghép nối / Dropdown ("question_type": "dropdown_match" — các ý con trong cùng 1 câu BẮT BUỘC dùng CHUNG MỘT ngân hàng "choices" giống hệt nhau):',
    '   {"question_type":"dropdown_match","passage":"","content":"...","options":[],"explanation":"...","match_items":[{"label":"Ý a","choices":["Lựa chọn 1","Lựa chọn 2","Lựa chọn 3"],"answer":"Lựa chọn 1"},{"label":"Ý b","choices":["Lựa chọn 1","Lựa chọn 2","Lựa chọn 3"],"answer":"Lựa chọn 2"}],"correct_index":0,"difficulty":"medium"}',
    '',
    '=== DÁN TOÀN BỘ NỘI DUNG ĐỀ CÓ SẴN VÀO ĐÂY ===',
  ];

  return lines.join('\n');
}

export function buildCopyPastePrompt(params: GenerateQuizParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const profile = detectPromptProfile(params.courseName, params.topic, params);
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';

  const latexEscapeWarning =
    '- CHUẨN ESCAPE JSON: Trong chuỗi JSON, MỌI dấu gạch chéo ngược của LaTeX (\\\\frac, \\\\sigma, \\\\alpha, \\\\chi, \\\\,, \\\\{, \\\\}, \\\\text, \\\\rightarrow...) đều BẮT BUỘC escape thành \\\\ để hợp lệ JSON.parse().';

  const matrixJsonRule =
    profile === 'math_it' || profile === 'chemistry'
      ? '\n- MA TRẬN & HỆ PHƯƠNG TRÌNH NHIỀU DÒNG: Khi dùng \\\\begin{pmatrix}...\\\\end{pmatrix}, \\\\begin{bmatrix}...\\\\end{bmatrix}, \\\\begin{cases}...\\\\end{cases}, dấu xuống dòng bên trong BẮT BUỘC viết 4 gạch chéo \\\\\\\\ (để sau JSON.parse() còn lại \\\\) và KHÔNG xuống dòng vật lý bên trong chuỗi JSON.'
      : '';

  const latexRule =
    profile === 'chemistry'
      ? `${latexEscapeWarning}${matrixJsonRule}\n- VD Hóa học: "$\\\\ce{H2SO4}$", "$$\\\\Delta G^\\\\circ = \\\\Delta H^\\\\circ - T\\\\Delta S^\\\\circ$$", "\\\\frac{a}{b}".`
      : profile === 'math_it'
        ? `${latexEscapeWarning}${matrixJsonRule}\n- VD Toán/Thống kê: "\\\\frac{a}{b}", "\\\\begin{pmatrix}1 & 0 \\\\\\\\ 0 & 1\\\\end{pmatrix}", "\\\\sigma^2", "\\\\chi^2".`
        : profile === 'english'
          ? ''
          : latexEscapeWarning;

  const isEnglishOutput = params.language === 'en' || profile === 'english';

  const contentSample =
    profile === 'chemistry'
      ? isEnglishOutput
        ? 'Question stem in academic English (use $\\\\ce{...}$ and LaTeX $...$ with double backslashes)'
        : 'Nội dung câu hỏi (dùng $\\\\ce{...}$ và LaTeX $...$ với dấu gạch chéo kép)'
      : profile === 'math_it'
        ? isEnglishOutput
          ? 'Math/Statistics question stem in academic English (LaTeX with double backslashes \\\\)'
          : 'Nội dung câu hỏi Toán/Tin (LaTeX dùng dấu gạch chéo kép \\\\)'
        : profile === 'english'
          ? 'What does the writer say about...? (or Question (1): Choose the word that best fits blank (1).)'
          : isEnglishOutput
            ? 'Question stem in standard academic English for this course'
            : 'Nội dung câu hỏi chuẩn học phần';

  const optionsSample =
    isEnglishOutput
      ? '["Option A", "Option B", "Option C", "Option D"]'
      : '["Phương án A", "Phương án B", "Phương án C", "Phương án D"]';

  const explanationSample =
    params.language === 'en'
      ? 'Concise, clear academic English explanation for the correct answer'
      : profile === 'english'
        ? 'Giải thích ngắn gọn bằng tiếng Việt (cấu trúc ngữ pháp, collocation hoặc dẫn chứng trong đoạn văn)'
        : 'Giải thích chi tiết đáp án đúng bằng tiếng Việt';

  const isEducationPsych = isEducationPsychCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const tfSpec = resolveTrueFalseSubSpec(isEducationPsych, params.tfSubItemCount);
  const resolvedFormat = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });

  const tfJsonConstraint =
    isEducationPsych && resolvedFormat.trueFalseCount > 0
      ? tfSpec.fixedCount
        ? `- Với mỗi câu "true_false": mảng "options" và mảng "tf_answers" đều có ĐÚNG ${tfSpec.fixedCount} phần tử khớp 1-1.`
        : '- Với mỗi câu "true_false": mảng "options" và "tf_answers" có độ dài bằng nhau (4–10 phần tử), phân bổ đa dạng.'
      : '';

  const shortJsonConstraint =
    resolvedFormat.shortAnswerCount > 0
      ? '- Với mỗi câu "short_answer": đặt "options": [], "correct_index": 0 và "short_answers": ["<số nguyên hoặc số thập phân gọn <= 4 ký tự, không đơn vị, không phân số>"].'
      : '';

  const multiSelectJsonConstraint =
    resolvedFormat.multiSelectCount > 0
      ? '- Với mỗi câu "multi_select": đặt "options" gồm 4–6 phương án và "correct_indices": [<danh sách các chỉ số đúng từ 0, VD: [0, 2]>].'
      : '';

  const dropdownMatchJsonConstraint =
    resolvedFormat.dropdownMatchCount > 0
      ? '- Với mỗi câu "dropdown_match": đặt "options": [] và "match_items": [{ "label": "...", "choices": ["...", "..."], "answer": "..." }] (tối thiểu 2 mục, tất cả mục dùng CHUNG MỘT mảng "choices" giống hệt nhau gồm 4–6 lựa chọn, "answer" nằm trong "choices").'
      : '';

  const jsonRules = [
    '- Xuất TOÀN BỘ kết quả vào DUY NHẤT 1 khối code block ```json ... ``` (KHÔNG thêm lời chào hay văn bản bên ngoài khối code block).',
    '- Luôn viết "explanation" TRƯỚC khi chốt "correct_index" / "correct_indices" / "tf_answers" / "short_answers" / "match_items" để đảm bảo lời giải và đáp án khớp nhau 100%.',
    tfJsonConstraint,
    shortJsonConstraint,
    multiSelectJsonConstraint,
    dropdownMatchJsonConstraint,
    latexRule,
  ]
    .filter(Boolean)
    .join('\n');

  const mcqSampleBlock = `  {
    "question_type": "mcq",
    "passage": "",
    "content": "${contentSample}",
    "options": ${optionsSample},
    "explanation": "${explanationSample}",
    "correct_index": 0,
    "difficulty": "easy"
  }`;

  const sampleSubCount = tfSpec.fixedCount ?? 6;
  const sampleOptsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => `      "Mệnh đề ${getTrueFalseSubLabel(i)}"`,
  ).join(',\n');
  const sampleTfBoolsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => i === 0 || i === sampleSubCount - 1,
  ).join(', ');
  const sampleExpLines = Array.from(
    { length: sampleSubCount },
    (_, i) => `${getTrueFalseSubLabel(i)}) ${i === 0 || i === sampleSubCount - 1 ? 'Đúng' : 'Sai'} — ...`,
  ).join('\\n');

  const tfSampleBlock = `  {
    "question_type": "true_false",
    "passage": "",
    "content": "Cho bối cảnh / dữ kiện chung để xét tính Đúng hoặc Sai của từng nhận định sau:",
    "options": [
${sampleOptsJson}
    ],
    "explanation": "${sampleExpLines}",
    "correct_index": 0,
    "tf_answers": [${sampleTfBoolsJson}],
    "difficulty": "medium"
  }`;

  const shortSampleBlock = `  {
    "question_type": "short_answer",
    "passage": "",
    "content": "Tính giá trị biểu thức ... (làm tròn kết quả đến hàng phần trăm, không ghi đơn vị).",
    "options": [],
    "explanation": "Lời giải chi tiết từng bước và chỉ làm tròn ở bước cuối cùng -> 0,75.",
    "correct_index": 0,
    "short_answers": ["0,75"],
    "difficulty": "medium"
  }`;

  const multiSelectSampleBlock = `  {
    "question_type": "multi_select",
    "passage": "",
    "content": "Chọn TẤT CẢ các phát biểu đúng về ...",
    "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
    "explanation": "Phương án A và C đúng vì ...; B và D sai vì ...",
    "correct_indices": [0, 2],
    "difficulty": "medium"
  }`;

  const dropdownMatchSampleBlock = `  {
    "question_type": "dropdown_match",
    "passage": "",
    "content": "Chọn giá trị thích hợp cho từng mục sau (VD: cân bằng hệ số phản ứng / phần tử ma trận / khái niệm):",
    "options": [],
    "explanation": "Giải thích cách xác định từng mục a, b...",
    "match_items": [
      { "label": "a =", "choices": ["1", "2", "3", "4"], "answer": "2" },
      { "label": "b =", "choices": ["1", "2", "3", "4"], "answer": "3" }
    ],
    "difficulty": "medium"
  }`;

  const sampleBlocks: string[] = [];
  if (resolvedFormat.mcqCount > 0) sampleBlocks.push(mcqSampleBlock);
  if (resolvedFormat.multiSelectCount > 0) sampleBlocks.push(multiSelectSampleBlock);
  if (resolvedFormat.trueFalseCount > 0) sampleBlocks.push(tfSampleBlock);
  if (resolvedFormat.shortAnswerCount > 0) sampleBlocks.push(shortSampleBlock);
  if (resolvedFormat.dropdownMatchCount > 0) sampleBlocks.push(dropdownMatchSampleBlock);
  const sampleArrayBody = sampleBlocks.length > 0 ? sampleBlocks.join(',\n') : mcqSampleBlock;

  return `${buildQuizSystemInstruction(params)}

YÊU CẦU ĐỊNH DẠNG ĐẦU RA JSON (BẮT BUỘC TUÂN THỦ):
${jsonRules}

Mẫu cấu trúc JSON:
\`\`\`json
[
${sampleArrayBody}
]
\`\`\`` +
    `${fileSection}${
      params.textContent?.trim()
        ? `\nNỘI DUNG TÀI LIỆU THAM KHẢO:\n${params.textContent.trim()}`
        : fileNames.length > 0
          ? '\nNỘI DUNG TÀI LIỆU THAM KHẢO:\n(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
          : ''
    }`;
}

export interface QuizBatchPlan {
  index: number;
  totalBatches: number;
  label: string;
  questionCount: number;
  quizFormat: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  multiSelectCount: number;
  dropdownMatchCount: number;
  englishParts?: EnglishPartsSelection;
  focusInstruction: string;
}

export const BATCH_TARGET_SIZE = 20;

export function planQuizBatches(params: GenerateQuizParams): QuizBatchPlan[] {
  const profile = detectPromptProfile(params.courseName, params.topic, params);
  const sanitizedParts = sanitizeEnglishParts(params.englishParts);
  const partsTotal = getEnglishPartsTotal(sanitizedParts);
  const resolved = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });
  const effectiveTotal =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolved.totalCount;

  if (effectiveTotal <= 25) {
    return [
      {
        index: 0,
        totalBatches: 1,
        label: `Toàn bộ (${effectiveTotal} câu)`,
        questionCount: effectiveTotal,
        quizFormat: resolved.format,
        mcqCount: resolved.mcqCount,
        trueFalseCount: resolved.trueFalseCount,
        shortAnswerCount: resolved.shortAnswerCount,
        multiSelectCount: resolved.multiSelectCount,
        dropdownMatchCount: resolved.dropdownMatchCount,
        englishParts: profile === 'english' && partsTotal > 0 ? sanitizedParts : undefined,
        focusInstruction: '',
      },
    ];
  }

  const rawSlices: Array<Omit<QuizBatchPlan, 'index' | 'totalBatches' | 'focusInstruction'>> = [];

  const pushChunked = (
    count: number,
    fmt: QuizFormat,
    typeLabel: string,
    makeCounts: (c: number) => {
      mcq: number;
      tf: number;
      short: number;
      multi?: number;
      dropdown?: number;
    },
  ) => {
    if (count <= 0) return;
    const chunks = Math.max(1, Math.ceil(count / BATCH_TARGET_SIZE));
    const base = Math.floor(count / chunks);
    let rem = count % chunks;
    for (let i = 0; i < chunks; i++) {
      const c = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      const counts = makeCounts(c);
      rawSlices.push({
        label: `${c} câu ${typeLabel}`,
        questionCount: c,
        quizFormat: fmt,
        mcqCount: counts.mcq,
        trueFalseCount: counts.tf,
        shortAnswerCount: counts.short,
        multiSelectCount: counts.multi ?? 0,
        dropdownMatchCount: counts.dropdown ?? 0,
      });
    }
  };

  if (profile === 'english' && partsTotal > 0) {
    const entries = (Object.entries(sanitizedParts) as Array<[keyof EnglishPartsSelection, number]>).filter(
      ([, v]) => v > 0,
    );
    let currentParts: EnglishPartsSelection = {};
    let currentSum = 0;
    for (const [k, v] of entries) {
      if (currentSum > 0 && currentSum + v > 25) {
        rawSlices.push({
          label: `${currentSum} câu Tiếng Anh`,
          questionCount: currentSum,
          quizFormat: 'mcq_only',
          mcqCount: currentSum,
          trueFalseCount: 0,
          shortAnswerCount: 0,
          multiSelectCount: 0,
          dropdownMatchCount: 0,
          englishParts: currentParts,
        });
        currentParts = {};
        currentSum = 0;
      }
      currentParts[k] = v;
      currentSum += v;
    }
    if (currentSum > 0) {
      rawSlices.push({
        label: `${currentSum} câu Tiếng Anh`,
        questionCount: currentSum,
        quizFormat: 'mcq_only',
        mcqCount: currentSum,
        trueFalseCount: 0,
        shortAnswerCount: 0,
        multiSelectCount: 0,
        dropdownMatchCount: 0,
        englishParts: currentParts,
      });
    }
  } else {
    pushChunked(resolved.mcqCount, 'mcq_only', 'MCQ', (c) => ({ mcq: c, tf: 0, short: 0 }));
    pushChunked(resolved.trueFalseCount, 'true_false_only', 'Đúng/Sai', (c) => ({
      mcq: 0,
      tf: c,
      short: 0,
    }));
    pushChunked(resolved.shortAnswerCount, 'short_answer_only', 'Trả lời ngắn', (c) => ({
      mcq: 0,
      tf: 0,
      short: c,
    }));
    pushChunked(resolved.multiSelectCount, 'mixed_gdpt_2025', 'Chọn nhiều', (c) => ({
      mcq: 0,
      tf: 0,
      short: 0,
      multi: c,
    }));
    pushChunked(resolved.dropdownMatchCount, 'mixed_gdpt_2025', 'Dropdown', (c) => ({
      mcq: 0,
      tf: 0,
      short: 0,
      dropdown: c,
    }));
  }

  const totalBatches = rawSlices.length;
  return rawSlices.map((slice, idx) => {
    const chapterHint =
      idx === 0
        ? 'Chương 1–2 / Phần mở đầu (khái niệm nền tảng & quy luật cơ bản)'
        : idx === totalBatches - 1
          ? `Chương cuối / Phần ${idx + 1} (nội dung nâng cao, vận dụng tổng hợp toàn bài)`
          : `Chương ${idx + 1} / Phần ${idx + 1} (nội dung trọng tâm phần giữa giáo trình)`;

    return {
      ...slice,
      index: idx,
      totalBatches,
      focusInstruction:
        totalBatches > 1
          ? `Đây là Lượt ${idx + 1}/${totalBatches} (${slice.label}). Phạm vi gợi ý: ${chapterHint}. Hãy rải đều kiến thức đúng phần này và TUYỆT ĐỐI KHÔNG trùng lặp câu hỏi với các lượt khác.`
          : '',
    };
  });
}

export function applyBatchToQuizParams(
  params: GenerateQuizParams,
  batch: QuizBatchPlan,
): GenerateQuizParams {
  return {
    ...params,
    quizFormat: batch.quizFormat,
    questionCount: batch.questionCount,
    mcqCount: batch.mcqCount,
    trueFalseCount: batch.trueFalseCount,
    shortAnswerCount: batch.shortAnswerCount,
    multiSelectCount: batch.multiSelectCount,
    dropdownMatchCount: batch.dropdownMatchCount,
    englishParts: batch.englishParts,
    batchInstruction: batch.focusInstruction || params.batchInstruction,
  };
}
