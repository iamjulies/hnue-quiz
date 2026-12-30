export interface TetCountdownInfo {
  daysRemaining: number;
  isNewYearDays: boolean;
  label: string;
  shortLabel: string;
}

export interface TetFortune {
  id: string;
  rank: 'Đại Cát' | 'Thượng Cát' | 'Trung Cát' | 'Hanh Thông';
  title: string;
  verse: string;
  blessing: string;
  studyTip: string;
  luckyItem: string;
}

// Mùng 1 Tết Đinh Mùi 2027: Thứ Bảy, ngày 06/02/2027 (Dương lịch)
const TET_2027_YEAR = 2027;
const TET_2027_MONTH = 2;
const TET_2027_DAY = 6;

export function getTet2027Countdown(now: Date = new Date()): TetCountdownInfo {
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(TET_2027_YEAR, TET_2027_MONTH - 1, TET_2027_DAY);
  const daysRemaining = Math.round((targetUtc - todayUtc) / 86_400_000);

  if (daysRemaining > 0) {
    return {
      daysRemaining,
      isNewYearDays: false,
      label: `Còn ${daysRemaining} ngày nữa đến Tết Đinh Mùi '27`,
      shortLabel: `Tết '27 • Còn ${daysRemaining} ngày`,
    };
  }

  if (daysRemaining >= -2) {
    const mung = Math.abs(daysRemaining) + 1;
    return {
      daysRemaining,
      isNewYearDays: true,
      label: `Chúc Mừng Năm Mới Đinh Mùi 2027 • Mùng ${mung}`,
      shortLabel: `Mùng ${mung} Tết '27`,
    };
  }

  if (daysRemaining >= -9) {
    return {
      daysRemaining,
      isNewYearDays: false,
      label: 'Khai xuân Đinh Mùi 2027 • Vạn Sự Như Ý',
      shortLabel: "Xuân Đinh Mùi '27",
    };
  }

  return {
    daysRemaining,
    isNewYearDays: false,
    label: 'Xuân Đinh Mùi 2027 • Học Tập Hanh Thông',
    shortLabel: "Tết '27",
  };
}

export const TET_FORTUNES: TetFortune[] = [
  {
    id: 'khai-but-sinh-hoa',
    rank: 'Đại Cát',
    title: 'Khai Bút Sinh Hoa',
    verse: 'Đầu xuân mở sách nét chữ tươi,\nLàm đề một mạch điểm chín mười.',
    blessing:
      'Vía học giỏi đang tụ về rất mạnh! Năm Đinh Mùi này mọi bài kiểm tra khó nhằn đều sẽ hóa nhẹ tênh.',
    studyTip: 'Khai bút ngay với 1 đề Ôn tập 10–15 câu để lấy vía chuẩn xác đầu năm.',
    luckyItem: 'Bút bi mực xanh + 1 đề A+',
  },
  {
    id: 'de-tu-vao-ngay',
    rank: 'Thượng Cát',
    title: 'Ôn Đâu Trúng Đó',
    verse: 'Gặp câu hóc búa vẫn bình tâm,\nNhờ chăm cày trước chẳng ngại ngần.',
    blessing:
      'Những chương bạn từng bỏ công ghi chú kỹ sẽ bất ngờ xuất hiện đúng lúc cần nhất trong phòng thi.',
    studyTip: 'Mở lại mục Tóm tắt Lý thuyết để rà nhanh 3 ý cốt lõi trước khi bấm làm bài.',
    luckyItem: 'Sổ tay Lý thuyết & Highlight vàng',
  },
  {
    id: 'latex-sang-suot',
    rank: 'Đại Cát',
    title: 'Biến Đổi Thần Tốc',
    verse: 'Tích phân, ma trận hay phương trình,\nNhìn qua một lượt rõ rành rành.',
    blessing:
      'Tư duy tính toán đầu năm cực kỳ sáng suốt — đọc kỹ từng dấu trừ và hệ số là điểm tròn 10.',
    studyTip: 'Thử sức 1 đề tính toán ngắn và rà lại kỹ từng bước giải thích chi tiết.',
    luckyItem: 'Máy tính bỏ túi bấm đâu trúng đó',
  },
  {
    id: 'sach-bong-cau-sai',
    rank: 'Hanh Thông',
    title: 'Sạch Bóng Câu Sai',
    verse: 'Lỗi cũ hôm qua khép lại rồi,\nNăm mới tinh tươm tiến lên thôi.',
    blessing:
      'Quẻ báo hiệu đây là thời điểm vàng để biến các lỗi hay nhầm thành điểm cộng chắc chắn.',
    studyTip: 'Ghé Ngân hàng câu sai và dọn sạch ít nhất 5 câu đang tồn đọng.',
    luckyItem: 'Chuỗi Streak xanh mướt',
  },
  {
    id: 'top-bang-vang',
    rank: 'Thượng Cát',
    title: 'Đề Danh Bảng Vàng',
    verse: 'Đấu Trường rộn rã tiếng reo vang,\nBình tĩnh ra đòn giữ vững hàng.',
    blessing:
      'Tốc độ đọc đề và phản xạ của bạn năm nay tăng vọt — sẵn sàng bứt top cùng hội bạn.',
    studyTip: 'Rủ thêm 1 người bạn vào Đấu Trường Live làm 1 trận giao hữu đầu xuân.',
    luckyItem: 'Thẻ x2 điểm đúng lúc nhất',
  },
  {
    id: 'tri-nho-ben-bi',
    rank: 'Trung Cát',
    title: 'Mưa Dầm Thấm Lâu',
    verse: 'Mỗi ngày mười phút chẳng quá nhiều,\nGom góp quanh năm vững mọi điều.',
    blessing:
      'Không cần thức khuya dồn nén — chỉ cần giữ nhịp đều đặn mỗi ngày, kiến thức sẽ tự khắc ăn sâu.',
    studyTip: 'Đặt mục tiêu tuần vừa sức trong Hồ sơ cá nhân để giữ chuỗi Streak dài lâu.',
    luckyItem: 'Ly trà ấm trên bàn học',
  },
  {
    id: 'ngoai-ngu-nhay-ben',
    rank: 'Hanh Thông',
    title: 'Bắt Sóng Từ Vựng',
    verse: 'Đọc hiểu, ngữ pháp chẳng làm khó,\nNghe qua một lượt hiểu ý ngay.',
    blessing:
      'Phản xạ đọc hiểu và từ vựng năm mới cực nhạy — càng làm nhiều đề càng thấy tự tin.',
    studyTip: 'Luyện thêm 1 đoạn đọc hoặc bài nghe ngắn ở chế độ Ôn tập kèm Transcript.',
    luckyItem: 'Tai nghe tập trung + Nhạc Lo-fi nhẹ',
  },
  {
    id: 'an-khang-mua-thi',
    rank: 'Đại Cát',
    title: 'Tâm An Trí Sáng',
    verse: 'Ăn ngon ngủ đủ lòng thảnh thơi,\nBước vào phòng thi rạng nụ cười.',
    blessing:
      'Sức khỏe dồi dào, tinh thần thư thái — nền tảng vững nhất để bạn gặt hái GPA hay điểm thi mơ ước.',
    studyTip: 'Nghỉ giải lao 5 phút giữa các phiên ôn, uống đủ nước và giữ mắt thư giãn.',
    luckyItem: 'Giấc ngủ đủ 7–8 tiếng trước ngày thi',
  },
];

export function drawRandomTetFortune(excludeId?: string | null): TetFortune {
  const pool =
    excludeId && TET_FORTUNES.length > 1
      ? TET_FORTUNES.filter((item) => item.id !== excludeId)
      : TET_FORTUNES;
  return pool[Math.floor(Math.random() * pool.length)] ?? TET_FORTUNES[0];
}
