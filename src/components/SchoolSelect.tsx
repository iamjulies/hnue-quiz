import React from 'react';
import { Building2 } from 'lucide-react';
import { VIETNAM_SCHOOLS } from '../data/vietnamSchools';
import { SearchableCombobox } from './SearchableCombobox';

interface SchoolSelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  showLeadingIcon?: boolean;
  triggerClassName?: string;
}

export const SchoolSelect: React.FC<SchoolSelectProps> = ({
  value,
  onChange,
  placeholder = 'Chọn trường / Đơn vị (hoặc Ẩn danh)',
  showLeadingIcon = false,
  triggerClassName,
}) => {
  return (
    <SearchableCombobox
      value={value}
      onChange={onChange}
      options={VIETNAM_SCHOOLS}
      placeholder={placeholder}
      searchPlaceholder="Tìm tên trường hoặc viết tắt (HNUE, HUST, NEU, PTIT...)"
      leadingIcon={showLeadingIcon ? <Building2 className="h-4 w-4" /> : undefined}
      triggerClassName={triggerClassName}
      clearAriaLabel="Xóa lựa chọn trường"
      anonymousHint="Không tiết lộ trường"
      emptyText="Không tìm thấy trường phù hợp với"
    />
  );
};
