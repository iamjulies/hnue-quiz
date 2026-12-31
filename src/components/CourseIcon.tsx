import React, { useState } from 'react';
import type { Course } from '../types/database';
import {
  CERT_ICON_BY_CODE,
  CourseArtwork,
  resolveCertIconUrl,
} from './CourseArtwork';

export { CERT_ICON_BY_CODE, resolveCertIconUrl };

export interface CourseIconProps {
  course?: Pick<Course, 'code' | 'category' | 'name'> | null;
  code?: string | null;
  category?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const CERT_SIZE_CLASS: Record<NonNullable<CourseIconProps['size']>, string> = {
  xs: 'h-5 w-5 rounded-md',
  sm: 'h-10 w-10 rounded-xl',
  md: 'h-11 w-11 rounded-xl',
  lg: 'h-12 w-12 rounded-xl',
};

/**
 * Renders the canonical square course/certificate icon.
 * Maps English certificate codes (`ENG-IELTS`, `ENG-PET`, `ENG-TOEIC`, `ENG-VSTEP`,
 * `ENG-GRAMMAR`) to `/icons/certs/*` and falls back to `CourseArtwork` for all other courses.
 */
export const CourseIcon: React.FC<CourseIconProps> = ({
  course,
  code,
  category,
  name,
  size = 'md',
  className = '',
}) => {
  const effectiveCode = code ?? course?.code ?? null;
  const effectiveCategory = category ?? course?.category ?? null;
  const effectiveName = name ?? course?.name ?? null;

  const [imgFailed, setImgFailed] = useState(false);
  const certUrl = !imgFailed ? resolveCertIconUrl(effectiveCode) : null;

  if (certUrl) {
    return (
      <img
        src={certUrl}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`shrink-0 object-cover ring-1 ring-black/10 ring-inset dark:ring-white/15 ${CERT_SIZE_CLASS[size]} ${className}`}
      />
    );
  }

  return (
    <CourseArtwork
      code={effectiveCode}
      category={effectiveCategory}
      name={effectiveName}
      size={size}
      className={className}
    />
  );
};
