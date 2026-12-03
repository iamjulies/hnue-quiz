# HNUE ChemQuiz — Nền Tảng Ôn Thi Trắc Nghiệm Khoa Hóa Học (ĐHSP Hà Nội)

Ứng dụng web ôn thi trắc nghiệm miễn phí dành riêng cho sinh viên **Khoa Hóa học — Trường Đại học Sư phạm Hà Nội (HNUE)**, lấy cảm hứng trải nghiệm học tập từ LetQA (`letqa.vn`).

## Tính năng chính
- **Kho học phần Khoa Hóa học HNUE:** Hóa đại cương, Hóa vô cơ, Hóa hữu cơ, Hóa phân tích, Hóa lý, Hóa lượng tử & cấu tạo chất, Hóa sinh, Phương pháp dạy học Hóa học và các môn đại cương.
- **Hiển thị chuẩn Hóa học & LaTeX:** KaTeX + `mhchem` (`\ce{...}`, `\pu{...}`) kèm bộ tiền xử lý chống lỗi delimiter.
- **Tạo đề thông minh (hỗ trợ 3 cách):**
  1. Tải trực tiếp file PDF slide, DOCX, TXT, ảnh đề thi -> Gemini AI tự trích xuất câu hỏi. Hỗ trợ cả **Key chung (Supabase Edge Function)** và **Key cá nhân (BYOK)**.
  2. Copy-Paste Prompt chuẩn JSON để dùng với mọi AI chat web miễn phí (không lo giới hạn).
  3. Soạn thủ công với Live Preview công thức.
- **3 chế độ luyện tập:** Thi thử (đếm giờ, trộn câu & đáp án), Ôn tập (hiện giải thích ngay), và Cày lại câu sai (Mistake Bank).
- **Cộng đồng lớp học:** Chia sẻ bằng link trực tiếp hoặc mã đề 6 ký tự, Bảng xếp hạng lớp học, Kho tóm tắt lý thuyết, và Báo lỗi câu hỏi.
- **Giao diện Sáng / Tối (Light / Dark Mode)** tối ưu cho cả máy tính và điện thoại.

## Phát triển cục bộ

```bash
npm install
cp .env.example .env.local
npm run dev
```
