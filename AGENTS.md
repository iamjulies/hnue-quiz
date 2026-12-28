---
description: Project workflow and git auto-push rules for hnue-quiz
---

# Project Workflow Rules

1. **Auto-commit & push after verified edits**: Whenever you finish updating or fixing code in this repository and verify that checks/build pass (e.g., `npm.cmd run build` succeeds with exit code `0`), automatically stage the changed project files, create a clear git commit, and push to `origin main` without waiting for an extra prompt.
2. **Keep scratch directories untracked**: Never stage or commit local untracked scratch/draft folders such as `.curriculum/` or `.draft/`.
3. **Edge Functions**: When modifying `supabase/functions/*`, remember to deploy the updated Edge Function alongside verifying the frontend build.
4. **Tự động cập nhật Changelog**: Sau khi hoàn thành một tính năng mới hoặc nâng cấp giao diện/trải nghiệm tiêu biểu có giá trị nhìn thấy được đối với người dùng, tự động thêm 1 dòng tóm tắt ngắn gọn theo mốc ngày vào `src/pages/ChangelogPage.tsx` (chỉ ghi các nâng cấp đáng chú ý, bỏ qua refactor nội bộ hoặc sửa lỗi nhỏ). Khi ghi Changelog công khai, viết bằng ngôn ngữ lợi ích cho sinh viên, tránh lộ đường dẫn Admin, tên class/bảng nội bộ hay thuật ngữ dev.
5. **Đồng bộ AI Prompt Frontend & Backend**: Mỗi khi nâng cấp, thêm rule, hoặc chỉnh sửa logic build prompt (tạo đề, tóm tắt lý thuyết, lọc câu sai, v.v.), BẮT BUỘC kiểm tra và cập nhật đồng bộ **cả 2 nơi**: `src/lib/ai/prompts.ts` (luồng Copy Prompt ở frontend — nơi người dùng dùng thường xuyên nhất) và `supabase/functions/generate-quiz/index.ts` (luồng Edge Function ở backend), trừ khi người dùng chỉ định rõ chỉ sửa 1 bên.
6. **Dropdown dài luôn phải có tìm kiếm (`CustomSelect` searchable)**: Khi xây dựng hoặc sửa bất kỳ dropdown / bộ chọn danh sách nào có từ ~10–12 lựa chọn trở lên (Học phần, Trường, Bộ đề, Nhãn, v.v.), KHÔNG dùng `<select>` thô của trình duyệt; luôn dùng `CustomSelect` (hoặc component tương đương) có **ô tìm kiếm nhanh hỗ trợ tiếng Việt không dấu** ghim ở đầu menu, kèm portal/z-index cao để không bị modal hay card bên dưới che khuất.
7. **Auto-deploy Cloudflare Worker**: Sau khi chỉnh sửa `cloudflare/*` (như `cloudflare/hnue-quiz-cache-worker.js`) hoặc `wrangler.jsonc` và xác minh không có lỗi cú pháp/build, tự động chạy `npx.cmd wrangler deploy --keep-vars` (trừ khi người dùng yêu cầu khác).
