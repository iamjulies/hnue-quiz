import React from 'react';
import { BookOpen } from 'lucide-react';
import { HNUE_FACULTIES, isHnueSchool } from '../data/hnueFaculties';
import { SearchableCombobox } from './SearchableCombobox';

interface FacultySelectProps {
  value: string;
  onChange: (value: string) => void;
  school?: string | null;
  placeholder?: string;
  showLeadingIcon?: boolean;
  triggerClassName?: string;
}

export const FacultySelect: React.FC<FacultySelectProps> = ({
  value,
  onChange,
  school,
  placeholder = 'Chọn Khoa / Ngành (hoặc nhập tùy chỉnh)',
  showLeadingIcon = false,
  triggerClassName,
}) => {
  const hasOtherSchool = Boolean(school?.trim()) && !isHnueSchool(school);

  return (
    <SearchableCombobox
      value={value}
      onChange={onChange}
      options={HNUE_FACULTIES}
      placeholder={placeholder}
      searchPlaceholder={
        hasOtherSchool
          ? 'Gõ tên Khoa / Ngành của bạn (nhấn Enter để dùng)...'
          : 'Tìm 24 khoa HNUE (CNTT, GDTH, GDMN...) hoặc gõ tên ngành'
      }
      leadingIcon={showLeadingIcon ? <BookOpen className="h-4 w-4" /> : undefined}
      triggerClassName={triggerClassName}
      clearAriaLabel="Xóa lựa chọn khoa / ngành"
      anonymousHint="Không tiết lộ khoa / ngành"
      allowCustomValue={true}
      prioritizeCustomOnEnter={hasOtherSchool}
      customSectionBanner={
        hasOtherSchool
          ? 'Trường ngoài HNUE: gõ tên Khoa / Ngành ở trên để dùng giá trị riêng, hoặc chọn nhanh bên dưới.'
          : undefined
      }
      optionsSectionLabel={hasOtherSchool ? 'Gợi ý tên khoa (HNUE)' : '24 Khoa — ĐH Sư phạm Hà Nội'}
    />
  );
};
