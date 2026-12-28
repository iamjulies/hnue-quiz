import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { playTap } from '../lib/sfx';
import {
  switchStudyTrackWithNavigation,
  useStudyTrack,
  type StudyTrack,
} from '../lib/studyTrack';

interface StudyTrackSwitchProps {
  variant?: 'navbar' | 'hero' | 'compact';
  isLightSurface?: boolean;
  className?: string;
}

export const StudyTrackSwitch: React.FC<StudyTrackSwitchProps> = ({
  variant = 'navbar',
  isLightSurface = true,
  className = '',
}) => {
  const { studyTrack, setStudyTrack } = useStudyTrack();
  const location = useLocation();
  const [englishToast, setEnglishToast] = useState(false);

  useEffect(() => {
    if (!englishToast) return;
    const t = window.setTimeout(() => setEnglishToast(false), 3200);
    return () => window.clearTimeout(t);
  }, [englishToast]);

  const handleSelectTrack = (next: StudyTrack) => {
    playTap();
    if (next === studyTrack) return;
    const redirected = switchStudyTrackWithNavigation(next, location.pathname);
    if (!redirected) {
      setStudyTrack(next);
    }
  };

  const handleSelectEnglish = () => {
    playTap();
    setEnglishToast(true);
  };

  const containerCls =
    variant === 'hero' && !isLightSurface
      ? 'border-white/25 bg-white/15 text-white backdrop-blur-xs'
      : 'border-slate-200/85 bg-slate-100/85 text-slate-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200';

  const padCls =
    variant === 'compact'
      ? 'px-2 py-1 text-[11px]'
      : 'px-2.5 py-1 text-[11px]';

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <div
        role="group"
        aria-label="Chuyển đổi hệ học tập"
        className={`inline-flex items-center gap-0.5 rounded-full border p-0.5 font-bold ${containerCls}`}
      >
        <button
          type="button"
          onClick={() => handleSelectTrack('university')}
          title="HNUE Quiz — Không gian Sinh viên Đại học"
          aria-pressed={studyTrack === 'university'}
          className={`hnue-spring-btn inline-flex items-center gap-1 rounded-full whitespace-nowrap transition ${padCls} ${
            studyTrack === 'university'
              ? variant === 'hero' && !isLightSurface
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'bg-indigo-600 text-white shadow-xs'
              : 'opacity-80 hover:opacity-100'
          }`}
        >
          <span>🎓</span>
          <span>ĐH</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTrack('thpt')}
          title="THPT Quiz — Không gian Ôn thi Tốt nghiệp THPT 2025+"
          aria-pressed={studyTrack === 'thpt'}
          className={`hnue-spring-btn inline-flex items-center gap-1 rounded-full whitespace-nowrap transition ${padCls} ${
            studyTrack === 'thpt'
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-xs'
              : 'opacity-80 hover:opacity-100'
          }`}
        >
          <span>🎒</span>
          <span>THPT</span>
        </button>

        <button
          type="button"
          onClick={handleSelectEnglish}
          title="Chế độ Tiếng Anh (PET / Cambridge / TOEIC) — Sắp ra mắt"
          aria-disabled="true"
          className={`inline-flex cursor-not-allowed items-center gap-1 rounded-full whitespace-nowrap opacity-65 transition hover:opacity-90 ${padCls}`}
        >
          <span>🌐</span>
          <span>EN</span>
          <Lock className="h-2.5 w-2.5 shrink-0 opacity-85" />
        </button>
      </div>

      {englishToast && (
        <div
          role="status"
          className="hnue-pop-in absolute top-full left-1/2 z-50 mt-2 w-64 -translate-x-1/2 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-center text-[11px] font-semibold text-slate-700 shadow-lg dark:border-indigo-800/70 dark:bg-slate-900 dark:text-slate-200"
        >
          🌐 Chế độ Tiếng Anh (PET / Cambridge / TOEIC) sắp ra mắt!
        </div>
      )}
    </div>
  );
};
