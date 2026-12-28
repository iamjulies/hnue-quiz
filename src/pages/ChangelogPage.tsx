import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Calendar, Heart, History, Sparkles } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { InfoPagesNav } from '../components/InfoPagesNav';

type ChangelogTag = 'Tính năng mới' | 'Nâng cấp' | 'Giao diện';

interface ChangelogEntry {
  tag: ChangelogTag;
  text: string;
}

interface ChangelogRelease {
  date: string;
  entries: ChangelogEntry[];
}

const TAG_STYLE: Record<ChangelogTag, string> = {
  'Tính năng mới':
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700',
  'Nâng cấp':
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 love:border-sky-200 love:bg-sky-50 love:text-sky-700',
  'Giao diện':
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 love:border-rose-200 love:bg-rose-50 love:text-rose-700',
};

const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    date: '28/12/2026',
    entries: [
      {
        tag: 'Nâng cấp',
        text: 'Hợp nhất "Chia sẻ Lý thuyết" vào trang /create (cùng thanh 5 công cụ tạo đề gọn gàng), bổ sung tự động lưu nháp không khóa chuyển trang, Hoàn tác (Ctrl+Z / 40 bước) cho cả Soạn đề & Lý thuyết, và nút Quay lại ngẫu nhiên tại Vòng quay Chọn đề.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Đấu Trường Live hỗ trợ phòng Công khai / Riêng tư, danh sách "Phòng Đấu Trường đang Live", tùy chọn cho phép vào muộn và hộp thoại cảnh báo rõ thời gian/câu bỏ lỡ khi vào trận đang diễn ra.',
      },
      {
        tag: 'Giao diện',
        text: 'Đặt tab Học phần làm mặc định tại Kho Học Liệu (kèm số đếm Tuyển tập), nâng cấp dock mobile Liquid Glass, sửa tràn nội dung Flashcard dài và đưa nút Cài đặt App vào thanh lối tắt Hero.',
      },
      {
        tag: 'Giao diện',
        text: 'Mở rộng hệ thống chất liệu iOS 26 Liquid Glass 2 tầng Zero-Lag (kính thật cho Modal/Popover/Floating Tab trượt mượt cho 10 Themes, không làm mờ nặng khi cuộn danh sách dài) và thêm công tắc "Giảm hiệu ứng kính (Chế độ siêu mượt)" trong Cài đặt.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp thanh điều hướng Desktop với hiệu ứng tách/hợp giọt nước Liquid Glass khi rê chuột qua Navbar (Chấm OMR & Xếp hạng), cùng đồng bộ khung focus Dark mode.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Cân bằng luật chơi Đấu Trường Live: tự động đảo thứ tự đáp án theo từng thí sinh, mở đáp án công bằng theo đồng thuận hoặc hết 12s, và trừ điểm khi chọn sai trong Kahoot/Race.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Đấu Trường Live (/arena) chạy trên Cloudflare Durable Object (QuizRoomDO WebSocket) với 2 chế độ Đấu từng câu (Kahoot) và Đua cả đề (Quizizz), hỗ trợ mời bạn qua Direct và khách nhập tên.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Tìm kiếm Ngữ nghĩa AI (Cloudflare Vectorize) giúp tìm kiếm câu hỏi & lý thuyết theo ý nghĩa với giao diện kết xuất LaTeX/Hóa học mượt mà.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt R2 TTS Audio Cache & OpenGraph Link Preview (/og) cho link chia sẻ bộ đề đẹp mắt và nghe lý thuyết nhanh chóng hơn.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp Direct Ôn Thi & Chấm xanh Online Realtime qua Durable Object (RealtimeHub WebSocket + Hibernation) kèm chuông thông báo tức thì và Web Push ổn định.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Chuyển đổi toàn diện hạ tầng dữ liệu sang Cloudflare Paid Stack (D1, R2 CDN, KV, Cron Triggers), giảm độ trễ cache giúp BXH/lượt làm cập nhật gần như tức thì và bổ sung nút Đóng web bảo trì nhanh trong Cổng Metrics Admin.',
      },
    ],
  },
  {
    date: '27/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Tuyển tập bộ đề có học thử miễn phí các đề đầu và mở khóa trọn bộ tiện lợi qua VietQR (tích hợp mã đối soát MUA-XXXX, xác nhận thanh toán và thông báo chuông tự động khi mở khóa).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Hoàn thiện bộ lọc riêng cho tab Học phần, tìm kiếm & lọc Tuyển tập, Xóa (Admin) bài lý thuyết, Chia sẻ hồ sơ cá nhân, Rich Link Preview trong Direct Ôn Thi, ?tab= cho BXH và thanh chuyển trang cho 5 trang thông tin.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tách Kho Học Liệu thành 4 tab (Đề thi, Tuyển tập, Học phần, Lý thuyết) và đồng bộ URL Query (?tab=...) cho cả Học phần lẫn Hồ sơ cá nhân (stats, drafts, saved, my-quizzes, history, wrong-bank).',
      },
    ],
  },
  {
    date: '26/12/2026',
    entries: [
      {
        tag: 'Nâng cấp',
        text: 'Gộp Kho đề & Lý thuyết thành trang Học phần 2 tab (Bộ đề thi / Tóm tắt Lý thuyết), thêm tính năng Ghim học phần của tôi trên Trang chủ & Học phần, và đưa mục Cá nhân lên Navbar.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng In kết quả làm bài / Xuất PDF chi tiết ở cả màn hình sau khi nộp bài và modal xem lại lịch sử (hỗ trợ đầy đủ 5 dạng câu hỏi, công thức KaTeX/mhchem và tùy chọn kèm/ẩn giải thích chi tiết).',
      },
    ],
  },
  {
    date: '25/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Thêm Cổng Metrics Admin (/admin/metrics) tối ưu 0-Egress qua R2 CDN để theo dõi người online, nhịp học tập 0h–23h, tăng trưởng 14/30 ngày và top học phần/bộ đề hot nhất tuần.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng Chọn nhiều & Sửa hàng loạt trong tab "Bộ đề tôi tạo" (hỗ trợ cả dạng Bảng và Thẻ: đổi trạng thái chia sẻ, lưu trữ, thời gian làm bài, học phần, độ khó, mục đích, trộn câu/đảo đáp án và xóa hàng loạt).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Nâng cấp Trang chủ với Mini Quiz thử tài 3 câu nhanh ngay trên Hero Banner, 3 Thẻ lật 3D "Bẫy mùa thi & Mẹo nhớ 5 giây", dải Nhận xét từ Cộng đồng và Phân tích điểm yếu kèm nút ôn nhanh trên Dashboard.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đưa nút Đánh giá & Góp ý Web (AppReviewsModal) ra Trang chủ, Footer và thêm banner mời đánh giá tinh tế sau khi hoàn thành bài thi.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đồng bộ số lượt làm thực tế giữa BXH lớp học và Trang chi tiết đề, đồng thời bổ sung Cron Trigger tự động cập nhật số lượt làm & đánh giá lên R2 CDN.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Khắc phục giới hạn 1.000 dòng trên Bảng xếp hạng và Phần thưởng tuần bằng phân trang đầy đủ lượt làm bài, đồng thời ưu tiên đọc danh mục đề từ R2 CDN để giảm tải truy vấn.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Mở rộng phần thưởng Bảng Xếp Hạng Tuần lên Top 10: thêm khung Avatar Sapphire (Top 4–5) & Amethyst (Top 6–10), danh hiệu vinh danh và thẻ chúc mừng trên BXH.',
      },
      {
        tag: 'Giao diện',
        text: 'Làm nổi bật trạng thái "Đã làm" (viền xanh dịu nhẹ & badge tương phản cao) đồng bộ trên Kho đề, Trang cá nhân (Đã lưu & Bộ đề tôi tạo) và Trang chi tiết đề; bổ sung nút Nhân bản, Hype & Xóa đề ngay trong trang chi tiết.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Thêm hộp thoại xác nhận khi bấm Thi thử/Ôn luyện lúc đang có bài làm dở chưa nộp (kèm badge số câu đã làm trên thẻ chế độ) để tránh mất nháp do bấm nhầm.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm thanh tìm kiếm thành viên theo tên, lớp hoặc trường ngay trong Bảng Xếp Hạng (giữ nguyên thứ hạng thật #1, #2, #3... trên tất cả các tab và gợi ý hồ sơ ngoài BXH).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng Tìm kiếm thành viên / tác giả trên Trang chủ và trong Direct Ôn Thi (tối ưu truy vấn nhẹ Egress), đồng thời hỗ trợ tìm đề theo tên tác giả.',
      },
      {
        tag: 'Giao diện',
        text: 'Bổ sung trọn bộ 16 icon học phần phiên bản nền sáng pastel (Light Mode) tự động chuyển đổi đồng bộ theo theme Sáng/Tối.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Sửa tin nhắn văn bản và Thu hồi tin nhắn (đồng bộ Realtime tức thì) trong khung chat Direct Ôn Thi.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hệ thống âm thanh tương tác nhẹ nhàng (Micro-SFX) bằng Web Audio API khi chọn đáp án, lật thẻ Flashcard, lưu/Hype đề và ăn mừng điểm cao (>= 8.5), kèm nút bật/tắt nhanh trên thanh công cụ.',
      },
      {
        tag: 'Giao diện',
        text: 'Thêm giao diện mới "petal" (Ariana Era — 1950s Silver-Gelatin Film & a petal in the pavement) với nền trắng bạc ngọc trai lạnh, tiêu đề serif cổ điển, nút đen mực ảnh phim ánh hồng cánh hoa và hiệu ứng cánh hoa rơi nhẹ.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thông báo tức thì tới tác giả & Admin khi có người báo cáo câu hỏi sai, kèm nút mở thẳng trình chỉnh sửa bộ đề.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp Modal Hồ sơ cá nhân & Gemini API Key với bố cục 2 cột rộng rãi và nút "Lưu & Thoát"; đồng bộ giao diện thẻ đề ở Trang cá nhân theo chuẩn QuizCard.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Sửa lỗi tải tin nhắn cũ trong Direct Ôn Thi (hỗ trợ tải thêm tin cũ theo từng cuộc trò chuyện) và khôi phục sắp xếp chính xác bộ lọc "Đề thi phổ biến nhất" trên Trang chủ.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Bổ sung 5 sticker chat mới vào bộ Sticker Ôn Thi HNUE (Hé lô, Thanh iuu, Lừa đấy :), Super cobra!, Giỏi vậy má!?).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp hạ tầng tải đề & lý thuyết công khai qua Cloudflare R2 JSON CDN (cdn.iamjulies.id.vn), tăng tốc tải trang tức thì và tự động đồng bộ khi có đề mới.',
      },
    ],
  },
  {
    date: '24/12/2026',
    entries: [
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp hiển thị lời giải chi tiết tự động xuống dòng theo từng bước/nhận định ở cả AI Prompt và bộ render Toán/Hóa.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Áp dụng điều kiện ghi danh Bảng xếp hạng (Tuần, Toàn thời gian & Theo học phần): chỉ xếp hạng và trao danh hiệu cho thành viên đạt điểm trung bình từ 4.00 trở lên.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Chuyển đổi domain chính thức sang hnue-quiz.iamjulies.id.vn kèm chuyển hướng 301 tự động từ các đường dẫn cũ.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm nút "Chọn đề ngẫu nhiên" tại Kho đề thi (ưu tiên bốc trong nhóm đề chưa từng làm theo bộ lọc hiện tại).',
      },
    ],
  },
  {
    date: '23/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt tính năng Tuyển tập / Thư mục bộ đề (quiz_collections) giúp gom các bộ đề liên quan thành series có thứ tự, theo dõi tiến độ "Đã làm X/Y đề" và nút "Làm đề tiếp theo".',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp toàn diện theme GUTS (spilled) theo phong cách pop-punk / collage Y2K: vết sơn tím-đỏ chảy, dây chuyền bạc G U T S, sticker collage, giấy xé rách, băng dính washi, kẹp giấy, kim băng và Footer minh họa 2 góc.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp giao diện theme SOS với ảnh nền đại dương đêm trăng, hiệu ứng mã Morse nhấp nháy, vòng radar, phao cứu sinh lắc nhẹ và dải sóng biển ngăn cách.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp Footer chế độ Noel \'26 với dải lá thông & dây đèn LED nhấp nháy, minh họa 3D Giáng Sinh hai góc, bóng xe tuần lộc trên bầu trời đêm và lớp tuyết phủ chân trang.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tinh giản và chuẩn hóa bộ sinh AI Prompt theo đúng ngữ cảnh học phần (lọc quy tắc thừa chéo môn, bỏ lặp trùng và đồng bộ giải thích Tiếng Anh), giúp Prompt gọn nhẹ và tập trung hơn.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng ngưỡng chia lượt tạo đề lên > 40 câu (tối đa ~40 câu/lượt), giữ nguyên chủ đề trọng tâm xuyên suốt các lượt và bổ sung bước tự kiểm tra từ tuyệt đối trước khi xuất JSON.',
      },
      {
        tag: 'Giao diện',
        text: 'Tinh gọn thanh chọn chế độ ở trang Soạn đề, bỏ nút trùng lặp và đặt Copy Prompt (Free vô hạn) làm chế độ mặc định đầu tiên.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Bảng xếp hạng theo bộ đề chỉ vinh danh các lượt làm đạt từ 4.00 điểm trở lên (lịch sử cá nhân vẫn lưu đầy đủ mọi lượt thi).',
      },
    ],
  },
  {
    date: '22/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Gắn video hướng dẫn tạo đề trực quan ngay tại trang Soạn đề & Copy Prompt (mở dạng modal nhẹ chỉ tải khi bấm xem).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tối ưu tốc độ tải & bộ nhớ đệm thông minh trên Trang cá nhân, Chấm OMR và Hồ sơ người dùng.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp trình nghe Lý thuyết với giọng AI Microsoft Edge Neural miễn phí không giới hạn, tối ưu Gemini TTS (3.500 ký tự/đoạn) và tự chuyển giọng mượt mà khi hết quota.',
      },
    ],
  },
  {
    date: '21/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Thêm công cụ Tính điểm Học phần (0.1×CC + 0.3×GK + 0.6×CK) & GPA hệ 4 chuẩn HNUE (/gpa), kèm Goal Seek và chẩn đoán mất điểm sau khi nộp bài.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Thông báo đẩy (Web Push API) trên điện thoại và máy tính — nhận tin nhắn Direct & thông báo học tập ngay cả khi đã đóng trình duyệt.',
      },
      {
        tag: 'Giao diện',
        text: 'Ra mắt giao diện Giáng Sinh "Noel \'26" với nền đêm Bắc Âu, dây đèn nhấp nháy và hiệu ứng tuyết rơi mượt mà.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm mục "Người lạ / Tin nhắn chờ" trong Direct Ôn Thi (nhắn tin cho người đang Follow tối đa 1 tin/24h cho tới khi phản hồi) và nút Đánh giá / Gửi Feedback kiểu CH Play trên Hồ sơ.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Trang chủ ưu tiên "Đề thi phổ biến nhất", hỗ trợ nhảy tới câu chỉ định khi soạn đề dài và tối ưu thu gọn danh sách Lý thuyết trên điện thoại.',
      },
    ],
  },
  {
    date: '20/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ôn nhanh Flashcard 3D từ Ngân hàng câu sai (ưu tiên câu sai nhiều lần, hỗ trợ đủ 5 dạng câu hỏi & phím tắt).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thống kê "Câu hỏi hay sai nhất" cho tác giả bộ đề: xem tỉ lệ sai, đáp án sai hay bị chọn và nhảy nhanh tới câu cần sửa.',
      },
    ],
  },
  {
    date: '19/12/2026',
    entries: [
      {
        tag: 'Giao diện',
        text: 'Nâng cấp tiêu đề Editorial (Newsreader), thêm biểu tượng minh họa theo nhóm môn học trên thẻ Học phần và chế độ học Flashcard 3D cho câu hỏi đã lưu.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Mở rộng thêm 2 dạng câu hỏi mới: Chọn nhiều đáp án đúng (Checkbox) và Ghép nối Dropdown (hỗ trợ đầy đủ soạn đề, AI sinh đề, làm bài, lưu nháp, xem lại & in PDF).',
      },
    ],
  },
  {
    date: '18/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Bộ công cụ làm bài thi nâng cao: bút nhớ Highlight nhiều màu bảo vệ công thức Toán/Hóa, gạch bỏ phương án loại trừ và giấy nháp nhanh.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Phân loại & lọc đề thi, bài tóm tắt lý thuyết song ngữ Tiếng Việt / Tiếng Anh (VI / EN) cho sinh viên hệ K và học phần Tiếng Anh 1–5.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hai chế độ soạn đề tách biệt (Học bài mới tự tắt đảo câu/đáp án & Kiểm tra), kèm badge phân loại và bộ lọc nhanh tại Kho đề.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tùy chỉnh tỉ lệ Dễ/TB/Khó kèm tự gắn mác độ khó bộ đề, gợi ý form chuẩn theo môn, chia lượt sinh đề dài (> 25 câu) & tối ưu AI môn Toán/Ma trận (MATH160).',
      },
    ],
  },
  {
    date: '17/12/2026',
    entries: [
      {
        tag: 'Giao diện',
        text: 'Nâng cấp Bảng Vàng Tri Ân (Podium Top 3, tiến độ Server tháng, Góc Lời Nhắn) & Khối Vinh danh Tuần trước 3 cột.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Bảng Vàng Tiếp Sức trên Bảng xếp hạng & xác nhận Mời gói mì tự động qua VietQR / SePay.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đồng bộ Gemini API Key cá nhân xuyên thiết bị theo tài khoản & kiểm tra key trực tiếp trong Cài đặt.',
      },
    ],
  },
  {
    date: '16/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Đăng nhập / đăng ký nhanh bằng tài khoản Google (OAuth) & tự đồng bộ tên, ảnh đại diện.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Trạng thái Online/Offline & "Hoạt động X phút trước" toàn server kiểu Messenger.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hệ thống kiểm duyệt tự động khi công khai bộ đề.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đổi mốc biến động tăng/hạ hạng trên Bảng xếp hạng sang chu kỳ 24h.',
      },
      {
        tag: 'Giao diện',
        text: 'Thiết kế lại màn hình Kết quả bài làm (Score Ring) & bổ sung 14 huy hiệu mới (gồm huy hiệu Bí ẩn).',
      },
      {
        tag: 'Giao diện',
        text: 'Tối giản trang Hồ sơ cá nhân với 4 thẻ KPI tương tác & 4 tab cốt lõi.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng ủng hộ tự nguyện "Mời dev gói mì" qua VietQR.',
      },
    ],
  },
  {
    date: '15/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Direct Ôn Thi (chat 2 chiều realtime bằng câu thoại preset & đính kèm bộ đề).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Tiếng chuông thông báo ("ting!") & Web Push trên trình duyệt.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Luồng Quên mật khẩu & đặt lại mật khẩu (/reset-password).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Chuyển domain chính sang Cloudflare Pages (hnue-quiz.pages.dev) & URL sạch chuẩn SEO.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Mở khóa Sửa/Xóa học phần tự tạo & nâng cấp Creator Workspace.',
      },
    ],
  },
  {
    date: '14/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt HNUE Quiz Wrapped (Poster 1080×1920 + bản Gold Champion).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Streak Heatmap kiểu GitHub, Khiên Bảo vệ Chuỗi, Lưu câu hỏi học thuộc & Đeo huy hiệu lên BXH.',
      },
    ],
  },
  {
    date: '08–09/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ đủ 3 dạng đề chuẩn THPT 2025 (ABCD, Đúng/Sai, Trả lời ngắn) trên Web & Phiếu chấm Camera OMR.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp HNUE Quiz thành PWA cài đặt như App trên điện thoại & máy tính.',
      },
      {
        tag: 'Giao diện',
        text: 'Thêm 6-tab Bottom Bar mobile & chế độ sửa JSON hàng loạt.',
      },
    ],
  },
  {
    date: '06–07/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'In PDF đề thi & Ngân hàng câu sai chuẩn công thức Toán/Hóa.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Prompt AI chuyên sâu theo từng học phần & thông báo realtime bạn bè.',
      },
    ],
  },
];

export const ChangelogPage: React.FC = () => {
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link
          to="/homepage"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay về trang chủ
        </Link>
      </div>

      {/* Header Banner */}
      <section
        className={`rounded-3xl border p-6 shadow-lg sm:p-8 ${
          isLoveTheme
            ? 'border-pink-200 bg-gradient-to-br from-pink-100 via-rose-50 to-sky-100 text-[#3b1d36]'
            : 'border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 text-white dark:border-slate-800'
        }`}
      >
        <div
          className={`mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            isLoveTheme
              ? 'border border-pink-200 bg-white/85 text-pink-700'
              : 'bg-white/15 text-white backdrop-blur-xs'
          }`}
        >
          {isLoveTheme ? (
            <Heart className="h-3.5 w-3.5 fill-pink-500 text-pink-500" />
          ) : (
            <History className="h-3.5 w-3.5 text-amber-300" />
          )}
          Lịch sử phát triển
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Nhật ký cập nhật HNUE Quiz
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          Theo dõi các tính năng, cải tiến hiệu năng và nâng cấp giao diện mới nhất trên nền tảng.
        </p>
      </section>

      {/* Timeline */}
      <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs sm:p-7 dark:border-slate-800 dark:bg-slate-900/95 love:border-pink-200 love:bg-[#fffbfc]">
        <div className="relative space-y-8 before:absolute before:top-2 before:bottom-2 before:left-[7px] before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800 love:before:bg-pink-200">
          {CHANGELOG_RELEASES.map((release, idx) => (
            <div key={release.date} className="relative pl-7">
              <span
                className={`absolute top-1 left-0 flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-white dark:ring-slate-900 love:ring-[#fffbfc] ${
                  idx === 0
                    ? 'bg-indigo-600 love:bg-pink-500'
                    : 'bg-slate-300 dark:bg-slate-700 love:bg-pink-300'
                }`}
              />

              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white love:text-[#3b1d36]">
                  <Calendar className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
                  {release.date}
                </span>
                {idx === 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-extrabold text-white love:bg-pink-500">
                    <Sparkles className="h-2.5 w-2.5" /> Mới nhất
                  </span>
                )}
              </div>

              <ul className="space-y-2">
                {release.entries.map((entry, eIdx) => (
                  <li
                    key={`${release.date}-${eIdx}`}
                    className="flex flex-col gap-1.5 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:gap-2.5 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/40"
                  >
                    <span
                      className={`inline-flex w-fit shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${TAG_STYLE[entry.tag]}`}
                    >
                      {entry.tag}
                    </span>
                    <span className="leading-relaxed text-slate-700 dark:text-slate-200 love:text-[#3b1d36]">
                      {entry.text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <InfoPagesNav currentPath="/changelog" />
    </div>
  );
};
