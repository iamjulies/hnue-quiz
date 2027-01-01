---
description: Project workflow and git auto-push rules for hnue-quiz
---

# Project Workflow Rules

1. **Auto-commit & push after verified edits (Unconditional)**: Whenever you finish updating or fixing code in this repository and verify that `npx.cmd tsc --noEmit` and `npm.cmd run build` succeed with exit code `0`, ALWAYS automatically stage only the changed project files (per Rule #2), create a clear git commit, and push to `origin main` immediately — even when the user prompt only mentions checking/building and does not explicitly ask to commit/push (skip ONLY if the user explicitly says not to commit or push).
2. **Keep scratch & local data untracked**: Never use blind `git add -A` and never stage or commit local untracked scratch/data paths (such as `.curriculum/`, `.draft/`, `.old data/`, `đề thi/`, `supabase/.temp/`, or one-off `.sql` cleanup scripts); stage only the relevant source/config files by path.
3. **Edge Functions**: When modifying `supabase/functions/*`, remember to deploy the updated Edge Function alongside verifying the frontend build.
4. **Tự động cập nhật Changelog**: Sau khi hoàn thành một tính năng mới hoặc nâng cấp giao diện/trải nghiệm tiêu biểu có giá trị nhìn thấy được đối với người dùng, tự động thêm 1 dòng tóm tắt ngắn gọn theo mốc ngày vào `src/pages/ChangelogPage.tsx` (chỉ ghi các nâng cấp đáng chú ý, bỏ qua refactor nội bộ hoặc sửa lỗi nhỏ). Khi ghi Changelog công khai, viết bằng ngôn ngữ lợi ích cho sinh viên, tránh lộ đường dẫn Admin, tên class/bảng nội bộ hay thuật ngữ dev.
5. **Đồng bộ AI Prompt Frontend & Backend**: Mỗi khi nâng cấp, thêm rule, hoặc chỉnh sửa logic build prompt (tạo đề, tóm tắt lý thuyết, lọc câu sai, v.v.), BẮT BUỘC kiểm tra và cập nhật đồng bộ **cả 2 nơi**: `src/lib/ai/prompts.ts` (luồng Copy Prompt ở frontend — nơi người dùng dùng thường xuyên nhất) và `supabase/functions/generate-quiz/index.ts` (luồng Edge Function ở backend), trừ khi người dùng chỉ định rõ chỉ sửa 1 bên.
6. **Dropdown dài luôn phải có tìm kiếm (`CustomSelect` searchable)**: Khi xây dựng hoặc sửa bất kỳ dropdown / bộ chọn danh sách nào có từ ~10–12 lựa chọn trở lên (Học phần, Trường, Bộ đề, Nhãn, v.v.), KHÔNG dùng `<select>` thô của trình duyệt; luôn dùng `CustomSelect` (hoặc component tương đương) có **ô tìm kiếm nhanh hỗ trợ tiếng Việt không dấu** ghim ở đầu menu, kèm portal/z-index cao để không bị modal hay card bên dưới che khuất.
7. **Auto-deploy Cloudflare Worker**: Sau khi chỉnh sửa `cloudflare/*` (như `cloudflare/hnue-quiz-cache-worker.js`) hoặc `wrangler.jsonc` và xác minh không có lỗi cú pháp/build, tự động chạy `npx.cmd wrangler deploy --keep-vars` (trừ khi người dùng yêu cầu khác).
8. **D1-primary Read/Write Consistency (`isCfPrimaryActive()`)**: Mọi luồng đọc hoặc cập nhật `quizzes`, `questions`, `study_notes`, `quiz_collections`, `donations` (kể cả trên `/dashboard`, `/edit/:id`, `/leaderboard`) BẮT BUỘC kiểm tra `isCfPrimaryActive()` để ưu tiên đọc/ghi qua Cloudflare D1/R2 (`cfContent` / `fetchQuizAndQuestionsForEdit`) trước khi fallback sang Supabase, đồng thời gọi `markR2CatalogJustUpdated()` và `invalidateCache(...)` ngay sau khi mutate.
9. **Question-Type & Media Parity across All 6 Pipelines**: Khi thêm/sửa `question_type` mới (như `writing`, `dropdown_match`, `multi_select`) hoặc trường media/metadata đi kèm (`option_images`, `option_image_prompts`, HTML comment marker `<!--...-->`), BẮT BUỘC kiểm tra đồng bộ cả 6 điểm:
   - (a) Lưu/khôi phục draft & JSON (`quizDraftHelpers.ts`)
   - (b) Hydrate khi mở sửa (`quizEditLoaders.ts` -> `mapQuestionRowsToDraft`)
   - (c) Kiểm duyệt & lint (`quizModeration.ts`, `editorTroubleshoot.ts`, `quizTroubleshootHelpers.ts`)
   - (d) Thuật toán đảo/xáo đáp án (`src/lib/ai/client.ts`, `cloudflare/worker/lib/arenaHelpers.js`)
   - (e) Strip metadata ẩn & render giao diện/in (`MathChemRenderer.tsx`, `QuizPreviewModal.tsx`, `PrintableExamSheet.tsx`, `PetPassageShell.tsx`)
   - (f) Đấu Trường Live (`ArenaQuestionInteractive.tsx`, `ArenaQuestionPassage.tsx`, `cfUserApi.js`).
