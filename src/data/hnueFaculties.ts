import { stripVietnameseDiacritics } from '../lib/profile';
import type { ComboboxOption } from '../components/SearchableCombobox';

export const HNUE_FACULTIES: ComboboxOption[] = [
  { name: 'Khoa Công nghệ thông tin', abbr: 'CNTT, FIT, IT' },
  { name: 'Khoa Công tác xã hội', abbr: 'CTXH' },
  { name: 'Khoa Địa lí', abbr: 'DL, Địa lý' },
  { name: 'Khoa Giáo dục Đặc biệt', abbr: 'GDĐB, GDDB' },
  { name: 'Khoa Giáo dục Mầm non', abbr: 'GDMN' },
  { name: 'Khoa Giáo dục Quốc phòng', abbr: 'GDQP, QPAN' },
  { name: 'Khoa Giáo dục Thể chất', abbr: 'GDTC, TDTT' },
  { name: 'Khoa Giáo dục Tiểu học', abbr: 'GDTH' },
  { name: 'Khoa Hoá học', abbr: 'HH, Hóa học, CHEM' },
  { name: 'Khoa Kỹ thuật và Công nghệ', abbr: 'KTCN' },
  { name: 'Khoa Lịch sử', abbr: 'LS, Sử' },
  { name: 'Khoa Lý luận chính trị - Giáo dục công dân', abbr: 'LLCT, GDCD' },
  { name: 'Khoa Nghệ thuật', abbr: 'NT, Âm nhạc, Mỹ thuật' },
  { name: 'Khoa Ngôn ngữ và Văn hoá Trung Quốc', abbr: 'NNVHTQ, Tiếng Trung, TQ' },
  { name: 'Khoa Ngữ văn', abbr: 'NV, Văn' },
  { name: 'Khoa Quản lý Giáo dục', abbr: 'QLGD' },
  { name: 'Khoa Sinh học', abbr: 'SH, BIO' },
  { name: 'Khoa Tâm lý học - Giáo dục', abbr: 'TLH, TLH-GD' },
  { name: 'Khoa Tiếng Anh', abbr: 'TA, EN, ENG' },
  { name: 'Khoa Tiếng Pháp', abbr: 'TP, FR' },
  { name: 'Khoa Toán - Tin', abbr: 'TT, Toán Tin' },
  { name: 'Khoa Triết học', abbr: 'TH, Triết' },
  { name: 'Khoa Vật lí', abbr: 'VL, Vật lý, PHY' },
  { name: 'Khoa Việt Nam học', abbr: 'VNH' },
];

/** Returns true when `school` refers to HNUE (or variants like "ĐH Sư phạm Hà Nội"). */
export function isHnueSchool(school?: string | null): boolean {
  const norm = stripVietnameseDiacritics((school || '').trim().toLowerCase());
  if (!norm) return false;
  return (
    norm === 'hnue' ||
    norm === 'dhsphn' ||
    (norm.includes('su pham ha noi') && !norm.includes('ha noi 2'))
  );
}
