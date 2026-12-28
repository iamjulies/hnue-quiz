import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import { SearchableCombobox } from '../components/SearchableCombobox';
import { ThptGpaCalculatorSection } from '../components/gpa/ThptGpaCalculatorSection';
import { loadSWR } from '../lib/cache';
import { COURSES_CACHE_KEY, fetchAllCourses, filterVisibleCourses } from '../lib/courses';
import { usePageMeta } from '../lib/pageMeta';
import { useStudyTrack } from '../lib/studyTrack';
import { supabase } from '../lib/supabase';
import type { Course } from '../types/database';

const GPA_STORAGE_KEY = 'hnue-gpa-courses-v1';

interface SavedGpaCourse {
  id: string;
  courseId?: string | null;
  name: string;
  credits: number;
  cc: number;
  gk: number;
  ck: number;
  score10: number;
  letter: string;
  gpa4: number;
}

interface SuggestedQuizItem {
  id: string;
  title: string;
  question_count: number;
  time_limit_minutes: number;
  attempt_count: number;
  course?: { code?: string | null; name?: string | null } | null;
}

const GOAL_TARGETS = [
  { id: 'D', label: 'D ≥ 4.0 Qua môn', shortLabel: 'D (Qua môn)', minScore: 4.0 },
  { id: 'C', label: 'C ≥ 5.5', shortLabel: 'C', minScore: 5.5 },
  { id: 'B', label: 'B ≥ 7.0', shortLabel: 'B', minScore: 7.0 },
  { id: 'B+', label: 'B+ ≥ 8.0', shortLabel: 'B+', minScore: 8.0 },
  { id: 'A', label: 'A ≥ 8.5', shortLabel: 'A', minScore: 8.5 },
] as const;

const HNUE_GRADE_SCALE = [
  { letter: 'A', min: 8.5, gpa4: 4.0, range: '8.5 – 10' },
  { letter: 'B+', min: 8.0, gpa4: 3.5, range: '8.0 – 8.4' },
  { letter: 'B', min: 7.0, gpa4: 3.0, range: '7.0 – 7.9' },
  { letter: 'C+', min: 6.5, gpa4: 2.5, range: '6.5 – 6.9' },
  { letter: 'C', min: 5.5, gpa4: 2.0, range: '5.5 – 6.4' },
  { letter: 'D+', min: 5.0, gpa4: 1.5, range: '5.0 – 5.4' },
  { letter: 'D', min: 4.0, gpa4: 1.0, range: '4.0 – 4.9' },
  { letter: 'F', min: 0.0, gpa4: 0.0, range: '< 4.0' },
] as const;

function convertHnueGrade(rawScore10: number): {
  score10: number;
  letter: string;
  gpa4: number;
  passed: boolean;
} {
  const clamped = Math.min(10, Math.max(0, rawScore10));
  const score10 = Math.round(clamped * 10) / 10;
  const matched =
    HNUE_GRADE_SCALE.find((item) => score10 >= item.min) ??
    HNUE_GRADE_SCALE[HNUE_GRADE_SCALE.length - 1];
  return {
    score10,
    letter: matched.letter,
    gpa4: matched.gpa4,
    passed: score10 >= 4.0,
  };
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(10, Math.max(0, Math.round(value * 10) / 10));
}

function getAcademicStanding(gpa4: number): string {
  if (gpa4 >= 3.6) return 'Xuất sắc';
  if (gpa4 >= 3.2) return 'Giỏi';
  if (gpa4 >= 2.5) return 'Khá';
  if (gpa4 >= 2.0) return 'Trung bình';
  return 'Yếu / Cần cải thiện';
}

type GpaCalcMode = 'hnue' | 'thpt';

export const GpaCalculatorPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { studyTrack } = useStudyTrack();
  const urlMode = searchParams.get('mode') || searchParams.get('tab');
  const initialMode: GpaCalcMode =
    urlMode === 'thpt' || urlMode === 'hnue'
      ? urlMode
      : studyTrack === 'thpt'
        ? 'thpt'
        : 'hnue';
  const [calcMode, setCalcMode] = useState<GpaCalcMode>(initialMode);

  useEffect(() => {
    const paramMode = searchParams.get('mode') || searchParams.get('tab');
    if (paramMode === 'thpt') setCalcMode('thpt');
    else if (paramMode === 'hnue') setCalcMode('hnue');
    else setCalcMode(studyTrack === 'thpt' ? 'thpt' : 'hnue');
  }, [searchParams, studyTrack]);

  const handleModeChange = (nextMode: GpaCalcMode) => {
    setCalcMode(nextMode);
    const nextParams = new URLSearchParams(searchParams);
    if (nextMode === 'thpt') {
      nextParams.set('mode', 'thpt');
    } else {
      nextParams.delete('mode');
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  };

  usePageMeta(
    calcMode === 'thpt'
      ? 'Tính điểm Tốt nghiệp THPT 2025 & Tổ hợp ĐH | HNUE Quiz'
      : 'Tính điểm Học phần & GPA chuẩn HNUE | HNUE Quiz',
    calcMode === 'thpt'
      ? 'Công cụ tính Điểm xét Tốt nghiệp THPT 2025+ (Thông tư 24/2024/TT-BGDĐT: 50% điểm thi + 50% học bạ), cảnh báo điểm liệt và quy đổi điểm tổ hợp xét tuyển Đại học.'
      : 'Công cụ tính điểm tổng kết học phần (0.1×CC + 0.3×GK + 0.6×CK), quy đổi hệ 4 chuẩn ĐHSP Hà Nội, tính điểm cuối kỳ mục tiêu và quản lý GPA học kỳ.',
  );

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseLabel, setSelectedCourseLabel] = useState('');
  const [customCourseName, setCustomCourseName] = useState('');
  const [credits, setCredits] = useState<number>(3);

  const [cc, setCc] = useState<number>(9.0);
  const [gk, setGk] = useState<number>(8.0);
  const [ck, setCk] = useState<number>(8.5);
  const [goalId, setGoalId] = useState<(typeof GOAL_TARGETS)[number]['id']>('A');

  const [savedCourses, setSavedCourses] = useState<SavedGpaCourse[]>(() => {
    try {
      const raw = localStorage.getItem(GPA_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [savedToast, setSavedToast] = useState(false);

  const [suggestedQuizzes, setSuggestedQuizzes] = useState<SuggestedQuizItem[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [isFallbackPopular, setIsFallbackPopular] = useState(false);

  useEffect(() => {
    let active = true;
    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => {
        if (active) setCourses(filterVisibleCourses(list));
      },
      { isActive: () => active },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(GPA_STORAGE_KEY, JSON.stringify(savedCourses));
    } catch {
      // ignore storage quota errors
    }
  }, [savedCourses]);

  const selectedCourseObj = useMemo(() => {
    if (!selectedCourseLabel) return null;
    return courses.find((c) => `${c.code} — ${c.name}` === selectedCourseLabel) ?? null;
  }, [courses, selectedCourseLabel]);

  // Fetch 2-3 public quizzes for the selected course (or popular fallback)
  useEffect(() => {
    let active = true;
    setLoadingQuizzes(true);

    const fetchSuggested = async () => {
      try {
        if (selectedCourseObj?.id) {
          const { data } = await supabase
            .from('quizzes')
            .select(
              'id, title, time_limit_minutes, questions(count), attempts(count), course:courses(code, name)',
            )
            .eq('visibility', 'public')
            .eq('is_archived', false)
            .eq('course_id', selectedCourseObj.id)
            .limit(12);

          if (!active) return;
          const mapped = ((data as Array<Record<string, unknown>>) ?? [])
            .map((row) => {
              const qCount = Array.isArray(row.questions)
                ? Number((row.questions[0] as { count?: number } | undefined)?.count ?? 0)
                : 0;
              const aCount = Array.isArray(row.attempts)
                ? Number((row.attempts[0] as { count?: number } | undefined)?.count ?? 0)
                : 0;
              return {
                id: String(row.id),
                title: String(row.title || 'Bộ đề ôn tập'),
                question_count: qCount,
                time_limit_minutes: Number(row.time_limit_minutes ?? 20),
                attempt_count: aCount,
                course: (row.course as SuggestedQuizItem['course']) ?? null,
              };
            })
            .filter((item) => item.question_count > 0)
            .sort((a, b) => b.attempt_count - a.attempt_count)
            .slice(0, 3);

          if (mapped.length > 0) {
            setSuggestedQuizzes(mapped);
            setIsFallbackPopular(false);
            setLoadingQuizzes(false);
            return;
          }
        }

        // Fallback: top popular public quizzes
        const { data: popData } = await supabase
          .from('quizzes')
          .select(
            'id, title, time_limit_minutes, questions(count), attempts(count), course:courses(code, name)',
          )
          .eq('visibility', 'public')
          .eq('is_archived', false)
          .order('created_at', { ascending: false })
          .limit(20);

        if (!active) return;
        const popMapped = ((popData as Array<Record<string, unknown>>) ?? [])
          .map((row) => {
            const qCount = Array.isArray(row.questions)
              ? Number((row.questions[0] as { count?: number } | undefined)?.count ?? 0)
              : 0;
            const aCount = Array.isArray(row.attempts)
              ? Number((row.attempts[0] as { count?: number } | undefined)?.count ?? 0)
              : 0;
            return {
              id: String(row.id),
              title: String(row.title || 'Bộ đề ôn tập'),
              question_count: qCount,
              time_limit_minutes: Number(row.time_limit_minutes ?? 20),
              attempt_count: aCount,
              course: (row.course as SuggestedQuizItem['course']) ?? null,
            };
          })
          .filter((item) => item.question_count > 0)
          .sort((a, b) => b.attempt_count - a.attempt_count)
          .slice(0, 3);

        setSuggestedQuizzes(popMapped);
        setIsFallbackPopular(true);
      } catch {
        if (active) setSuggestedQuizzes([]);
      } finally {
        if (active) setLoadingQuizzes(false);
      }
    };

    void fetchSuggested();
    return () => {
      active = false;
    };
  }, [selectedCourseObj?.id]);

  const rawTotal = 0.1 * cc + 0.3 * gk + 0.6 * ck;
  const grade = useMemo(() => convertHnueGrade(rawTotal), [rawTotal]);

  const activeGoal = GOAL_TARGETS.find((g) => g.id === goalId) ?? GOAL_TARGETS[4];
  const neededCk = (activeGoal.minScore - 0.1 * cc - 0.3 * gk) / 0.6;
  const maxPossibleWithCurrentProcess = convertHnueGrade(0.1 * cc + 0.3 * gk + 6.0);

  const motivationalInsight = useMemo(() => {
    const s = grade.score10;
    if (s >= 8.5) {
      return 'Xuất sắc! Điểm A (4.0/4.0) trọn vẹn — giữ vững phong độ để săn học bổng nhé!';
    }
    if (s >= 8.0) {
      const gap = (8.5 - s).toFixed(1);
      return `Chỉ thiếu ${gap} điểm nữa để chạm điểm A (4.0) — làm thêm 1–2 đề ôn tập bên cạnh nhé!`;
    }
    if (s >= 7.0) {
      const gap = (8.0 - s).toFixed(1);
      return `Khá tốt! Cố gắng thêm ${gap} điểm nữa là lên B+ (3.5/4.0) rồi!`;
    }
    if (s >= 4.0) {
      const gap = (7.0 - s).toFixed(1);
      return `Đã qua môn an toàn! Thêm ${gap} điểm nữa để bứt lên mức B (3.0/4.0).`;
    }
    const gapPass = (4.0 - s).toFixed(1);
    return `Cần thêm ${gapPass} điểm tổng kết để đạt mức D qua môn — thử kéo thanh Cuối kỳ lên hoặc luyện đề ngay!`;
  }, [grade.score10]);

  // SVG Semi-circle Arc Gauge math
  const gaugeRadius = 78;
  const arcLength = Math.PI * gaugeRadius;
  const fillRatio = Math.min(1, Math.max(0, grade.score10 / 10));
  const strokeDashoffset = arcLength * (1 - fillRatio);

  const gaugeTone =
    grade.score10 >= 8.0
      ? {
          stroke: 'stroke-emerald-500',
          badge:
            'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300',
          text: 'text-emerald-600 dark:text-emerald-400',
        }
      : grade.score10 >= 6.5
        ? {
            stroke: 'stroke-indigo-500 love:stroke-pink-500',
            badge:
              'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700/60 dark:bg-indigo-950/50 dark:text-indigo-300',
            text: 'text-indigo-600 dark:text-indigo-400',
          }
        : grade.score10 >= 4.0
          ? {
              stroke: 'stroke-amber-500',
              badge:
                'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
              text: 'text-amber-600 dark:text-amber-400',
            }
          : {
              stroke: 'stroke-rose-500',
              badge:
                'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-700/60 dark:bg-rose-950/50 dark:text-rose-300',
              text: 'text-rose-600 dark:text-rose-400',
            };

  const semesterGpa = useMemo(() => {
    if (savedCourses.length === 0) {
      return { totalCredits: 0, gpa4: 0, gpa10: 0 };
    }
    let totalCredits = 0;
    let sum4 = 0;
    let sum10 = 0;
    for (const item of savedCourses) {
      const cr = Math.max(1, Number(item.credits) || 1);
      totalCredits += cr;
      sum4 += item.gpa4 * cr;
      sum10 += item.score10 * cr;
    }
    return {
      totalCredits,
      gpa4: totalCredits > 0 ? Math.round((sum4 / totalCredits) * 100) / 100 : 0,
      gpa10: totalCredits > 0 ? Math.round((sum10 / totalCredits) * 100) / 100 : 0,
    };
  }, [savedCourses]);

  const handleSaveToGpaTable = () => {
    const resolvedName =
      customCourseName.trim() ||
      (selectedCourseObj ? `${selectedCourseObj.code} — ${selectedCourseObj.name}` : '') ||
      `Học phần #${savedCourses.length + 1}`;

    const entry: SavedGpaCourse = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      courseId: selectedCourseObj?.id ?? null,
      name: resolvedName,
      credits: Math.min(10, Math.max(1, Math.round(credits) || 3)),
      cc,
      gk,
      ck,
      score10: grade.score10,
      letter: grade.letter,
      gpa4: grade.gpa4,
    };

    setSavedCourses((prev) => {
      const existingIdx = prev.findIndex(
        (p) => p.name.toLowerCase() === resolvedName.toLowerCase(),
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = { ...entry, id: prev[existingIdx].id };
        return next;
      }
      return [entry, ...prev];
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Header */}
      <div className="hnue-glass-surface hnue-spotlight-card flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs sm:p-6 dark:border-white/10 dark:bg-slate-900/95">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-300">
            <Calculator className="h-3.5 w-3.5" />{' '}
            {calcMode === 'thpt'
              ? 'Chuẩn Bộ GD&ĐT 2025+ (TT 24/2024 • 50% Thi + 50% Học bạ)'
              : 'Công thức chuẩn ĐHSP Hà Nội (0.1 • 0.3 • 0.6)'}
          </div>
          <h1 className="font-editorial text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            {calcMode === 'thpt'
              ? 'Tính điểm Tốt nghiệp THPT 2025+ & Tổ hợp ĐH'
              : 'Tính điểm Học phần & GPA chuẩn HNUE'}
          </h1>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-500 sm:text-sm dark:text-slate-400">
            {calcMode === 'thpt'
              ? 'Tính nhanh điểm xét Tốt nghiệp THPT 4 môn (Toán, Văn + 2 môn tự chọn), kiểm tra điểm liệt và tự động quy đổi điểm các tổ hợp xét tuyển Đại học.'
              : 'Ước tính nhanh điểm tổng kết hệ 10, quy đổi điểm chữ & hệ 4, tính điểm Cuối kỳ tối thiểu cần đạt và lưu bảng GPA học kỳ.'}
          </p>
        </div>

        <Link
          to={calcMode === 'thpt' ? '/courses?scope=thpt' : '/user/profile'}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {calcMode === 'thpt' ? '← Về Kho đề THPTQG' : '← Về Hồ sơ cá nhân'}
        </Link>
      </div>

      {/* Centered Segmented Switcher: Đại học HNUE vs THPTQG 2025+ */}
      <div className="flex justify-center">
        <LiquidSegmentedTabs<GpaCalcMode>
          value={calcMode}
          onChange={handleModeChange}
          justify="center"
          wrap
          ariaLabel="Chọn hệ tính điểm"
          items={[
            {
              id: 'hnue',
              label: 'Đại học (HNUE • CC/GK/CK)',
              icon: <GraduationCap className="h-4 w-4" />,
            },
            {
              id: 'thpt',
              label: 'THPTQG 2025+ (Tốt nghiệp & Tổ hợp ĐH)',
              icon: <Sparkles className="h-4 w-4" />,
              capsuleClassName:
                'bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 shadow-emerald-500/25',
            },
          ]}
        />
      </div>

      {calcMode === 'thpt' ? (
        <ThptGpaCalculatorSection courses={courses} />
      ) : (
        <>
          {/* 3-Column Calculator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Column 1: Inputs & Goal Seek (5 cols) */}
        <div className="hnue-glass-surface hnue-spotlight-card space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs lg:col-span-5 dark:border-white/10 dark:bg-slate-900/95">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              1. Nhập điểm thành phần
            </h2>
            <button
              type="button"
              onClick={() => {
                setCc(9.0);
                setGk(8.0);
                setCk(8.5);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" /> Đặt lại
            </button>
          </div>

          {/* Course picker & Credits */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_92px]">
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Chọn học phần (gợi ý đề ôn tập)
              </label>
              <SearchableCombobox
                value={selectedCourseLabel}
                onChange={(val) => {
                  setSelectedCourseLabel(val);
                  if (val) setCustomCourseName('');
                }}
                options={courses.map((c) => ({
                  name: `${c.code} — ${c.name}`,
                  abbr: c.code,
                }))}
                placeholder="Chọn môn học HNUE..."
                searchPlaceholder="Tìm mã hoặc tên học phần..."
                hideAnonymous
                allOptionLabel="Bỏ chọn học phần"
                triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-7 pl-3 text-left text-xs font-medium text-slate-800 outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Số tín chỉ
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={credits}
                onChange={(e) => setCredits(Math.min(10, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs font-extrabold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <input
            type="text"
            value={customCourseName}
            onChange={(e) => setCustomCourseName(e.target.value)}
            placeholder="Hoặc nhập tên môn tùy ý (VD: Giải tích 1)..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          {/* 3 Sliders + Number Inputs */}
          <div className="space-y-3.5 pt-1">
            {(
              [
                {
                  id: 'cc',
                  label: 'Điểm chuyên cần',
                  weightText: '10% • 0.1',
                  value: cc,
                  setter: setCc,
                  accent: 'accent-sky-600',
                },
                {
                  id: 'gk',
                  label: 'Điểm điều kiện / Giữa kỳ',
                  weightText: '30% • 0.3',
                  value: gk,
                  setter: setGk,
                  accent: 'accent-indigo-600',
                },
                {
                  id: 'ck',
                  label: 'Điểm KTHP / Cuối kỳ',
                  weightText: '60% • 0.6',
                  value: ck,
                  setter: setCk,
                  accent: 'accent-emerald-600',
                },
              ] as const
            ).map((field) => (
              <div
                key={field.id}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {field.label}
                    </span>
                    <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-500 shadow-2xs dark:bg-slate-900 dark:text-slate-400">
                      {field.weightText}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={0.1}
                    value={field.value}
                    onChange={(e) => field.setter(clampScore(parseFloat(e.target.value)))}
                    className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs font-extrabold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.1}
                  value={field.value}
                  onChange={(e) => field.setter(clampScore(parseFloat(e.target.value)))}
                  className={`h-1.5 w-full cursor-pointer rounded-lg ${field.accent}`}
                />
              </div>
            ))}
          </div>

          {/* Goal Seek Box */}
          <div className="space-y-2.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 dark:border-indigo-900/50 dark:bg-indigo-950/25">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-800 dark:text-indigo-200">
              <Target className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Mục tiêu cần đạt (Goal Seek)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {GOAL_TARGETS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGoalId(g.id)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    goalId === g.id
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <div className="rounded-xl bg-white/90 px-3 py-2 text-xs leading-relaxed text-slate-700 dark:bg-slate-900/80 dark:text-slate-200">
              {neededCk <= 0 ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  ✅ Với CC = {cc} và GK = {gk}, bạn đã <strong>chắc chắn đạt {activeGoal.shortLabel}</strong>!
                </span>
              ) : neededCk > 10 ? (
                <span className="font-medium text-amber-800 dark:text-amber-300">
                  ⚠️ Với điểm quá trình hiện tại, chưa thể chạm mức {activeGoal.shortLabel} (cần{' '}
                  {neededCk.toFixed(1)} &gt; 10). Mức cao nhất có thể đạt là{' '}
                  <strong>{maxPossibleWithCurrentProcess.letter}</strong> ({maxPossibleWithCurrentProcess.score10}).
                </span>
              ) : (
                <span>
                  Bạn cần tối thiểu{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    {neededCk.toFixed(1)} điểm Cuối kỳ
                  </strong>{' '}
                  để đạt điểm <strong>{activeGoal.shortLabel}</strong>!
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveToGpaTable}
            className="hnue-cta-gloss hnue-spring-btn inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
          >
            {savedToast ? (
              <>
                <CheckCircle2 className="h-4 w-4" /> Đã lưu vào bảng GPA bên dưới!
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" /> Lưu vào bảng GPA học kỳ
              </>
            )}
          </button>
        </div>

        {/* Column 2: Arc Gauge & Grade Conversion (4 cols) */}
        <div className="hnue-glass-surface hnue-spotlight-card flex flex-col justify-between space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs lg:col-span-4 dark:border-white/10 dark:bg-slate-900/95">
          <div className="text-center">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              2. Kết quả &amp; Quy đổi hệ 4
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {selectedCourseObj
                ? `${selectedCourseObj.code} — ${selectedCourseObj.name}`
                : customCourseName.trim() || 'Học phần đang tính'}
            </p>
          </div>

          {/* Semi-circle SVG Gauge */}
          <div className="flex flex-col items-center">
            <div className="relative h-32 w-52">
              <svg viewBox="0 0 200 115" className="h-full w-full overflow-visible" aria-hidden="true">
                <path
                  d="M 22 100 A 78 78 0 0 1 178 100"
                  fill="none"
                  strokeWidth="14"
                  strokeLinecap="round"
                  className="stroke-slate-200 dark:stroke-slate-800"
                />
                <path
                  d="M 22 100 A 78 78 0 0 1 178 100"
                  fill="none"
                  strokeWidth="14"
                  strokeLinecap="round"
                  strokeDasharray={arcLength}
                  strokeDashoffset={strokeDashoffset}
                  className={`${gaugeTone.stroke} transition-all duration-500`}
                />
              </svg>
              <div className="absolute inset-x-0 bottom-1 flex flex-col items-center">
                <span className="text-4xl font-black tracking-tight text-slate-900 dark:text-white">
                  {grade.score10.toFixed(1)}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Hệ 10 ({rawTotal.toFixed(2)})
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span
                className={`rounded-xl border px-3 py-1 text-xs font-extrabold ${gaugeTone.badge}`}
              >
                Điểm chữ: {grade.letter}
              </span>
              <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-extrabold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                Hệ 4: {grade.gpa4.toFixed(1)}
              </span>
              <span
                className={`rounded-xl px-2.5 py-1 text-[11px] font-extrabold ${
                  grade.passed
                    ? 'bg-emerald-600 text-white'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {grade.passed ? 'ĐẠT (PASS)' : 'CHƯA ĐẠT'}
              </span>
            </div>
          </div>

          {/* Motivational Insight */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            <div className="mb-1 flex items-center gap-1.5 font-extrabold text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-3.5 w-3.5" /> Nhận xét nhanh
            </div>
            {motivationalInsight}
          </div>

          {/* Mini Scale Reference */}
          <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
            {HNUE_GRADE_SCALE.map((g) => {
              const active = grade.letter === g.letter;
              return (
                <div
                  key={g.letter}
                  className={`rounded-lg border px-1.5 py-1 transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50 font-extrabold text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200'
                      : 'border-slate-200/70 bg-slate-50/50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
                  }`}
                >
                  <div>
                    {g.letter} ({g.gpa4.toFixed(1)})
                  </div>
                  <div className="text-[9px] opacity-80">{g.range}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Column 3: Suggested Quizzes to Hit Grade A (3 cols) */}
        <div className="hnue-glass-surface hnue-spotlight-card flex flex-col space-y-3.5 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs lg:col-span-3 dark:border-white/10 dark:bg-slate-900/95">
          <div>
            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 uppercase dark:text-amber-400">
              <Flame className="h-3.5 w-3.5" /> Ôn thi ngay — Chạm điểm A
            </div>
            <h2 className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-white">
              {selectedCourseObj && !isFallbackPopular
                ? `Đề nổi bật môn ${selectedCourseObj.code}`
                : 'Đề phổ biến trên HNUE Quiz'}
            </h2>
          </div>

          <div className="flex-1 space-y-2.5">
            {loadingQuizzes ? (
              <div className="space-y-2">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800"
                  />
                ))}
              </div>
            ) : suggestedQuizzes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Chưa có bộ đề công khai cho môn này. Hãy khám phá thêm ở Kho đề!
              </div>
            ) : (
              suggestedQuizzes.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-indigo-700"
                >
                  <div>
                    {q.course?.code && (
                      <span className="inline-block rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {q.course.code}
                      </span>
                    )}
                    <h3 className="mt-1 line-clamp-2 text-xs font-extrabold text-slate-900 dark:text-white">
                      {q.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-0.5">
                        <FileText className="h-3 w-3" /> {q.question_count} câu
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3" /> {q.time_limit_minutes}p
                      </span>
                      <span>• {q.attempt_count} lượt</span>
                    </div>
                  </div>
                  <Link
                    to={`/quiz/${q.id}`}
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                  >
                    Làm đề ngay <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              ))
            )}
          </div>

          <Link
            to={selectedCourseObj ? `/courses/${selectedCourseObj.id}` : '/courses'}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <BookOpen className="h-3.5 w-3.5" /> Mở Kho đề thi
          </Link>
        </div>
      </div>

      {/* Semester GPA Table */}
      <div className="hnue-glass-surface hnue-spotlight-card space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs sm:p-6 dark:border-white/10 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Award className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Bảng GPA Học kỳ của bạn ({savedCourses.length} môn)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lưu tự động trên trình duyệt hiện tại để theo dõi điểm trung bình tích lũy
              </p>
            </div>
          </div>

          {savedCourses.length > 0 && (
            <button
              type="button"
              onClick={() => setSavedCourses([])}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa tất cả
            </button>
          )}
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-indigo-50/70 p-3.5 dark:bg-indigo-950/30">
            <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
              GPA Hệ 4
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {semesterGpa.gpa4.toFixed(2)}
            </div>
          </div>
          <div className="rounded-2xl bg-emerald-50/70 p-3.5 dark:bg-emerald-950/30">
            <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              GPA Hệ 10
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {semesterGpa.gpa10.toFixed(2)}
            </div>
          </div>
          <div className="rounded-2xl bg-sky-50/70 p-3.5 dark:bg-sky-950/30">
            <div className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
              Tổng tín chỉ
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {semesterGpa.totalCredits}
            </div>
          </div>
          <div className="rounded-2xl bg-amber-50/70 p-3.5 dark:bg-amber-950/30">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              Xếp loại dự kiến
            </div>
            <div className="mt-1 text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              {savedCourses.length > 0 ? getAcademicStanding(semesterGpa.gpa4) : '—'}
            </div>
          </div>
        </div>

        {savedCourses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Chưa có môn nào trong bảng GPA. Hãy nhập điểm ở cột trái và bấm{' '}
            <strong>Lưu vào bảng GPA học kỳ</strong>!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Học phần</th>
                  <th className="px-2 py-2.5 text-center">TC</th>
                  <th className="px-2 py-2.5 text-center">CC / GK / CK</th>
                  <th className="px-2 py-2.5 text-center">Hệ 10</th>
                  <th className="px-2 py-2.5 text-center">Điểm chữ</th>
                  <th className="px-2 py-2.5 text-center">Hệ 4</th>
                  <th className="py-2.5 pl-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {savedCourses.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </td>
                    <td className="px-2 py-2.5 text-center font-semibold text-slate-600 dark:text-slate-300">
                      {item.credits}
                    </td>
                    <td className="px-2 py-2.5 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {item.cc} / {item.gk} / {item.ck}
                    </td>
                    <td className="px-2 py-2.5 text-center font-extrabold text-slate-900 dark:text-white">
                      {item.score10.toFixed(1)}
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                          item.score10 >= 8.0
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : item.score10 >= 4.0
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {item.letter}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-slate-700 dark:text-slate-200">
                      {item.gpa4.toFixed(1)}
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCc(item.cc);
                            setGk(item.gk);
                            setCk(item.ck);
                            setCredits(item.credits);
                            const matched = courses.find((c) => c.id === item.courseId);
                            if (matched) {
                              setSelectedCourseLabel(`${matched.code} — ${matched.name}`);
                              setCustomCourseName('');
                            } else {
                              setSelectedCourseLabel('');
                              setCustomCourseName(item.name);
                            }
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSavedCourses((prev) => prev.filter((row) => row.id !== item.id))
                          }
                          className="rounded-lg border border-rose-200 p-1 text-rose-500 hover:bg-rose-50 dark:border-rose-900/60 dark:hover:bg-rose-950/40"
                          title="Xóa môn này"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};
