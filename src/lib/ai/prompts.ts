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
  isStatisticsCourseContext,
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
): string[] {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        '- Công thức hóa học, ion, phương trình dùng mhchem dạng $\\ce{...}$ (hoặc $$\\ce{...}$$ đứng riêng dòng); công thức toán/nhiệt động dùng LaTeX $...$ hoặc $$...$$.',
        '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.',
        '- Phương án nhiễu dựa trên lỗi sai phổ biến môn Hóa (nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu ΔH/ΔG/ΔS, nhầm cơ chế, chất dư/hết, nhầm danh pháp IUPAC).',
      ];
    case 'math_it':
      return [
        'ĐẶC THÙ TOÁN HỌC / THỐNG KÊ / TIN HỌC (BẮT BUỘC):',
        '- Mọi công thức toán, ma trận, tích phân, xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\int_a^b f(x)\\,dx$, $\\sigma^2$); đoạn mã/cú pháp ngắn đặt trong backticks `...`.',
        '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều định lý/quy luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.',
        '- Tạo phương án nhiễu từ các lỗi sai tính toán hoặc tư duy thuật toán thường gặp (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai công thức biến đổi) và giữ cùng định dạng biểu diễn ở cả 4 phương án.',
        ...(isMatrixCourse
          ? [
              'RÀNG BUỘC MÔN MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160) — KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY (BẮT BUỘC TUÂN THỦ):',
              '- Thi KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY: mọi câu tính toán (định thức, ma trận nghịch đảo, hạng ma trận, nhân/lũy thừa ma trận, hệ phương trình tuyến tính, trị riêng/vectơ riêng, số phức...) BẮT BUỘC phải tính được bằng tay gọn nhẹ trong 1–2 phút.',
              '- Ưu tiên số nguyên nhỏ (chủ yếu từ -3 đến 3), bố trí nhiều số 0, 1, -1, ma trận tam giác, đối xứng hoặc có quy luật đặc biệt; chọn det(A) đẹp (như ±1, ±2, ±3) để nghịch đảo/nghiệm không ra phân số cồng kềnh; đa thức đặc trưng có nghiệm nguyên đẹp; số phức dùng góc lượng giác chuẩn (π/6, π/4, π/3, π/2...).',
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
              '- CẤU TRÚC 4 PHƯƠNG ÁN NHIỄU ĐẶC TRƯNG: Ưu tiên dùng bộ đối xứng 2 cặp cho câu tham số (VD: `m = 1`, `m = -1`, `m ≠ 1`, `m ≠ -1`) hoặc bộ lũy tiến theo bước giải (kết quả trung gian / quên đổi dấu hoặc chuyển vị / đáp án đúng / sai dấu).',
              '- Trong trường "explanation", trình bày ngắn gọn mẹo biến đổi / cách tính tay nhanh (như khai triển theo dòng/cột nhiều số 0, biến đổi sơ cấp, tính chất định thức...).',
            ]
          : []),
        ...(isStatisticsCourse
          ? [
              'ĐẶC THÙ THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):',
              '- ĐA DẠNG ĐỦ 6 NHÓM CÂU HỎI BẬC ĐẠI HỌC:',
              '  1) Khái niệm, Biến số & Thang đo: Phân loại biến xã hội học vào 4 thang đo (định danh, thứ bậc, khoảng, tỷ lệ); phân biệt tổng thể, mẫu, đơn vị mẫu, tham số vs thống kê mẫu; nhận diện phát biểu sai về phân phối chuẩn, sai số chọn mẫu và mức ý nghĩa $\\alpha$.',
              '  2) Tính toán nhanh & Suy ngược tham số: Tính trung bình, phương sai/độ lệch chuẩn, xác suất, thống kê kiểm định ($Z, t, \\chi^2$), hệ số tương quan/hồi quy từ bộ số liệu ngắn gọn; hoặc cho sẵn độ rộng khoảng tin cậy/giá trị kiểm định để tìm ngược cỡ mẫu $n$ hoặc độ lệch chuẩn (tạo bẫy nhiễu từ nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, sai bước làm tròn hoặc quy đổi %).',
              '  3) Thống kê suy diễn ($H_0 / H_1$, $p$-value & Sai lầm): Lập cặp giả thuyết $H_0, H_1$ (1 phía vs 2 phía) từ phát biểu xã hội học; kết luận dựa trên $p$-value / miền bác bỏ với $\\alpha$; nhận diện sai lầm loại I ($\\alpha$) và sai lầm loại II ($\\beta$) gắn với tình huống thực tế (kết luận oan vs bỏ sót hiện tượng).',
              '  4) Đọc bảng output & Diễn giải ý nghĩa: Đọc bảng tóm tắt kiểm định/hồi quy (sai số chuẩn, $p$-value, ước lượng điểm); diễn giải đúng ý nghĩa thực tế của khoảng tin cậy, hệ số góc $b$ trong $\\hat{y} = a + bx$ và hệ số xác định $R^2$.',
              '  5) Điều kiện áp dụng & Vi phạm giả định: Chọn kiểm định/khoảng tin cậy phù hợp theo cỡ mẫu, đã biết/chưa biết $\\sigma$, 1 mẫu/2 mẫu, định tính/định lượng; phát hiện lỗi thiết kế mẫu phi xác suất hoặc xấp xỉ chuẩn khi mẫu quá nhỏ.',
              '  6) Tình huống nối tiếp ("passage") & Tác động thay đổi: Có thể dùng trường "passage" chứa bối cảnh khảo sát ngắn cho chuỗi câu nối tiếp; hỏi tác động khi tăng $n$ gấp 4 lần, giảm $\\alpha$ ($0{,}05 \\to 0{,}01$), hoặc thêm giá trị ngoại lai (outlier) đối với trung bình, trung vị, độ rộng khoảng tin cậy.',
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
        'ĐẶC THÙ TRIẾT HỌC / LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP BẬC ĐẠI HỌC (BẮT BUỘC):',
        '- Dùng văn phong tiếng Việt học thuật chuẩn giáo trình; bám sát chính xác khái niệm, phạm trù, quy luật, điều luật hoặc mốc sự kiện lịch sử, phần dẫn cô đọng không dài dòng loãng ý, không lạm dụng LaTeX không cần thiết.',
        '- ĐA DẠNG CẤU TRÚC CÂU HỎI: Kết hợp linh hoạt giữa: (1) Hoàn thiện mệnh đề / luận điểm kinh điển; (2) Xác định phát biểu đúng hoặc "chưa chuẩn xác" (tuyệt đối KHÔNG dùng phủ định kép); (3) Sắp xếp thứ tự / tiến trình nhận thức hoặc phát triển (VD: trực quan sinh động -> tư duy trừu tượng -> thực tiễn); (4) Phân tích tình huống thực tiễn mới (học tập, công nghệ, quản lý, câu trích dẫn đời sống/báo chí) để xác định quy luật, nguyên lý hoặc cặp phạm trù chi phối (đặc biệt cho câu mức Vận dụng / Khó).',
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
        '- TUYỆT ĐỐI KHÔNG hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (VD: số lượng mẫu khảo sát "615 học sinh...", tên địa phương khảo sát hay tỷ lệ % điều tra cục bộ); chỉ khai thác bản chất tâm lí, quy luật, nguyên tắc, kĩ năng và vận dụng sư phạm.',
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
  isEnglish?: boolean;
}): {
  format: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  totalCount: number;
} {
  const totalFallback = Math.max(1, Math.round(Number(params.questionCount) || 10));
  if (params.isEnglish || !params.quizFormat || params.quizFormat === 'mcq_only') {
    return {
      format: 'mcq_only',
      mcqCount: totalFallback,
      trueFalseCount: 0,
      shortAnswerCount: 0,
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
      totalCount: sa,
    };
  }
  let mcq = Math.max(0, Math.round(Number(params.mcqCount ?? 12)));
  let tf = Math.max(0, Math.round(Number(params.trueFalseCount ?? 2)));
  const sa = Math.max(0, Math.round(Number(params.shortAnswerCount ?? 0)));
  if (!Number.isFinite(mcq)) mcq = 0;
  if (!Number.isFinite(tf)) tf = 0;
  const safeSa = Number.isFinite(sa) ? sa : 0;
  if (mcq + tf + safeSa <= 0) {
    return {
      format: 'mixed_gdpt_2025',
      mcqCount: 12,
      trueFalseCount: 2,
      shortAnswerCount: 0,
      totalCount: 14,
    };
  }
  return {
    format: 'mixed_gdpt_2025',
    mcqCount: mcq,
    trueFalseCount: tf,
    shortAnswerCount: safeSa,
    totalCount: mcq + tf + safeSa,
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
}): string[] {
  const isPsych = Boolean(opts?.isEducationPsych);
  const spec = resolveTrueFalseSubSpec(isPsych, opts?.tfSubItemCount);

  if (!isPsych) {
    return [
      'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025, BẮT BUỘC):',
      '- Gán "question_type": "true_false" và "correct_index": 0.',
      '- Trường "content" nêu MỘT ngữ cảnh, giả thiết, số liệu hoặc tình huống chung thống nhất (có thể đặt đoạn văn/bảng dữ kiện dài trong "passage") để cả 4 ý bám cùng một mạch kiến thức.',
      '- Trường "options" chứa ĐÚNG 4 mệnh đề khẳng định độc lập tương ứng với 4 ý a, b, c, d (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", "c) ", "d) " hay "A. " ở đầu chuỗi trong "options").',
      '- Sắp xếp 4 ý tăng dần mức độ tư duy: ý 1 (a) Nhận biết -> ý 2 (b) Thông hiểu -> ý 3 (c) Vận dụng -> ý 4 (d) Vận dụng cao.',
      '- Mỗi ý là một phát biểu đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập về mặt logic (KHÔNG phụ thuộc kiểu suy ra đáp án từ ý khác, KHÔNG phủ định chéo làm lộ đáp án).',
      '- Trường "tf_answers" là mảng đúng 4 giá trị boolean [true/false, true/false, true/false, true/false] khớp thứ tự với 4 ý trong "options"; phân bố cân bằng ngẫu nhiên Đúng/Sai (tránh 4 ý cùng Đúng hoặc cùng Sai).',
      '- Trong "explanation", giải thích rõ từng ý theo 4 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", "c) ...", "d) ...".',
    ];
  }

  const countInstruction = spec.fixedCount
    ? `ĐÚNG ${spec.fixedCount} mệnh đề khẳng định độc lập tương ứng với các ý a–${getTrueFalseSubLabel(
        spec.fixedCount - 1,
      )}`
    : 'từ 4 đến 10 mệnh đề khẳng định độc lập (số lượng K biến thiên trong đoạn [4, 10], ứng với các ý a..j)';

  const tfDiversityRule = spec.fixedCount
    ? ''
    : '- PHÂN BỔ ĐA DẠNG SỐ LƯỢNG Ý K (4–10) GIỮA CÁC CÂU (BẮT BUỘC): Nếu đề có nhiều câu Đúng/Sai, KHÔNG ra toàn bộ các câu đều 4 ý giống nhau — hãy phân bổ đa dạng theo độ phong phú của từng tình huống/kiến thức (ví dụ xen kẽ câu 4–5 ý, câu 6–7 ý, câu 8–10 ý).';

  const tfAnswersRule = spec.fixedCount
    ? `- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K = ${spec.fixedCount} khớp thứ tự 1-1 với từng ý trong "options"; phân bố cân bằng tự nhiên Đúng/Sai.`
    : '- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K (chính xác bằng số phần tử trong "options", trong khoảng 4 đến 10 phần tử), khớp thứ tự 1-1; phân bố cân bằng tự nhiên Đúng/Sai.';

  const tfExplanationRule = spec.fixedCount
    ? `- Trong "explanation", giải thích rõ từng ý theo đúng ${spec.fixedCount} dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết ý "${getTrueFalseSubLabel(
        spec.fixedCount - 1,
      )}) ...".`
    : '- Trong "explanation", giải thích rõ TỪNG Ý theo đúng số lượng K của câu (mỗi ý 1 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết K ý trong phạm vi a..j).';

  return [
    `QUY TẮC RA CÂU HỎI ĐÚNG / SAI (${spec.rangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE, BẮT BUỘC):`,
    '- Gán "question_type": "true_false" và "correct_index": 0.',
    '- Trường "content" nêu MỘT bối cảnh chung thống nhất: có thể là câu dẫn lý thuyết ngắn gọn về một khái niệm/quy luật trọng tâm HOẶC một tình huống sư phạm/hiện tượng tâm lí học đường (nếu tình huống dài, đặt ngữ liệu trong "passage") để các mệnh đề cùng khai thác.',
    '- KẾT HỢP HAI DẠNG BỐI CẢNH ĐÚNG/SAI (KHÔNG RA 100% TÌNH HUỐNG DÀI): Nếu đề có nhiều câu Đúng/Sai, hãy kết hợp cả (1) dạng tình huống sư phạm thực tế và (2) dạng nhận định lý thuyết cốt lõi (câu dẫn ngắn gọn như "Sự phát triển tâm lí của cá nhân là:" kèm các mệnh đề bẫy tinh tế ở cặp từ khóa bản chất như lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể, bên ngoài–bên trong).',
    `- Trường "options" chứa ${countInstruction} (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", ..., "j) " hay "A. " ở đầu chuỗi trong "options").`,
    tfDiversityRule,
    '- Các ý đi từ Nhận biết -> Thông hiểu -> Vận dụng -> Xử lí tình huống/phân tích bản chất; mỗi ý đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập logic, KHÔNG phủ định chéo làm lộ đáp án (hệ thống chấm điểm tuyến tính đều theo số ý đúng).',
    tfAnswersRule,
    tfExplanationRule,
  ].filter(Boolean);
}

function getShortAnswerGdptRules(isMatrixCourse: boolean): string[] {
  return [
    'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026, BẮT BUỘC):',
    '- Gán "question_type": "short_answer", "options": [], "correct_index": 0.',
    '- Trường "short_answers" là mảng chứa đáp số chuẩn duy nhất ở phần tử đầu tiên (VD: ["0,5"], ["-1,25"], ["2025"]).',
    '- Đáp số trong "short_answers" BẮT BUỘC phải là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN (chỉ dùng chữ số 0–9, dấu trừ "-", dấu phẩy ","; viết kiểu Việt Nam dùng dấu "," ở phần tử đầu tiên).',
    '- TUYỆT ĐỐI KHÔNG để đáp án ở dạng phân số (a/b), ký hiệu căn thức (√, \\sqrt), hằng số (π, e), chữ cái hay ký hiệu đơn vị (kg, cm, %, m/s, đồng...) trong "short_answers".',
    '- Nếu kết quả lí thuyết ra phân số vô hạn tuần hoàn, căn thức hoặc số vô tỉ (VD: 1/3, √2, π), đề bài ("content") BẮT BUỘC phải yêu cầu quy đổi sang số thập phân và nêu rõ quy cách làm tròn (VD: "làm tròn kết quả đến hàng phần mười" hoặc "hàng phần trăm") sao cho đáp số cuối gọn tối đa 4 ký tự (VD: "0,33", "1,41", "3,14").',
    '- Ghi rõ ĐƠN VỊ tính yêu cầu ngay trong câu hỏi "content" (VD: "... theo đơn vị cm", "... tính theo %"), nhưng TUYỆT ĐỐI KHÔNG ghi đơn vị vào "short_answers".',
    '- Ưu tiên thiết kế số liệu sao cho đáp số cuối gọn TỐI ĐA 4 KÝ TỰ (tính cả dấu "-" và dấu ",", VD: "-2,5", "0,75", "12,4", "105") để đúng chuẩn đề THPT & sẵn sàng tương thích Phiếu tô OMR.',
    '- DẠNG ĐẾM MỆNH ĐỀ ĐÚNG (KHUYẾN KHÍCH BÊN CẠNH BÀI TOÁN TÍNH TOÁN): Có thể tạo câu liệt kê 5–6 phát biểu đánh số (1), (2), (3)... (mỗi phát biểu xuống dòng riêng bằng \\n) rồi hỏi "Có bao nhiêu mệnh đề đúng?" với đáp án trong "short_answers" là một con số nguyên duy nhất (VD: ["3"]).',
    '- Trong "explanation", trình bày rõ từng bước giải và lưu ý chỉ thực hiện làm tròn ở bước cuối cùng.',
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
    '- Thứ tự câu hỏi: Các câu hỏi BẮT BUỘC phải độc lập hoàn toàn (không gợi ý hay làm lộ đáp án cho nhau) để hệ thống trộn ngẫu nhiên câu hỏi và đáp án thoải mái.',
    '- Phong cách câu hỏi: Áp dụng đầy đủ kỹ thuật bẫy thi cử (câu phủ định "không đúng / chưa chính xác", đánh tráo thuật ngữ gần nghĩa, câu đếm số lượng 4–6 nhận định, tình huống vận dụng / biện luận ngược) để phân loại thí sinh.',
    '- Phong cách "explanation" (Đáp án chấm thi): Ngắn gọn, chuẩn xác (1–2 câu chỉ thẳng căn cứ đúng và điểm sai của bẫy).',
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
  const tfSubSpec = resolveTrueFalseSubSpec(isEducationPsych, params.tfSubItemCount);
  const sanitizedParts = sanitizeEnglishParts(params.englishParts);
  const partsTotal = getEnglishPartsTotal(sanitizedParts);
  const resolvedFormat = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    isEnglish: profile === 'english',
  });
  const effectiveCount =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolvedFormat.totalCount;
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

  const mcqRules =
    profile === 'english'
      ? [
          'QUY TẮC CỐT LÕI CHỐNG ĐOÁN MÒ & CHUẨN ĐỀ TIẾNG ANH (BẮT BUỘC):',
          '- Cả 4 options phải có độ dài, từ loại và cấu trúc ngữ pháp tương đương nhau (chênh lệch ≤ 20–30%).',
          '- CẤM TUYỆT ĐỐI chêm chú thích, định nghĩa, dịch nghĩa hay giải thích trong ngoặc đơn (...) hoặc vế phụ vào riêng đáp án đúng; toàn bộ phần giải thích/dẫn chứng phải đẩy 100% xuống trường "explanation".',
          '- CẤM TUYỆT ĐỐI phương án gộp/phụ thuộc thứ tự ("All of the above", "None of the above", "Both A and B"); không lạm dụng từ tuyệt đối ("always", "never", "all", "only") làm dấu hiệu nhận biết phương án nhiễu.',
          '- KHÔNG copy nguyên văn cụm từ khóa trong câu dẫn/đoạn văn vào riêng đáp án đúng; hãy diễn đạt lại (paraphrase) đúng nghĩa tương đương ở trình độ B1.',
          '- Phân bố ngẫu nhiên "correct_index" đều giữa 0, 1, 2, 3; KHÔNG ghi tiền tố "A. ", "B. ", "C. ", "D. " trong "options"; giải thích ngắn gọn bằng tiếng Việt trong "explanation".',
          '- QUY TẮC TUYỆT ĐỐI CHO "explanation": Mọi bước nháp và tự kiểm tra đáp án phải hoàn tất TRƯỚC KHI xuất JSON. TUYỆT ĐỐI KHÔNG viết suy nghĩ nội tâm, ghi chú tự kiểm tra hay từ ngữ tiếng Anh kỹ thuật ("Wait", "Let me fix", "Let\'s check", "correct_index", "option index") vào trường "explanation"; đảm bảo "correct_index" khớp 100% với lời giải.',
          '- TRÌNH BÀY CÂU HỎI NHIỀU Ý (BẮT BUỘC): Nếu câu hỏi có nhiều ý/phát biểu (1)–(4), a)–d) hoặc nhiều dữ kiện/công thức, dùng \\n\\n tách riêng câu dẫn, đặt MỖI ý hoặc công thức trên một dòng riêng (dùng \\n), và tách câu hỏi chốt xuống dòng cuối.',
          '- KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] và CẤM dùng cụm tự quy chiếu tài liệu ("according to the uploaded material", "in the textbook survey...") vào câu hỏi.',
        ]
      : [
          ...(resolvedFormat.mcqCount > 0
            ? [
                'QUY TẮC CỐT LÕI CHO CÂU 4 LỰA CHỌN ("question_type": "mcq"):',
                '- Cả 4 phương án A, B, C, D phải có độ dài, văn phong và mức độ trừu tượng/cụ thể tương đương nhau (chênh lệch ≤ 20–30%).',
                '- CẤM TUYỆT ĐỐI BỆNH "THÈM GIẢI THÍCH" TRONG ĐÁP ÁN ĐÚNG: TUYỆT ĐỐI KHÔNG chêm cụm từ giải thích, định nghĩa, diễn giải, ví dụ minh họa hay gợi ý trong ngoặc đơn (...) hoặc vế phụ nối thêm vào riêng đáp án đúng (VD SAI: "Tính lịch sử (quan điểm phát triển)", "Kĩ năng đối đầu (đưa phản hồi và đối đầu trực tiếp)"). Các phương án trả lời chỉ nêu ngắn gọn tên khái niệm, quy luật, đặc điểm, nguyên tắc hoặc kĩ năng ngang tầm trừu tượng với 3 phương án nhiễu; 100% phần diễn giải/liên hệ với tình huống PHẢI đẩy xuống trường "explanation".',
                '- CẤM TUYỆT ĐỐI phương án gộp/phụ thuộc thứ tự ("Tất cả đều đúng", "Tất cả đều sai", "Cả A và B đều đúng"); không lạm dụng từ tuyệt đối ("luôn luôn", "tất cả", "duy nhất", "không bao giờ"); không copy nguyên văn cụm từ khóa ở câu dẫn vào riêng đáp án đúng.',
                '- Câu hỏi có ≥ 2 vế/yếu tố ưu tiên thiết kế 4 phương án đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm). Câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án.',
                '- CHỐNG CÂU TỔ HỢP ĐỒNG ĐỀU & ĐA DẠNG CÂU NHIỀU NHẬN ĐỊNH (BẮT BUỘC ở mức Trung bình / Khó / Vận dụng): Với câu hỏi nhiều nhận định, có thể mở rộng linh hoạt từ 4 đến 6 phát biểu ((1)–(4), (1)–(5) hoặc (1)–(6)) và khuyến khích kết hợp cả 2 kiểu hỏi chống đoán mò:\n  * Kiểu đếm số lượng (thỉnh thoảng sử dụng): Cho 4–6 phát biểu đánh số (1), (2), (3)... rồi hỏi "Có bao nhiêu nhận định đúng?" hoặc "Có bao nhiêu phát biểu không chính xác / sai?", với 4 phương án A, B, C, D là các con số (VD: 1, 2, 3, 4 hoặc 2, 3, 4, 5).\n  * Kiểu chọn tổ hợp ý: CẤM ra 4 phương án có cùng số lượng ý kiểu C(4,3) hay C(5,3) (VD: (1),(2),(3) / (1),(2),(4) / (1),(3),(4) / (2),(3),(4)); phải trộn lẫn phương án 1 ý, 2 ý, 3 ý, 4 ý... khác nhau để thí sinh bắt buộc xét đúng từng nhận định.',
                '- TRÌNH BÀY CÂU HỎI NHIỀU Ý / NHIỀU CÔNG THỨC (BẮT BUỘC): Với câu hỏi có nhiều phát biểu (1)–(4), (1)–(5), (1)–(6) hoặc nhiều công thức/phương trình, dùng \\n\\n tách riêng câu dẫn, đặt MỖI ý trên một dòng riêng (dùng \\n), và tách câu hỏi chốt xuống dòng cuối.',
                '- Phân bố ngẫu nhiên "correct_index" đều giữa 0, 1, 2, 3; KHÔNG ghi tiền tố "A. ", "B. ", "C. ", "D. " trong "options"; giải thích chi tiết trong "explanation".',
                '- QUY TẮC TUYỆT ĐỐI CHO "explanation": Mọi bước nháp và tự kiểm tra đáp án phải hoàn tất TRƯỚC KHI xuất JSON. TUYỆT ĐỐI KHÔNG viết suy nghĩ nội tâm, ghi chú tự kiểm tra hay từ ngữ tiếng Anh kỹ thuật ("Wait", "Let me fix", "Let\'s check", "correct_index", "option index", "tf_answers") vào trường "explanation"; đảm bảo đáp án khớp 100% với lời giải.',
                ...educationPsychMcqDistributionRule,
              ]
            : []),
          ...(resolvedFormat.trueFalseCount > 0
            ? [
                ...getTrueFalseGdptRules({
                  isEducationPsych,
                  tfSubItemCount: params.tfSubItemCount,
                }),
                ...educationPsychSixtyEightTfNote,
              ]
            : []),
          ...(resolvedFormat.shortAnswerCount > 0
            ? getShortAnswerGdptRules(isMatrixCourse)
            : []),
          '- CẤM dùng cụm tự quy chiếu tài liệu ("được trình bày trong tài liệu", "theo bảng/mục trong tài liệu", "theo khảo sát nêu trong sách"...) và KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end]; mọi câu hỏi phải đứng độc lập, tự nhiên như đề thi thật.',
        ];

  const mixedPartDescriptions: string[] = [];
  if (resolvedFormat.mcqCount > 0) {
    mixedPartDescriptions.push(
      `Phần I gồm ${resolvedFormat.mcqCount} câu 4 lựa chọn A, B, C, D ("question_type": "mcq")`,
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
    params.topic ? `Chủ đề trọng tâm: ${params.topic}.` : '',
    buildDifficultyPromptLine(params.difficulty, effectiveCount, params.customDifficultyRatios),
    ...buildPurposePromptSection(params.purpose),
    ...buildLanguagePromptSection(params.language, profile),
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Bám sát nội dung trong tệp đính kèm/văn bản được cung cấp; chỉ khai thác kiến thức cốt lõi, khái niệm, quy luật, nguyên tắc, định lý, phương pháp, kĩ năng và vận dụng tình huống (không bịa kiến thức ngoài luồng). CẤM TUYỆT ĐỐI hỏi các chi tiết thống kê/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (như cỡ mẫu khảo sát "615 học sinh tại Hà Nội, Nam Định...", địa bàn khảo sát hay tỷ lệ % điều tra cục bộ — trừ khi là bài toán/bảng số liệu tính toán thực thụ). CẤM dùng cụm tự quy chiếu tài liệu trong câu hỏi như "được trình bày trong tài liệu", "theo bảng/mục trong tài liệu", "theo khảo sát nêu trong sách"; mọi câu hỏi phải đứng độc lập, tự nhiên như đề thi thật.'
      : '',
    ...getProfilePromptSection(
      profile,
      courseLabel,
      params.englishFocus,
      sanitizedParts,
      isMatrixCourse,
      isStatisticsCourse,
    ),
    ...mcqRules,
    'Trả về JSON hợp lệ theo schema được yêu cầu.',
  ];

  return lines.filter(Boolean).join('\n');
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

  const latexRule =
    profile === 'chemistry'
      ? '- Trong mọi chuỗi JSON, BẮT BUỘC dùng dấu gạch chéo kép \\\\ cho toàn bộ lệnh LaTeX và Hóa học (VD: "$\\\\ce{H2SO4}$", "$$\\\\Delta G^\\\\circ = \\\\Delta H^\\\\circ - T\\\\Delta S^\\\\circ$$", "\\\\frac{a}{b}") để JSON hợp lệ 100%.'
      : profile === 'math_it'
        ? '- Trong mọi chuỗi JSON, BẮT BUỘC dùng dấu gạch chéo kép \\\\ cho toàn bộ lệnh LaTeX (VD: "\\\\frac{a}{b}", "\\\\int_a^b f(x)\\\\,dx", "\\\\sigma^2") để JSON hợp lệ 100%.'
        : profile === 'english'
          ? ''
          : '- Nếu có công thức dùng LaTeX, BẮT BUỘC dùng dấu gạch chéo kép \\\\ trong chuỗi JSON (VD: "\\\\frac{a}{b}", "\\\\sigma^2") để tránh lỗi escape.';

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
    isEnglish: profile === 'english',
  });

  const tfJsonConstraint =
    isEducationPsych && resolvedFormat.trueFalseCount > 0
      ? tfSpec.fixedCount
        ? `- Với mỗi câu "true_false": mảng "options" và mảng "tf_answers" đều có ĐÚNG K = ${tfSpec.fixedCount} phần tử, khớp thứ tự 1-1; "explanation" giải thích đủ ${tfSpec.fixedCount} ý a)–${getTrueFalseSubLabel(tfSpec.fixedCount - 1)}).`
        : '- Với mỗi câu "true_false": phân bổ đa dạng số lượng ý K (4 <= K <= 10) giữa các câu (KHÔNG ra toàn bộ 4 ý giống nhau); mảng "options" và mảng "tf_answers" của mỗi câu BẮT BUỘC có độ dài ĐÚNG BẰNG K phần tử khớp thứ tự 1-1, và "explanation" giải thích rõ đủ K ý từ a) đến hết (tối đa j)).'
      : '';

  const shortJsonConstraint =
    resolvedFormat.shortAnswerCount > 0
      ? '- Với mỗi câu "short_answer": đặt "options": [], "correct_index": 0 và "short_answers": ["<số nguyên hoặc số thập phân gọn <= 4 ký tự, không đơn vị, không phân số>"].'
      : '';

  const jsonRules = [
    '- Xuất TOÀN BỘ kết quả vào DUY NHẤT 1 khối code block ```json ... ``` (KHÔNG thêm lời chào hay văn bản bên ngoài khối code block).',
    '- TUYỆT ĐỐI KHÔNG đưa suy nghĩ tự kiểm tra hay tiếng Anh kỹ thuật ("Wait", "Let me fix", "correct_index", "option index") vào trường "explanation"; kiểm tra xong khớp đáp án mới xuất JSON.',
    tfJsonConstraint,
    shortJsonConstraint,
    latexRule,
  ]
    .filter(Boolean)
    .join('\n');

  const mcqSampleBlock = `  {
    "question_type": "mcq",
    "passage": "",
    "content": "${contentSample}",
    "options": ${optionsSample},
    "correct_index": 0,
    "explanation": "${explanationSample}",
    "difficulty": "easy"
  }`;

  const sampleSubCount = tfSpec.fixedCount ?? 6;
  const sampleOptsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => `      "Mệnh đề ${getTrueFalseSubLabel(i)}"`,
  ).join(',\n');
  const sampleTfBoolsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => i % 2 === 0,
  ).join(', ');
  const sampleExpLines = Array.from(
    { length: sampleSubCount },
    (_, i) => `${getTrueFalseSubLabel(i)}) ${i % 2 === 0 ? 'Đúng' : 'Sai'} — ...`,
  ).join('\\n');

  const tfSampleBlock = `  {
    "question_type": "true_false",
    "passage": "",
    "content": "Cho bối cảnh / dữ kiện chung để xét tính Đúng hoặc Sai của từng nhận định sau:",
    "options": [
${sampleOptsJson}
    ],
    "correct_index": 0,
    "tf_answers": [${sampleTfBoolsJson}],
    "explanation": "${sampleExpLines}",
    "difficulty": "medium"
  }`;

  const shortSampleBlock = `  {
    "question_type": "short_answer",
    "passage": "",
    "content": "Tính giá trị biểu thức ... (làm tròn kết quả đến hàng phần trăm, không ghi đơn vị).",
    "options": [],
    "correct_index": 0,
    "short_answers": ["1,25"],
    "explanation": "Lời giải chi tiết từng bước và chỉ làm tròn ở bước cuối cùng -> 1,25.",
    "difficulty": "medium"
  }`;

  const sampleBlocks: string[] = [];
  if (resolvedFormat.mcqCount > 0) sampleBlocks.push(mcqSampleBlock);
  if (resolvedFormat.trueFalseCount > 0) sampleBlocks.push(tfSampleBlock);
  if (resolvedFormat.shortAnswerCount > 0) sampleBlocks.push(shortSampleBlock);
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
    `${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
    : '(Hãy tạo câu hỏi chuẩn giáo trình đại học về chủ đề trên)')
}`;
}
