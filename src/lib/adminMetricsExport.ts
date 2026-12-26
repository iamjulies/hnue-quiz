import type { Workbook, Worksheet } from 'exceljs';

export interface AdminExcelKpiSummary {
  exportedAtVn: string;
  dateKeyVn: string;
  online5m: number;
  online15m: number;
  online1h: number;
  online24h: number;
  activeInExamCount: number;
  totalUsers: number;
  newToday: number;
  new7d: number;
  totalQuizzes: number;
  totalQuestions: number;
  totalCourses?: number;
  activatedUsers?: number;
  todayAttempts: number;
  todayXp: number;
  weekAttempts: number;
  weekXp: number;
  totalAttempts: number;
  totalXp: number;
  avgScoreAll: number;
  avgScoreExam?: number;
  avgScoreStudy?: number;
  avgDurationSeconds?: number;
  paidDonationsVnd: number;
  paidDonationsMonthVnd?: number;
  paidDonationsCount?: number;
  pendingDonationsCount: number;
  openReportsCount: number;
  totalReportsCount: number;
}

export interface AdminExcelHourlyRow {
  slotLabel: string;
  attempts: number;
  users: number;
  xp: number;
  avgScore: number;
}

export interface AdminExcelDailyRow {
  label: string;
  newUsers: number;
  attempts: number;
  users: number;
  xp: number;
  donationsVnd: number;
}

export interface AdminExcelCourseRow {
  code: string;
  name: string;
  quizCount: number;
  attempts: number;
  xp: number;
  avgScore: number;
}

export interface AdminExcelQuizRow {
  shareCode: string;
  title: string;
  courseName: string;
  authorName: string;
  attempts: number;
  xp: number;
  avgScore: number;
  ratingAvg: number;
}

export interface AdminExcelExportPayload {
  kpi: AdminExcelKpiSummary;
  rolling24h: AdminExcelHourlyRow[];
  daily30: AdminExcelDailyRow[];
  topCourses: AdminExcelCourseRow[];
  topQuizzes: AdminExcelQuizRow[];
}

type ColumnFormat = 'text' | 'int' | 'decimal';

interface StyledTableSpec {
  sheetName: string;
  title: string;
  subtitle?: string;
  headers: string[];
  formats: ColumnFormat[];
  rows: (string | number)[][];
  summaryRow?: (string | number)[];
}

function getDisplayLength(val: unknown): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') {
    return val.toLocaleString('en-US', { maximumFractionDigits: 2 }).length + 1;
  }
  return String(val).length;
}

function buildStyledSheet(workbook: Workbook, spec: StyledTableSpec): Worksheet {
  const ws = workbook.addWorksheet(spec.sheetName);
  const colCount = spec.headers.length;

  // Row 1: Big Title
  const titleRow = ws.addRow([spec.title]);
  ws.mergeCells(1, 1, 1, colCount);
  titleRow.height = 28;
  const titleCell = titleRow.getCell(1);
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E293B' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };

  // Row 2: Subtitle (optional)
  if (spec.subtitle) {
    const subRow = ws.addRow([spec.subtitle]);
    ws.mergeCells(2, 1, 2, colCount);
    subRow.height = 18;
    const subCell = subRow.getCell(1);
    subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left' };
  }

  // Blank spacer row
  ws.addRow([]);

  // Header row
  const headerRow = ws.addRow(spec.headers);
  const headerRowNumber = headerRow.number;
  headerRow.height = 25;

  const thinBorder = {
    top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  };

  for (let c = 1; c <= colCount; c++) {
    const cell = headerRow.getCell(c);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: spec.formats[c - 1] === 'text' ? 'left' : 'right',
    };
    cell.border = thinBorder;
  }

  // Data rows
  spec.rows.forEach((rowData, rIdx) => {
    const row = ws.addRow(rowData);
    row.height = 20;
    const isZebra = rIdx % 2 === 1;

    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      const fmt = spec.formats[c - 1];
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
      if (isZebra) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = thinBorder;
      if (fmt === 'int') {
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (fmt === 'decimal') {
        cell.numFmt = '0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }
  });

  const lastDataRowNumber = headerRowNumber + spec.rows.length;

  // Optional summary / totals row
  if (spec.summaryRow) {
    const sumRow = ws.addRow(spec.summaryRow);
    sumRow.height = 22;
    for (let c = 1; c <= colCount; c++) {
      const cell = sumRow.getCell(c);
      const fmt = spec.formats[c - 1];
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE2E8F0' },
      };
      cell.border = thinBorder;
      if (fmt === 'int') {
        cell.numFmt = '#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (fmt === 'decimal') {
        cell.numFmt = '0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }
  }

  // Freeze header row
  ws.views = [{ state: 'frozen', ySplit: headerRowNumber }];

  // AutoFilter on header + data rows
  if (spec.rows.length > 0) {
    ws.autoFilter = {
      from: { row: headerRowNumber, column: 1 },
      to: { row: lastDataRowNumber, column: colCount },
    };
  }

  // Auto-fit column widths so numbers never render as ###
  for (let c = 0; c < colCount; c++) {
    let maxLen = getDisplayLength(spec.headers[c]) + 2;
    for (const r of spec.rows) {
      const len = getDisplayLength(r[c]);
      if (len > maxLen) maxLen = len;
    }
    if (spec.summaryRow) {
      const len = getDisplayLength(spec.summaryRow[c]);
      if (len > maxLen) maxLen = len;
    }
    ws.getColumn(c + 1).width = Math.min(54, Math.max(12, maxLen + 4));
  }

  return ws;
}

export async function exportAdminMetricsToExcel(
  payload: AdminExcelExportPayload,
): Promise<void> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'HNUE Quiz Admin';
  workbook.created = new Date();

  const { kpi, rolling24h, daily30, topCourses, topQuizzes } = payload;

  // Sheet 1: Tổng quan KPI
  const activationPct =
    kpi.totalUsers > 0 && kpi.activatedUsers !== undefined
      ? Math.round((kpi.activatedUsers / kpi.totalUsers) * 100)
      : 0;
  const kpiRows: Array<[string, number, string]> = [
    ['Đang Online (5 phút gần nhất)', kpi.online5m, 'Cập nhật qua last_seen_at'],
    ['Đang Online (15 phút gần nhất)', kpi.online15m, 'Người dùng hoạt động gần đây'],
    ['Đang Online (1 giờ gần nhất)', kpi.online1h, 'Phiên hoạt động trong 60 phút'],
    ['Đang Online (24 giờ gần nhất)', kpi.online24h, 'Active daily users (24h)'],
    ['Đang làm bài dở trong phòng thi', kpi.activeInExamCount, 'Có nháp quiz_drafts trong 30 phút qua'],
    ['Tổng số thành viên', kpi.totalUsers, `+${kpi.newToday} hôm nay • +${kpi.new7d} trong 7 ngày qua`],
    ...(kpi.activatedUsers !== undefined
      ? [['Thành viên đã kích hoạt (>= 1 bài)', kpi.activatedUsers, `${activationPct}% tổng tài khoản`] as [string, number, string]]
      : []),
    ...(kpi.totalCourses !== undefined
      ? [['Tổng số học phần', kpi.totalCourses, 'Đọc từ danh mục R2 CDN'] as [string, number, string]]
      : []),
    ['Tổng số bộ đề công khai', kpi.totalQuizzes, 'Đọc từ danh mục R2 CDN'],
    ['Tổng số câu hỏi', kpi.totalQuestions, 'Tổng câu hỏi trong các bộ đề công khai'],
    ['Lượt nộp bài hôm nay', kpi.todayAttempts, `${kpi.todayXp.toLocaleString('vi-VN')} XP hôm nay`],
    ['Tổng XP hôm nay', kpi.todayXp, 'Điểm kinh nghiệm tích lũy trong ngày'],
    ['Lượt nộp bài tuần này', kpi.weekAttempts, `${kpi.weekXp.toLocaleString('vi-VN')} XP tuần này`],
    ['Tổng XP tuần này', kpi.weekXp, 'Tính từ Thứ Hai đầu tuần (UTC+7)'],
    ['Tổng lượt thi toàn thời gian', kpi.totalAttempts, 'Các lượt thi thử & ôn luyện công khai'],
    ['Tổng XP toàn thời gian', kpi.totalXp, 'Tổng XP tích lũy toàn server'],
    ['Điểm trung bình toàn server', Number(kpi.avgScoreAll.toFixed(2)), 'Thang điểm 10'],
    ...(kpi.avgScoreExam !== undefined
      ? [['Điểm trung bình Thi thử', Number(kpi.avgScoreExam.toFixed(2)), 'Thang điểm 10'] as [string, number, string]]
      : []),
    ...(kpi.avgScoreStudy !== undefined
      ? [['Điểm trung bình Ôn luyện', Number(kpi.avgScoreStudy.toFixed(2)), 'Thang điểm 10'] as [string, number, string]]
      : []),
    ...(kpi.avgDurationSeconds !== undefined
      ? [['Thời lượng làm bài trung bình (giây)', Math.round(kpi.avgDurationSeconds), 'Tính trên các lượt có ghi nhận thời gian'] as [string, number, string]]
      : []),
    [
      'Tổng ủng hộ tiếp sức (VNĐ)',
      kpi.paidDonationsVnd,
      `${kpi.paidDonationsCount ?? 0} lượt thành công • ${kpi.pendingDonationsCount} giao dịch chờ duyệt`,
    ],
    ...(kpi.paidDonationsMonthVnd !== undefined
      ? [['Ủng hộ tiếp sức tháng này (VNĐ)', kpi.paidDonationsMonthVnd, 'Các giao dịch đã xác nhận trong tháng'] as [string, number, string]]
      : []),
    ['Báo lỗi câu hỏi tồn đọng', kpi.openReportsCount, `Tổng ${kpi.totalReportsCount} báo lỗi đã ghi nhận`],
  ];

  buildStyledSheet(workbook, {
    sheetName: 'Tổng quan KPI',
    title: 'BÁO CÁO METRICS HỆ THỐNG HNUE QUIZ',
    subtitle: `Thời điểm xuất báo cáo (giờ VN): ${kpi.exportedAtVn}`,
    headers: ['Chỉ số hệ thống', 'Giá trị', 'Ghi chú'],
    formats: ['text', 'int', 'text'],
    rows: kpiRows,
  });
  const sheet1 = workbook.getWorksheet('Tổng quan KPI');
  if (sheet1) {
    kpiRows.forEach((row, idx) => {
      if (row[0].startsWith('Điểm trung bình')) {
        sheet1.getRow(4 + idx).getCell(2).numFmt = '0.00';
      }
    });
  }

  // Sheet 2: Nhịp 24h gần nhất
  const total24hAttempts = rolling24h.reduce((s, r) => s + r.attempts, 0);
  const total24hXp = rolling24h.reduce((s, r) => s + r.xp, 0);
  const weighted24hScoreSum = rolling24h.reduce((s, r) => s + r.avgScore * r.attempts, 0);
  const avg24hScore = total24hAttempts > 0 ? weighted24hScoreSum / total24hAttempts : 0;
  const max24hUsersPerSlot = rolling24h.reduce((m, r) => Math.max(m, r.users), 0);

  buildStyledSheet(workbook, {
    sheetName: 'Nhịp 24h gần nhất',
    title: 'NHỊP HỌC TẬP 24 GIỜ GẦN NHẤT',
    subtitle: `Tính liên tục 24 mốc giờ đến ${kpi.exportedAtVn}`,
    headers: ['Khung giờ', 'Lượt nộp bài', 'Số người học', 'Tổng XP', 'Điểm TB'],
    formats: ['text', 'int', 'int', 'int', 'decimal'],
    rows: rolling24h.map((r) => [
      r.slotLabel,
      r.attempts,
      r.users,
      r.xp,
      Number(r.avgScore.toFixed(2)),
    ]),
    summaryRow: [
      'Tổng / TB 24h',
      total24hAttempts,
      max24hUsersPerSlot,
      total24hXp,
      Number(avg24hScore.toFixed(2)),
    ],
  });

  // Sheet 3: Tăng trưởng 30 ngày
  const tot30Users = daily30.reduce((s, r) => s + r.newUsers, 0);
  const tot30Attempts = daily30.reduce((s, r) => s + r.attempts, 0);
  const tot30Xp = daily30.reduce((s, r) => s + r.xp, 0);
  const tot30Don = daily30.reduce((s, r) => s + r.donationsVnd, 0);
  const max30ActiveUsersDay = daily30.reduce((m, r) => Math.max(m, r.users), 0);

  buildStyledSheet(workbook, {
    sheetName: 'Tăng trưởng 30 ngày',
    title: 'TĂNG TRƯỞNG 30 NGÀY GẦN NHẤT',
    subtitle: `Thống kê theo ngày (UTC+7) tính đến ${kpi.exportedAtVn}`,
    headers: ['Ngày', 'User mới', 'Lượt thi', 'Người học', 'Tổng XP', 'Donate VNĐ'],
    formats: ['text', 'int', 'int', 'int', 'int', 'int'],
    rows: daily30.map((d) => [d.label, d.newUsers, d.attempts, d.users, d.xp, d.donationsVnd]),
    summaryRow: [
      'Tổng 30 ngày (Max/ngày cột Người học)',
      tot30Users,
      tot30Attempts,
      max30ActiveUsersDay,
      tot30Xp,
      tot30Don,
    ],
  });

  // Sheet 4: Top Học phần
  buildStyledSheet(workbook, {
    sheetName: 'Top Học phần',
    title: 'THỐNG KÊ TOP HỌC PHẦN',
    subtitle: `Xếp hạng theo tổng lượt làm & XP (${kpi.exportedAtVn})`,
    headers: ['Mã học phần', 'Tên học phần', 'Số đề', 'Lượt làm', 'Tổng XP', 'Điểm TB'],
    formats: ['text', 'text', 'int', 'int', 'int', 'decimal'],
    rows: topCourses.map((c) => [
      c.code,
      c.name,
      c.quizCount,
      c.attempts,
      c.xp,
      Number(c.avgScore.toFixed(2)),
    ]),
  });

  // Sheet 5: Top Bộ đề Hot
  buildStyledSheet(workbook, {
    sheetName: 'Top Bộ đề Hot',
    title: 'THỐNG KÊ TOP BỘ ĐỀ HOT',
    subtitle: `Xếp hạng bộ đề công khai theo lượt làm (${kpi.exportedAtVn})`,
    headers: [
      'Mã đề',
      'Tên bộ đề',
      'Học phần',
      'Tác giả',
      'Lượt làm',
      'Tổng XP',
      'Điểm TB',
      'Sao đánh giá',
    ],
    formats: ['text', 'text', 'text', 'text', 'int', 'int', 'decimal', 'decimal'],
    rows: topQuizzes.map((q) => [
      q.shareCode,
      q.title,
      q.courseName,
      q.authorName,
      q.attempts,
      q.xp,
      Number(q.avgScore.toFixed(2)),
      Number(q.ratingAvg.toFixed(2)),
    ]),
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HNUE_Quiz_Metrics_${kpi.dateKeyVn}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
