import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Calendar, ChevronDown, Heart, History, Sparkles } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useStudyTrack } from '../lib/studyTrack';
import { usePageMeta } from '../lib/pageMeta';
import { InfoPagesNav } from '../components/InfoPagesNav';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';

type ChangelogTag = 'Tính năng mới' | 'Nâng cấp' | 'Sửa lỗi' | 'Giao diện';
type TagFilter = 'all' | ChangelogTag;

interface ChangelogEntry {
  tag: ChangelogTag;
  text: string;
}

interface ChangelogRelease {
  date: string;
  entries: ChangelogEntry[];
}

const DEFAULT_VISIBLE_RELEASES = 6;

const TAG_STYLE: Record<ChangelogTag, string> = {
  'Tính năng mới':
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700',
  'Nâng cấp':
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 love:border-sky-200 love:bg-sky-50 love:text-sky-700',
  'Sửa lỗi':
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 love:border-rose-200 love:bg-rose-50 love:text-rose-700',
  'Giao diện':
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 love:border-rose-200 love:bg-rose-50 love:text-rose-700',
};

const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    date: '30/12/2026',
    entries: [
      {
        tag: 'Giao diện',
        text: "Ra mắt giao diện lễ hội Tết Đinh Mùi (Tết '27) với chất liệu đỏ sơn mài trầm kết hợp viền ánh vàng kim Liquid Glass, họa tiết nhánh mai/đào và lồng đèn tối giản, cùng hiệu ứng cánh hoa mai/đào rơi tự động chuyển sang chế độ tập trung tối giản khi đang làm bài hoặc thi đấu Arena.",
      },
      {
        tag: 'Tính năng mới',
        text: "Bổ sung bộ đếm ngược Tết Đinh Mùi '27 (06/02/2027), tính năng Rút quẻ học tập & Mở lì xì đầu xuân ngay trên Trang chủ và chân trang, cùng hiệu ứng pháo hoa vàng kim mini khi đạt điểm cao ở giao diện Tết '27.",
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt tính năng Nghe hiểu (Listening) chuẩn chứng chỉ Quốc tế ngay trên khung đề thi: trình phát Audio tích hợp chỉnh tốc độ 0.85x / 1.0x / 1.15x, tự khóa tua nhanh & giới hạn lượt nghe ở chế độ Thi thử, đồng thời mở khóa tua tự do và Transcript đối chiếu ở chế độ Ôn tập hoặc sau khi nộp bài.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Nâng cấp trình Soạn đề với công cụ Thêm Audio Listening cho phép tải file .mp3 có sẵn hoặc dán kịch bản hội thoại đa nhân vật (Man / Woman / Speaker A / B) để tạo giọng đọc AI tự nhiên (Anh-Mỹ / Anh-Anh) chỉ bằng một chạm, cùng bộ mẫu AI tạo đề TOEIC Listening (Part 1–4), PET Listening và VSTEP Listening.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt không gian học tập thứ 3 — Eng Quiz (eng-quiz.iamjulies.id.vn) dành cho chứng chỉ Tiếng Anh Quốc tế với 5 môn khởi đầu: Cambridge PET (B1), TOEIC Reading, VSTEP (B1–C1), IELTS Reading và Ngữ pháp & Từ vựng B1–C1, kết nối xuyên suốt với kho Tiếng Anh học thuật HNUE.',
      },
      {
        tag: 'Giao diện',
        text: 'Thiết kế bộ nhận diện Teal Emerald & Sky riêng cho Eng Quiz ở chế độ Sáng/Tối, bổ sung nút chọn Tiếng Anh QT trên thanh chuyển đổi 3 chế độ, trang Đăng ký/Cài đặt và thẻ xem trước OpenGraph riêng.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Mở rộng AI Soạn đề & Nội dung hằng ngày (Mini Quiz, Thẻ lật Bẫy mùa thi 3D) cho tiếng Anh: tự động chọn ngôn ngữ Tiếng Anh và bổ sung bộ nút gợi ý cấu trúc nhanh cho PET, TOEIC Part 5/6/7, VSTEP Reading và IELTS Reading.',
      },
    ],
  },
  {
    date: '29/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Thêm mục Video bài giảng trong Kho Học Liệu (tab Video riêng tách khỏi Lý thuyết) với lưới xem trước nhẹ mượt và trình phát YouTube 16:9 kèm ghi chú công thức; hỗ trợ đăng và chỉnh sửa Video ngay tại tab Thêm Video trên trang Soạn thảo.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Bổ sung mục "Dữ kiện / Hằng số đầu đề" (Nguyên tử khối, kí hiệu Hóa học, hằng số Vật lí kèm nút chèn mẫu nhanh) hiển thị xuyên suốt khi làm bài, thi đấu Arena và in thẳng hàng chuẩn đề thi Bộ GD&ĐT ngay dưới phần đầu đề.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ chia sẻ đường dẫn trực tiếp cho từng Tuyển tập bộ đề (/collection/:id) kèm nút Sao chép link trên thẻ tuyển tập, cửa sổ chi tiết và ảnh xem trước khi gửi qua mạng xã hội.',
      },
      {
        tag: 'Sửa lỗi',
        text: 'Đồng bộ trọn vẹn Mẫu in A4 (Đề thi, Phiếu tô OMR, Tóm tắt Lý thuyết và Ngân hàng câu sai) sang nhận diện THPT Quiz, hiển thị đúng nhãn Môn học & Khối lớp; khắc phục số lượng hiển thị tại các tab Môn học, Lý thuyết và Tuyển tập trên Kho Học Liệu.',
      },
      {
        tag: 'Giao diện',
        text: 'Ra mắt bộ nhận diện riêng cho THPT Quiz với logo mới, bảng màu Tím Hoàng Gia & Vàng Champagne ở chế độ Sáng/Tối mặc định, banner Đếm ngược ngày thi 2 tầng thoáng rộng và thẻ xem trước chia sẻ link đồng bộ thương hiệu.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Cô lập hoàn toàn nội dung theo chế độ học (Đại học HNUE ⇄ THPTQG): câu hỏi nhanh mỗi ngày, Thẻ lật 3D "Bẫy mùa thi", kho đề và danh sách phòng công khai Đấu Trường Live; đồng thời làm gọn thanh điều hướng trên máy tính.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Trang Cá nhân & Hồ sơ công khai nâng cấp theo mô hình Hybrid: giữ đồng bộ chung tài khoản, Chuỗi Streak & Khiên, Tủ Huy hiệu và Bạn bè, bổ sung nút chuyển phạm vi dữ liệu học tập (Chỉ theo hệ hiện tại | Tất cả).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt thanh chuyển đổi 3 chế độ (Đại học HNUE Quiz ⇄ THPT Quiz + Tiếng Anh sắp ra mắt) với tên miền riêng thpt-quiz.iamjulies.id.vn, giữ nguyên đăng nhập xuyên không gian, tách biệt hoàn toàn kho môn học, đề thi, lý thuyết, BXH, Đấu Trường Live và hỗ trợ phân loại Lớp 10 / 11 / 12 / Ôn thi THPTQG.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Cá nhân hóa Hệ học (Đại học HNUE / Ôn thi THPTQG 2025+) ngay khi đăng ký, trong Cài đặt và nút chuyển nhanh 1 chạm trên Trang chủ; bổ sung Đồng hồ Đếm ngược ngày thi THPTQG kèm các lối tắt vào kho đề, tính điểm Tốt nghiệp và Đấu Trường Live.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Nâng cấp chấm điểm chuẩn Quy chế Thi Tốt nghiệp THPT 2025+ (hiển thị chi tiết điểm Phần I • Phần II • Phần III, riêng Toán THPT tính 0,5đ/câu Trả lời ngắn) và ra mắt Không gian Tính điểm Tốt nghiệp THPT 2025+ & Quy đổi Tổ hợp Đại học ngay tại trang Tính điểm GPA (/gpa?mode=thpt).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Mở rộng hệ Ôn thi THPT Quốc gia (GDPT 2018 • Form 2025–2026) với 11 môn học chuẩn Bộ GD&ĐT, phạm vi lọc "🎒 Ôn thi THPTQG" tại Kho Học Liệu và bộ nút gợi ý ma trận 1 chạm chuẩn Đề Minh Họa (bao gồm Form Tiếng Anh THPT 40 câu).',
      },
      {
        tag: 'Sửa lỗi',
        text: 'Khắc phục tràn khung ngang trên màn hình điện thoại tại trang Đấu Trường Live và làm thoáng ô nhập tin nhắn trong Direct Ôn Thi.',
      },
      {
        tag: 'Giao diện',
        text: 'Làm gọn Tủ Huy hiệu thành tích mặc định hiển thị 4 huy hiệu tiêu biểu nhất (huy hiệu đang đeo, đã mở khóa độ hiếm cao và huy hiệu sắp đạt), kèm nút Xem tất cả / Thu gọn và bộ lọc danh mục mượt mà.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Đấu Trường Live bổ sung Túi Bí Ẩn & 7 Thẻ Kỹ Năng kiểu Quizizz cho cả chế độ Đấu từng câu và Đua cả đề (Nhân đôi điểm, 50/50, Bảo vệ chuỗi, Khiên phản đòn "Gậy ông đập lưng ông", Đóng băng có gõ phá băng, Mực mù lau màn hình và Cướp 200đ), kèm công tắc bật/tắt cho chủ phòng.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Nâng cấp công cụ Kiểm tra & Sửa lỗi thông minh cho cả Soạn đề và Chia sẻ Lý thuyết: phát hiện lỗi công thức Toán/Hóa thực tế, bảng Markdown lệch cột, khối chưa đóng, câu hỏi trùng lặp, kèm nút Sửa nhanh tự động (hỗ trợ Hoàn tác Ctrl+Z) và nhảy thẳng tới ô cần sửa.',
      },
    ],
  },
  {
    date: '28/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Không gian Âm thanh Tập trung ngay trên thanh công cụ (Mưa rơi, Nhạc Chill Jazz, Tiếng ồn nâu, Tiếng ồn trắng, Lửa trại ấm) kèm 4 gợi ý 1 chạm, hẹn giờ tự tắt, dùng được ngay cả khi đang thi và tự hạ âm lượng khi bật giọng đọc Lý thuyết.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Hợp nhất tính năng "Chia sẻ Lý thuyết" vào trang Soạn đề, gộp gọn 5 công cụ tạo đề trên cùng một thanh chọn, bổ sung tự động lưu nháp khi chuyển trang, nút Hoàn tác (Ctrl+Z / 40 bước) cho cả Soạn đề & Lý thuyết, và nút Quay lại ngẫu nhiên tại Vòng quay Chọn đề.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Đấu Trường Live hỗ trợ phòng Công khai / Riêng tư, danh sách "Phòng Đấu Trường đang Live", tùy chọn cho phép vào muộn và hộp thoại cảnh báo rõ thời gian/câu bỏ lỡ khi vào trận đang diễn ra.',
      },
      {
        tag: 'Giao diện',
        text: 'Đặt tab Học phần làm mặc định tại Kho Học Liệu (kèm số lượng Tuyển tập), nâng cấp thanh điều hướng nổi và đưa nút Cài đặt App vào thanh lối tắt Trang chủ.',
      },
      {
        tag: 'Sửa lỗi',
        text: 'Khắc phục tình trạng tràn chữ ở thẻ Flashcard dài, tự thu gọn thanh menu điều hướng khi nhấn chuyển mục và đồng bộ viền focus ở chế độ Tối.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp chất liệu kính Liquid Glass mượt mà cho thanh điều hướng (tách/hợp nút mượt khi rê chuột), hộp thoại, thanh chuyển tab trên cả 10 chủ đề giao diện và thêm tùy chọn "Giảm hiệu ứng kính (Chế độ siêu mượt)" trong Cài đặt.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Cân bằng luật chơi Đấu Trường Live: tự động đảo thứ tự đáp án theo từng thí sinh, mở đáp án công bằng khi mọi người trả lời xong hoặc hết 12 giây và trừ điểm khi chọn sai.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Đấu Trường Live thi đấu trực tiếp theo thời gian thực với 2 chế độ Đấu từng câu (kiểu Kahoot) và Đua cả đề (kiểu Quizizz), hỗ trợ mời bạn qua Direct Ôn Thi và vào phòng nhanh bằng tên hiển thị.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Tìm kiếm Ngữ nghĩa AI giúp tìm kiếm câu hỏi & bài lý thuyết theo ý nghĩa với hiển thị công thức Toán/Hóa rõ nét.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Bổ sung hiển thị xem trước đẹp mắt khi chia sẻ link bộ đề lên mạng xã hội và tối ưu tốc độ phát giọng đọc AI khi nghe Tóm tắt lý thuyết.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp Direct Ôn Thi, chấm xanh Online và thông báo đẩy tức thì, ổn định hơn.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp toàn diện hạ tầng dữ liệu giúp Bảng xếp hạng và số lượt làm cập nhật gần như tức thì.',
      },
    ],
  },
  {
    date: '27/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Tuyển tập bộ đề có học thử miễn phí các đề đầu và mở khóa trọn bộ tiện lợi qua VietQR (kèm mã đối soát giao dịch, xác nhận thanh toán và thông báo chuông tự động khi mở khóa).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tổ chức lại Kho Học Liệu thành 4 tab rõ ràng (Đề thi, Tuyển tập, Học phần, Lý thuyết) kèm bộ lọc riêng cho Học phần/Tuyển tập; bổ sung chia sẻ hồ sơ cá nhân, xem trước link đẹp trong Direct Ôn Thi và thanh chuyển nhanh giữa các trang thông tin.',
      },
    ],
  },
  {
    date: '26/12/2026',
    entries: [
      {
        tag: 'Nâng cấp',
        text: 'Thêm tính năng Ghim học phần của tôi trên Trang chủ & Kho Học Liệu, đồng thời đưa mục Cá nhân lên thanh điều hướng chính.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng In kết quả làm bài / Xuất PDF chi tiết ở màn hình sau khi nộp bài và cửa sổ xem lại lịch sử (hỗ trợ đầy đủ 5 dạng câu hỏi, công thức Toán/Hóa và tùy chọn kèm/ẩn giải thích).',
      },
    ],
  },
  {
    date: '25/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Thêm tính năng Chọn nhiều & Sửa hàng loạt trong mục "Bộ đề tôi tạo" (đổi trạng thái chia sẻ, lưu trữ, thời gian làm bài, học phần, độ khó, mục đích, trộn câu/đảo đáp án và xóa hàng loạt).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Nâng cấp Trang chủ với Mini Quiz thử tài 3 câu nhanh ngay trên banner đầu trang, 3 Thẻ lật 3D "Bẫy mùa thi & Mẹo nhớ 5 giây", dải Nhận xét từ Cộng đồng và Phân tích điểm yếu kèm nút ôn nhanh.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đưa mục Đánh giá & Góp ý Web ra Trang chủ, chân trang và thêm lời mời đánh giá nhẹ nhàng sau khi hoàn thành bài thi.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đồng bộ chính xác số lượt làm và thứ hạng trên toàn bộ Bảng xếp hạng và Trang chi tiết đề, giúp mọi lượt làm đều được ghi nhận đầy đủ và tải danh sách nhanh hơn.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Mở rộng phần thưởng Bảng Xếp Hạng Tuần lên Top 10: thêm khung Avatar Sapphire (Top 4–5) & Amethyst (Top 6–10), danh hiệu vinh danh và thẻ chúc mừng trên BXH.',
      },
      {
        tag: 'Giao diện',
        text: 'Làm nổi bật trạng thái "Đã làm" đồng bộ trên Kho đề, Trang cá nhân và Trang chi tiết đề; bổ sung nút Nhân bản, Hype & Xóa đề ngay trong trang chi tiết.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Thêm hộp thoại xác nhận khi bấm Thi thử/Ôn luyện lúc đang có bài làm dở chưa nộp (kèm số câu đã làm trên thẻ chế độ) để tránh mất nháp do bấm nhầm.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm thanh tìm kiếm thành viên theo tên, lớp hoặc trường ngay trong Bảng Xếp Hạng, Trang chủ và Direct Ôn Thi (giữ nguyên thứ hạng thật #1, #2, #3... và hỗ trợ tìm đề theo tên tác giả).',
      },
      {
        tag: 'Giao diện',
        text: 'Bổ sung trọn bộ 16 biểu tượng học phần phiên bản nền sáng pastel tự động chuyển đổi đồng bộ theo giao diện Sáng/Tối.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Sửa tin nhắn và Thu hồi tin nhắn tức thì trong khung chat Direct Ôn Thi, kèm bộ 5 sticker mới (Hé lô, Thanh iuu, Lừa đấy :), Super cobra!, Giỏi vậy má!?).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Bổ sung âm thanh phản hồi nhẹ nhàng khi chọn đáp án, lật thẻ Flashcard, lưu/Hype đề và ăn mừng điểm cao (≥ 8,5), kèm nút bật/tắt nhanh trên thanh công cụ.',
      },
      {
        tag: 'Giao diện',
        text: 'Thêm giao diện mới "petal" với nền trắng bạc ngọc trai lạnh, tiêu đề serif cổ điển, ánh hồng cánh hoa và hiệu ứng cánh hoa rơi nhẹ.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thông báo tức thì tới tác giả khi có người báo cáo câu hỏi sai, kèm nút mở thẳng trình chỉnh sửa bộ đề để xử lý.',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp cửa sổ Hồ sơ cá nhân & Gemini API Key với bố cục 2 cột rộng rãi và nút "Lưu & Thoát"; đồng bộ giao diện thẻ đề ở Trang cá nhân.',
      },
      {
        tag: 'Sửa lỗi',
        text: 'Khắc phục lỗi tải tin nhắn cũ trong Direct Ôn Thi (hỗ trợ tải thêm tin cũ theo từng cuộc trò chuyện) và sửa lỗi sắp xếp bộ lọc "Đề thi phổ biến nhất" trên Trang chủ.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tăng tốc độ tải kho đề thi và tài liệu tóm tắt lý thuyết công khai nhờ hệ thống phân phối nội dung tốc độ cao.',
      },
    ],
  },
  {
    date: '24/12/2026',
    entries: [
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp hiển thị lời giải chi tiết tự động xuống dòng theo từng bước/nhận định cho công thức Toán/Hóa và công cụ tạo đề AI.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Áp dụng điều kiện ghi danh Bảng xếp hạng (Tuần, Toàn thời gian & Theo học phần): chỉ xếp hạng và trao danh hiệu cho thành viên đạt điểm trung bình từ 4,00 trở lên.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Chuyển đổi tên miền chính thức sang hnue-quiz.iamjulies.id.vn kèm tự động chuyển hướng từ các địa chỉ cũ.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm nút "Chọn đề ngẫu nhiên" tại Kho đề thi (ưu tiên chọn trong nhóm đề chưa từng làm theo bộ lọc hiện tại).',
      },
    ],
  },
  {
    date: '23/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt tính năng Tuyển tập bộ đề giúp gom các bộ đề liên quan thành series có thứ tự, theo dõi tiến độ "Đã làm X/Y đề" và nút "Làm đề tiếp theo".',
      },
      {
        tag: 'Giao diện',
        text: 'Nâng cấp toàn diện giao diện GUTS (spilled) theo phong cách pop-punk / collage Y2K, SOS (đại dương đêm trăng cùng dải sóng biển) và chế độ Giáng Sinh Noel \'26 với dây đèn, tuần lộc và tuyết phủ chân trang.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tinh giản và chuẩn hóa AI Prompt theo đúng ngữ cảnh học phần, nâng giới hạn mỗi lượt tạo đề lên khoảng 40 câu và bổ sung bước tự kiểm tra chất lượng câu hỏi trước khi xuất đề.',
      },
      {
        tag: 'Giao diện',
        text: 'Tinh gọn thanh chọn chế độ ở trang Soạn đề, bỏ nút trùng lặp và đặt Copy Prompt (Miễn phí không giới hạn) làm chế độ mặc định đầu tiên.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Bảng xếp hạng theo bộ đề chỉ vinh danh các lượt làm đạt từ 4,00 điểm trở lên (lịch sử cá nhân vẫn lưu đầy đủ mọi lượt thi).',
      },
    ],
  },
  {
    date: '22/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Gắn video hướng dẫn tạo đề trực quan ngay tại trang Soạn đề & Copy Prompt (chỉ tải video khi bấm xem).',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tối ưu tốc độ tải trên Trang cá nhân, Chấm phiếu OMR và Hồ sơ người dùng.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Nâng cấp trình nghe Lý thuyết với giọng AI Microsoft Edge miễn phí không giới hạn, hỗ trợ đọc đoạn dài hơn và tự chuyển giọng mượt mà khi hết lượt.',
      },
    ],
  },
  {
    date: '21/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Thêm công cụ Tính điểm Học phần (0,1×CC + 0,3×GK + 0,6×CK) & GPA hệ 4 chuẩn HNUE, kèm tính điểm mục tiêu cần đạt và chẩn đoán mất điểm sau khi nộp bài.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ thông báo đẩy trên điện thoại và máy tính — nhận tin nhắn Direct & thông báo học tập ngay cả khi đã đóng trình duyệt.',
      },
      {
        tag: 'Giao diện',
        text: 'Ra mắt giao diện Giáng Sinh "Noel \'26" với nền đêm Bắc Âu, dây đèn nhấp nháy và hiệu ứng tuyết rơi mượt mà.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Thêm mục "Người lạ / Tin nhắn chờ" trong Direct Ôn Thi (nhắn tin cho người đang theo dõi tối đa 1 tin/24h cho tới khi phản hồi) và nút Đánh giá / Gửi góp ý trên Hồ sơ.',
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
        text: 'Thống kê "Câu hỏi hay sai nhất" giúp tác giả xem tỉ lệ sai, đáp án hay bị chọn nhầm và nhảy nhanh tới câu cần sửa.',
      },
    ],
  },
  {
    date: '19/12/2026',
    entries: [
      {
        tag: 'Giao diện',
        text: 'Nâng cấp tiêu đề phong cách biên tập (Newsreader), thêm biểu tượng minh họa theo nhóm môn học trên thẻ Học phần và chế độ học Flashcard 3D cho câu hỏi đã lưu.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Mở rộng thêm 2 dạng câu hỏi mới: Chọn nhiều đáp án đúng và Ghép nối từ danh sách thả xuống (hỗ trợ đầy đủ soạn đề, AI tạo đề, làm bài, lưu nháp, xem lại & in PDF).',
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
        text: 'Phân loại & lọc đề thi, bài tóm tắt lý thuyết song ngữ Tiếng Việt / Tiếng Anh (VI / EN) cho sinh viên hệ chuẩn và học phần Tiếng Anh 1–5.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hai chế độ soạn đề tách biệt (Học bài mới tự tắt đảo câu/đáp án & Kiểm tra), kèm nhãn phân loại và bộ lọc nhanh tại Kho đề.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Tùy chỉnh tỉ lệ Dễ/Trung bình/Khó kèm tự gắn nhãn độ khó bộ đề, gợi ý cấu trúc chuẩn theo môn & tự chia lượt tạo đề dài.',
      },
    ],
  },
  {
    date: '17/12/2026',
    entries: [
      {
        tag: 'Giao diện',
        text: 'Nâng cấp Bảng Vàng Tri Ân (Top 3, tiến độ duy trì hệ thống tháng, Góc Lời Nhắn) & Khối Vinh danh Tuần trước 3 cột.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt Bảng Vàng Tiếp Sức trên Bảng xếp hạng & xác nhận Mời gói mì tự động qua VietQR.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Hỗ trợ kiểm tra trực tiếp tình trạng Gemini API Key cá nhân ngay trong phần Cài đặt.',
      },
    ],
  },
  {
    date: '16/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Đăng nhập / đăng ký nhanh bằng tài khoản Google & tự đồng bộ tên, ảnh đại diện.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Trạng thái Online/Offline & "Hoạt động X phút trước" kiểu Messenger.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hệ thống kiểm duyệt tự động khi công khai bộ đề.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Đổi mốc biến động tăng/hạ hạng trên Bảng xếp hạng sang chu kỳ 24 giờ.',
      },
      {
        tag: 'Giao diện',
        text: 'Thiết kế lại màn hình Kết quả bài làm với vòng tròn điểm trực quan & bổ sung 14 huy hiệu mới (gồm huy hiệu Bí ẩn).',
      },
      {
        tag: 'Giao diện',
        text: 'Tối giản trang Hồ sơ cá nhân với 4 thẻ chỉ số học tập tương tác & 4 tab cốt lõi.',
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
        text: 'Ra mắt Direct Ôn Thi (nhắn tin trực tiếp kèm bộ đề đính kèm).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Tiếng chuông thông báo ("ting!") & thông báo đẩy trên trình duyệt.',
      },
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ Quên mật khẩu & đặt lại mật khẩu tài khoản.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Cải thiện tốc độ tải trang và đường dẫn ngắn gọn, dễ chia sẻ hơn.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Cho phép Sửa/Xóa học phần tự tạo và nâng cấp không gian soạn đề.',
      },
    ],
  },
  {
    date: '14/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Ra mắt HNUE Quiz Wrapped (áp phích tổng kết dọc sắc nét + bản Gold Champion).',
      },
      {
        tag: 'Tính năng mới',
        text: 'Lịch nhiệt chuỗi ngày học kiểu GitHub, Khiên Bảo vệ Chuỗi, Lưu câu hỏi học thuộc & Đeo huy hiệu lên BXH.',
      },
    ],
  },
  {
    date: '08–09/12/2026',
    entries: [
      {
        tag: 'Tính năng mới',
        text: 'Hỗ trợ đủ 3 dạng đề chuẩn GDPT 2025 (ABCD, Đúng/Sai, Trả lời ngắn) trên Web & Phiếu chấm Camera OMR.',
      },
      {
        tag: 'Nâng cấp',
        text: 'Hỗ trợ cài đặt HNUE Quiz như một ứng dụng độc lập trên điện thoại & máy tính.',
      },
      {
        tag: 'Giao diện',
        text: 'Thêm thanh điều hướng nhanh 6 mục trên điện thoại & chế độ chỉnh sửa câu hỏi hàng loạt.',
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
        text: 'AI Prompt chuyên sâu theo từng học phần & thông báo trực tiếp cùng bạn bè.',
      },
    ],
  },
];

export const ChangelogPage: React.FC = () => {
  const { theme } = useTheme();
  const { isThpt, isEnglish, brand } = useStudyTrack();
  const isLoveTheme = theme === 'girl_in_love';
  const [activeTag, setActiveTag] = useState<TagFilter>('all');
  const [showAllReleases, setShowAllReleases] = useState(false);

  usePageMeta(
    `Nhật Ký Cập Nhật | ${brand.name}`,
    `Theo dõi các tính năng, cải tiến trải nghiệm học tập và nâng cấp giao diện mới nhất trên ${brand.name}.`,
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const tagCounts = useMemo(() => {
    const counts: Record<TagFilter, number> = {
      all: 0,
      'Tính năng mới': 0,
      'Nâng cấp': 0,
      'Sửa lỗi': 0,
      'Giao diện': 0,
    };
    for (const rel of CHANGELOG_RELEASES) {
      for (const entry of rel.entries) {
        counts.all += 1;
        counts[entry.tag] += 1;
      }
    }
    return counts;
  }, []);

  const filteredReleases = useMemo(() => {
    if (activeTag === 'all') return CHANGELOG_RELEASES;
    return CHANGELOG_RELEASES.map((rel) => ({
      ...rel,
      entries: rel.entries.filter((e) => e.tag === activeTag),
    })).filter((rel) => rel.entries.length > 0);
  }, [activeTag]);

  const shouldCollapseOldReleases =
    activeTag === 'all' &&
    !showAllReleases &&
    filteredReleases.length > DEFAULT_VISIBLE_RELEASES;

  const visibleReleases = shouldCollapseOldReleases
    ? filteredReleases.slice(0, DEFAULT_VISIBLE_RELEASES)
    : filteredReleases;

  const hiddenReleaseCount = filteredReleases.length - visibleReleases.length;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 print:px-0 print:py-2">
      <div className="print:hidden">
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
        className={`rounded-3xl border p-6 shadow-lg sm:p-8 print:shadow-none ${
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
          Nhật ký cập nhật {brand.name}
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          Theo dõi các tính năng, cải tiến trải nghiệm học tập và nâng cấp giao diện mới nhất dành
          cho{' '}
          {isEnglish
            ? 'người học Tiếng Anh & ôn thi chứng chỉ'
            : isThpt
              ? 'học sinh THPT'
              : 'sinh viên'}{' '}
          trên nền tảng.
        </p>
      </section>

      {/* Filter Bar */}
      <div className="flex justify-center print:hidden">
        <LiquidSegmentedTabs
          justify="center"
          wrap
          variant="compact"
          pillRoundedClass="rounded-full"
          value={activeTag}
          onChange={setActiveTag}
          ariaLabel="Lọc nhật ký cập nhật theo loại"
          items={[
            { id: 'all', label: 'Tất cả', badge: tagCounts.all },
            { id: 'Tính năng mới', label: 'Tính năng mới', badge: tagCounts['Tính năng mới'] },
            { id: 'Nâng cấp', label: 'Nâng cấp', badge: tagCounts['Nâng cấp'] },
            { id: 'Sửa lỗi', label: 'Sửa lỗi', badge: tagCounts['Sửa lỗi'] },
            { id: 'Giao diện', label: 'Giao diện', badge: tagCounts['Giao diện'] },
          ]}
        />
      </div>

      {/* Timeline */}
      <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs sm:p-7 dark:border-slate-800 dark:bg-slate-900/95 love:border-pink-200 love:bg-[#fffbfc] print:border-0 print:bg-white print:p-2 print:shadow-none">
        <div className="relative space-y-8 before:absolute before:top-2 before:bottom-2 before:left-[7px] before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800 love:before:bg-pink-200">
          {visibleReleases.map((release, idx) => (
            <div key={release.date} className="relative pl-7 print:break-inside-avoid">
              <span
                className={`absolute top-1 left-0 flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-white dark:ring-slate-900 love:ring-[#fffbfc] ${
                  idx === 0 && activeTag === 'all'
                    ? 'bg-indigo-600 love:bg-pink-500'
                    : 'bg-slate-300 dark:bg-slate-700 love:bg-pink-300'
                }`}
              />

              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white love:text-[#3b1d36]">
                  <Calendar className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
                  {release.date}
                </span>
                {idx === 0 && activeTag === 'all' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-extrabold text-white love:bg-pink-500">
                    <Sparkles className="h-2.5 w-2.5" /> Mới nhất
                  </span>
                )}
              </div>

              <ul className="space-y-2">
                {release.entries.map((entry, eIdx) => (
                  <li
                    key={`${release.date}-${eIdx}`}
                    className="flex flex-col gap-1.5 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:gap-2.5 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/40 print:break-inside-avoid"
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

        {hiddenReleaseCount > 0 && (
          <div className="mt-6 flex justify-center border-t border-slate-100 pt-5 print:hidden dark:border-slate-800 love:border-pink-100">
            <button
              type="button"
              onClick={() => setShowAllReleases(true)}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 love:border-pink-200 love:bg-pink-50 love:text-pink-700"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              Xem thêm lịch sử cập nhật trước đó ({hiddenReleaseCount} mốc ngày)
            </button>
          </div>
        )}
      </section>

      <InfoPagesNav currentPath="/changelog" />
    </div>
  );
};
