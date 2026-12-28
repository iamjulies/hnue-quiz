import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Layers,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { THPT_SCHOOL_NAME } from '../../lib/courses';
import { fetchFromR2Cdn, queryPublicWithFallback } from '../../lib/supabase';
import type { Course, Quiz } from '../../types/database';

const THPT_GPA_STORAGE_KEY = 'hnue-thpt-2025-gpa-v1';

export type ThptSubjectId =
  | 'toan'
  | 'van'
  | 'ly'
  | 'hoa'
  | 'sinh'
  | 'su'
  | 'dia'
  | 'gdktpl'
  | 'anh'
  | 'tin'
  | 'cn';

export type ThptElectiveId = Exclude<ThptSubjectId, 'toan' | 'van'>;

interface ThptSubjectMeta {
  id: ThptSubjectId;
  label: string;
  shortLabel: string;
  courseCode: string;
  group: 'mandatory' | 'natural' | 'social' | 'tech';
}

export const THPT_SUBJECTS: Record<ThptSubjectId, ThptSubjectMeta> = {
  toan: { id: 'toan', label: 'Toán', shortLabel: 'Toán', courseCode: 'THPT-TOAN', group: 'mandatory' },
  van: { id: 'van', label: 'Ngữ văn', shortLabel: 'Văn', courseCode: 'THPT-VAN', group: 'mandatory' },
  ly: { id: 'ly', label: 'Vật lí', shortLabel: 'Lí', courseCode: 'THPT-LY', group: 'natural' },
  hoa: { id: 'hoa', label: 'Hóa học', shortLabel: 'Hóa', courseCode: 'THPT-HOA', group: 'natural' },
  sinh: { id: 'sinh', label: 'Sinh học', shortLabel: 'Sinh', courseCode: 'THPT-SINH', group: 'natural' },
  su: { id: 'su', label: 'Lịch sử', shortLabel: 'Sử', courseCode: 'THPT-SU', group: 'social' },
  dia: { id: 'dia', label: 'Địa lí', shortLabel: 'Địa', courseCode: 'THPT-DIA', group: 'social' },
  gdktpl: {
    id: 'gdktpl',
    label: 'GDKT & Pháp luật',
    shortLabel: 'GDKT&PL',
    courseCode: 'THPT-GDKTPL',
    group: 'social',
  },
  anh: { id: 'anh', label: 'Tiếng Anh', shortLabel: 'Anh', courseCode: 'THPT-ANH', group: 'tech' },
  tin: { id: 'tin', label: 'Tin học', shortLabel: 'Tin', courseCode: 'THPT-TIN', group: 'tech' },
  cn: { id: 'cn', label: 'Công nghệ', shortLabel: 'CN', courseCode: 'THPT-CN', group: 'tech' },
};

const ELECTIVE_IDS: ThptElectiveId[] = [
  'ly',
  'hoa',
  'sinh',
  'anh',
  'su',
  'dia',
  'gdktpl',
  'tin',
  'cn',
];

interface ThptCombinationRule {
  code: string;
  name: string;
  subjects: [ThptSubjectId, ThptSubjectId, ThptSubjectId];
  highlight?: string;
}

const THPT_COMBINATIONS: ThptCombinationRule[] = [
  { code: 'A00', name: 'Toán • Vật lí • Hóa học', subjects: ['toan', 'ly', 'hoa'], highlight: 'Kỹ thuật & Công nghệ' },
  { code: 'A01', name: 'Toán • Vật lí • Tiếng Anh', subjects: ['toan', 'ly', 'anh'], highlight: 'CNTT, Kinh tế, Kỹ thuật' },
  { code: 'A02', name: 'Toán • Vật lí • Sinh học', subjects: ['toan', 'ly', 'sinh'] },
  { code: 'A03', name: 'Toán • Vật lí • Lịch sử', subjects: ['toan', 'ly', 'su'] },
  { code: 'A04', name: 'Toán • Vật lí • Địa lí', subjects: ['toan', 'ly', 'dia'] },
  { code: 'A05', name: 'Toán • Hóa học • Lịch sử', subjects: ['toan', 'hoa', 'su'] },
  { code: 'A06', name: 'Toán • Hóa học • Địa lí', subjects: ['toan', 'hoa', 'dia'] },
  { code: 'A07', name: 'Toán • Lịch sử • Địa lí', subjects: ['toan', 'su', 'dia'] },
  { code: 'A08', name: 'Toán • Lịch sử • GDKT&PL', subjects: ['toan', 'su', 'gdktpl'] },
  { code: 'A09', name: 'Toán • Địa lí • GDKT&PL', subjects: ['toan', 'dia', 'gdktpl'] },
  { code: 'A10', name: 'Toán • Vật lí • GDKT&PL', subjects: ['toan', 'ly', 'gdktpl'] },
  { code: 'A11', name: 'Toán • Hóa học • GDKT&PL', subjects: ['toan', 'hoa', 'gdktpl'] },
  { code: 'B00', name: 'Toán • Hóa học • Sinh học', subjects: ['toan', 'hoa', 'sinh'], highlight: 'Y Dược & Sinh học' },
  { code: 'B02', name: 'Toán • Sinh học • Địa lí', subjects: ['toan', 'sinh', 'dia'] },
  { code: 'B03', name: 'Toán • Ngữ văn • Sinh học', subjects: ['toan', 'van', 'sinh'] },
  { code: 'B04', name: 'Toán • Sinh học • GDKT&PL', subjects: ['toan', 'sinh', 'gdktpl'] },
  { code: 'B08', name: 'Toán • Sinh học • Tiếng Anh', subjects: ['toan', 'sinh', 'anh'] },
  { code: 'C00', name: 'Ngữ văn • Lịch sử • Địa lí', subjects: ['van', 'su', 'dia'], highlight: 'Xã hội, Luật, Sư phạm' },
  { code: 'C01', name: 'Ngữ văn • Toán • Vật lí', subjects: ['van', 'toan', 'ly'] },
  { code: 'C02', name: 'Ngữ văn • Toán • Hóa học', subjects: ['van', 'toan', 'hoa'] },
  { code: 'C03', name: 'Ngữ văn • Toán • Lịch sử', subjects: ['van', 'toan', 'su'] },
  { code: 'C04', name: 'Ngữ văn • Toán • Địa lí', subjects: ['van', 'toan', 'dia'] },
  { code: 'C14', name: 'Ngữ văn • Toán • GDKT&PL', subjects: ['van', 'toan', 'gdktpl'] },
  { code: 'C19', name: 'Ngữ văn • Lịch sử • GDKT&PL', subjects: ['van', 'su', 'gdktpl'] },
  { code: 'C20', name: 'Ngữ văn • Địa lí • GDKT&PL', subjects: ['van', 'dia', 'gdktpl'] },
  { code: 'D01', name: 'Toán • Ngữ văn • Tiếng Anh', subjects: ['toan', 'van', 'anh'], highlight: 'Kinh tế, Ngôn ngữ, Đa ngành' },
  { code: 'D07', name: 'Toán • Hóa học • Tiếng Anh', subjects: ['toan', 'hoa', 'anh'] },
  { code: 'D08', name: 'Toán • Sinh học • Tiếng Anh', subjects: ['toan', 'sinh', 'anh'] },
  { code: 'D09', name: 'Toán • Lịch sử • Tiếng Anh', subjects: ['toan', 'su', 'anh'] },
  { code: 'D10', name: 'Toán • Địa lí • Tiếng Anh', subjects: ['toan', 'dia', 'anh'] },
  { code: 'D14', name: 'Ngữ văn • Lịch sử • Tiếng Anh', subjects: ['van', 'su', 'anh'] },
  { code: 'D15', name: 'Ngữ văn • Địa lí • Tiếng Anh', subjects: ['van', 'dia', 'anh'] },
  { code: 'D66', name: 'Ngữ văn • GDKT&PL • Tiếng Anh', subjects: ['van', 'gdktpl', 'anh'] },
  { code: 'D84', name: 'Toán • GDKT&PL • Tiếng Anh', subjects: ['toan', 'gdktpl', 'anh'] },
  { code: 'X06', name: 'Toán • Vật lí • Tin học', subjects: ['toan', 'ly', 'tin'], highlight: 'Tổ hợp Tin học 2025' },
  { code: 'X07', name: 'Toán • Vật lí • Công nghệ', subjects: ['toan', 'ly', 'cn'], highlight: 'Tổ hợp Công nghệ 2025' },
  { code: 'X10', name: 'Toán • Hóa học • Tin học', subjects: ['toan', 'hoa', 'tin'] },
  { code: 'X14', name: 'Toán • Sinh học • Tin học', subjects: ['toan', 'sinh', 'tin'] },
  { code: 'X26', name: 'Toán • Tiếng Anh • Tin học', subjects: ['toan', 'anh', 'tin'], highlight: 'CNTT & AI 2025' },
  { code: 'X27', name: 'Toán • Tiếng Anh • Công nghệ', subjects: ['toan', 'anh', 'cn'] },
  { code: 'X54', name: 'Ngữ văn • Toán • Tin học', subjects: ['van', 'toan', 'tin'] },
  { code: 'X58', name: 'Ngữ văn • Toán • Công nghệ', subjects: ['van', 'toan', 'cn'] },
];

interface SavedThptState {
  toan: number;
  van: number;
  elective1Id: ThptElectiveId;
  elective1Score: number;
  elective2Id: ThptElectiveId;
  elective2Score: number;
  gpa10: number;
  gpa11: number;
  gpa12: number;
  diemKK: number;
  diemUTTn: number;
  diemUTDhMax: number;
  goalTarget: number;
}

const DEFAULT_THPT_STATE: SavedThptState = {
  toan: 8.2,
  van: 7.5,
  elective1Id: 'ly',
  elective1Score: 8.0,
  elective2Id: 'anh',
  elective2Score: 8.5,
  gpa10: 8.0,
  gpa11: 8.2,
  gpa12: 8.5,
  diemKK: 0,
  diemUTTn: 0,
  diemUTDhMax: 0,
  goalTarget: 7.0,
};

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function loadSavedThptState(): SavedThptState {
  try {
    const raw = localStorage.getItem(THPT_GPA_STORAGE_KEY);
    if (!raw) return DEFAULT_THPT_STATE;
    const parsed = JSON.parse(raw) as Partial<Record<keyof SavedThptState, unknown>>;
    const e1: ThptElectiveId =
      typeof parsed.elective1Id === 'string' &&
      ELECTIVE_IDS.includes(parsed.elective1Id as ThptElectiveId)
        ? (parsed.elective1Id as ThptElectiveId)
        : 'ly';
    let e2: ThptElectiveId =
      typeof parsed.elective2Id === 'string' &&
      ELECTIVE_IDS.includes(parsed.elective2Id as ThptElectiveId)
        ? (parsed.elective2Id as ThptElectiveId)
        : 'anh';
    if (e2 === e1) {
      e2 = ELECTIVE_IDS.find((id) => id !== e1) ?? 'anh';
    }
    return {
      toan: clampNumber(Number(parsed.toan ?? DEFAULT_THPT_STATE.toan), 0, 10),
      van: clampNumber(Number(parsed.van ?? DEFAULT_THPT_STATE.van), 0, 10),
      elective1Id: e1,
      elective1Score: clampNumber(Number(parsed.elective1Score ?? DEFAULT_THPT_STATE.elective1Score), 0, 10),
      elective2Id: e2,
      elective2Score: clampNumber(Number(parsed.elective2Score ?? DEFAULT_THPT_STATE.elective2Score), 0, 10),
      gpa10: clampNumber(Number(parsed.gpa10 ?? DEFAULT_THPT_STATE.gpa10), 0, 10),
      gpa11: clampNumber(Number(parsed.gpa11 ?? DEFAULT_THPT_STATE.gpa11), 0, 10),
      gpa12: clampNumber(Number(parsed.gpa12 ?? DEFAULT_THPT_STATE.gpa12), 0, 10),
      diemKK: clampNumber(Number(parsed.diemKK ?? DEFAULT_THPT_STATE.diemKK), 0, 4),
      diemUTTn: clampNumber(Number(parsed.diemUTTn ?? DEFAULT_THPT_STATE.diemUTTn), 0, 2),
      diemUTDhMax: clampNumber(Number(parsed.diemUTDhMax ?? DEFAULT_THPT_STATE.diemUTDhMax), 0, 2.75),
      goalTarget: clampNumber(Number(parsed.goalTarget ?? DEFAULT_THPT_STATE.goalTarget), 5, 10),
    };
  } catch {
    return DEFAULT_THPT_STATE;
  }
}

function ScoreStepInput({
  label,
  sublabel,
  value,
  max = 10,
  step = 0.25,
  isFailing = false,
  onChange,
}: {
  label: string;
  sublabel?: string;
  value: number;
  max?: number;
  step?: number;
  isFailing?: boolean;
  onChange: (next: number) => void;
}) {
  return (
    <div
      className={`rounded-2xl border p-3 transition ${
        isFailing
          ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800/70 dark:bg-rose-950/35'
          : 'border-slate-200/80 bg-slate-50/80 dark:border-slate-700/70 dark:bg-slate-800/45'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{label}</span>
          {sublabel && (
            <span className="ml-1.5 text-[10px] font-semibold text-slate-400">{sublabel}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {isFailing && (
            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              Điểm liệt
            </span>
          )}
          <input
            type="number"
            min={0}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const num = Number(e.target.value);
              onChange(Number.isFinite(num) ? clampNumber(num, 0, max) : 0);
            }}
            className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-extrabold text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
          />
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clampNumber(Number(e.target.value), 0, max))}
        className="h-1.5 w-full cursor-pointer accent-emerald-600 love:accent-pink-500"
      />
    </div>
  );
}

export const ThptGpaCalculatorSection: React.FC<{
  courses: Course[];
}> = ({ courses }) => {
  const [state, setState] = useState<SavedThptState>(loadSavedThptState);
  const [focusedSubjectId, setFocusedSubjectId] = useState<ThptSubjectId | null>(null);
  const [thptQuizzesCatalog, setThptQuizzesCatalog] = useState<Quiz[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(THPT_GPA_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  const thptCourses = useMemo(
    () =>
      courses.filter(
        (c) =>
          c.school === THPT_SCHOOL_NAME ||
          (c.code || '').trim().toUpperCase().startsWith('THPT-'),
      ),
    [courses],
  );

  useEffect(() => {
    let active = true;
    setLoadingQuizzes(true);

    const loadQuizzes = async () => {
      try {
        const cdn = await fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json');
        if (Array.isArray(cdn) && cdn.length > 0) {
          if (active) {
            setThptQuizzesCatalog(
              cdn.filter(
                (q) =>
                  q.visibility === 'public' &&
                  !q.is_archived &&
                  (q.course?.school === THPT_SCHOOL_NAME ||
                    (q.course?.code || '').trim().toUpperCase().startsWith('THPT-')),
              ),
            );
          }
          return;
        }

        const thptIds = thptCourses.map((c) => c.id);
        if (thptIds.length === 0) return;

        const { data } = await queryPublicWithFallback((client) =>
          client
            .from('quizzes')
            .select(
              'id, title, question_count, time_limit_minutes, attempt_count, course_id, course:courses(id, code, name, school)',
            )
            .in('course_id', thptIds)
            .eq('visibility', 'public')
            .eq('is_archived', false)
            .order('attempt_count', { ascending: false })
            .limit(40),
        );
        if (active && Array.isArray(data)) {
          setThptQuizzesCatalog(data as unknown as Quiz[]);
        }
      } finally {
        if (active) setLoadingQuizzes(false);
      }
    };

    void loadQuizzes();
    return () => {
      active = false;
    };
  }, [thptCourses]);

  const selectedFourSubjects = useMemo(
    () => [
      { id: 'toan' as ThptSubjectId, meta: THPT_SUBJECTS.toan, score: state.toan },
      { id: 'van' as ThptSubjectId, meta: THPT_SUBJECTS.van, score: state.van },
      {
        id: state.elective1Id as ThptSubjectId,
        meta: THPT_SUBJECTS[state.elective1Id],
        score: state.elective1Score,
      },
      {
        id: state.elective2Id as ThptSubjectId,
        meta: THPT_SUBJECTS[state.elective2Id],
        score: state.elective2Score,
      },
    ],
    [state.toan, state.van, state.elective1Id, state.elective1Score, state.elective2Id, state.elective2Score],
  );

  // TT 24/2024/TT-BGDDT (2025+): ĐTB_nh = (ĐTB10*1 + ĐTB11*2 + ĐTB12*3) / 6
  const tbNamHoc = useMemo(
    () => (state.gpa10 + state.gpa11 * 2 + state.gpa12 * 3) / 6,
    [state.gpa10, state.gpa11, state.gpa12],
  );

  const examSum4 =
    state.toan + state.van + state.elective1Score + state.elective2Score;

  // ĐXTN = ((Tổng 4 môn + ĐKK)/4 + ĐTB_nh)/2 + ĐƯT
  const rawDxtn = ((examSum4 + state.diemKK) / 4 + tbNamHoc) / 2 + state.diemUTTn;
  const dxtn = Math.min(10, Math.round(rawDxtn * 100) / 100);

  const failingSubjects = useMemo(
    () => selectedFourSubjects.filter((s) => s.score <= 1.0),
    [selectedFourSubjects],
  );
  const passedGraduation = failingSubjects.length === 0 && dxtn >= 5.0;

  // Goal Seek: trung bình mỗi môn thi cần đạt để chạm ĐXTN mục tiêu
  const goalSeek = useMemo(() => {
    const neededSum4 =
      ((state.goalTarget - state.diemUTTn) * 2 - tbNamHoc) * 4 - state.diemKK;
    const neededAvg = neededSum4 / 4;
    const currentAvg = examSum4 / 4;
    const deltaPerExam = neededAvg - currentAvg;
    return {
      neededAvg,
      currentAvg,
      deltaPerExam,
      alreadyReached: rawDxtn >= state.goalTarget && failingSubjects.length === 0,
      impossible: neededAvg > 10,
      onlyAvoidDiemLiet: neededAvg <= 1.0,
    };
  }, [
    state.goalTarget,
    state.diemUTTn,
    state.diemKK,
    tbNamHoc,
    examSum4,
    rawDxtn,
    failingSubjects.length,
  ]);

  // Tổ hợp xét tuyển Đại học hợp lệ từ 4 môn đã chọn
  const matchedCombinations = useMemo(() => {
    const scoreById = new Map<ThptSubjectId, number>();
    for (const s of selectedFourSubjects) {
      scoreById.set(s.id, s.score);
    }

    const official = THPT_COMBINATIONS.filter((rule) =>
      rule.subjects.every((id) => scoreById.has(id)),
    ).map((rule) => {
      const parts = rule.subjects.map((id) => ({
        meta: THPT_SUBJECTS[id],
        score: scoreById.get(id) ?? 0,
      }));
      const rawSum = parts.reduce((acc, p) => acc + p.score, 0);
      const actualUt =
        rawSum >= 22.5
          ? Math.max(0, ((30 - rawSum) / 7.5) * state.diemUTDhMax)
          : state.diemUTDhMax;
      const total = Math.round((rawSum + actualUt) * 100) / 100;
      const hasLiet = parts.some((p) => p.score <= 1.0);
      return {
        code: rule.code,
        name: rule.name,
        highlight: rule.highlight,
        parts,
        rawSum: Math.round(rawSum * 100) / 100,
        actualUt: Math.round(actualUt * 100) / 100,
        total,
        hasLiet,
        isPriorityDecayed: rawSum >= 22.5 && state.diemUTDhMax > 0,
      };
    });

    // Bổ sung các tổ hợp 3 môn ghép từ 4 môn nếu cặp Tin/Công nghệ/GDKT chưa có mã cổ điển
    const seenTriples = new Set(
      official.map((o) => [...o.parts.map((p) => p.meta.id)].sort().join('|')),
    );
    const ids = selectedFourSubjects.map((s) => s.id);
    for (let omit = 0; omit < ids.length; omit++) {
      const sub = ids.filter((_, idx) => idx !== omit);
      const key = [...sub].sort().join('|');
      if (!seenTriples.has(key)) {
        seenTriples.add(key);
        const parts = sub.map((id) => ({
          meta: THPT_SUBJECTS[id],
          score: scoreById.get(id) ?? 0,
        }));
        const rawSum = parts.reduce((acc, p) => acc + p.score, 0);
        const actualUt =
          rawSum >= 22.5
            ? Math.max(0, ((30 - rawSum) / 7.5) * state.diemUTDhMax)
            : state.diemUTDhMax;
        const total = Math.round((rawSum + actualUt) * 100) / 100;
        official.push({
          code: '2025+',
          name: parts.map((p) => p.meta.label).join(' • '),
          highlight: 'Tổ hợp mở rộng GDPT 2018',
          parts,
          rawSum: Math.round(rawSum * 100) / 100,
          actualUt: Math.round(actualUt * 100) / 100,
          total,
          hasLiet: parts.some((p) => p.score <= 1.0),
          isPriorityDecayed: rawSum >= 22.5 && state.diemUTDhMax > 0,
        });
      }
    }

    return official.sort((a, b) => b.total - a.total);
  }, [selectedFourSubjects, state.diemUTDhMax]);

  const sortedByWeakest = useMemo(
    () => [...selectedFourSubjects].sort((a, b) => a.score - b.score),
    [selectedFourSubjects],
  );

  const activeSubjectId: ThptSubjectId = useMemo(() => {
    if (
      focusedSubjectId &&
      selectedFourSubjects.some((s) => s.id === focusedSubjectId)
    ) {
      return focusedSubjectId;
    }
    return sortedByWeakest[0]?.id ?? 'toan';
  }, [focusedSubjectId, selectedFourSubjects, sortedByWeakest]);

  const activeSubjectMeta = THPT_SUBJECTS[activeSubjectId];
  const activeCourseObj = useMemo(
    () =>
      thptCourses.find(
        (c) => (c.code || '').trim().toUpperCase() === activeSubjectMeta.courseCode,
      ) ?? null,
    [thptCourses, activeSubjectMeta.courseCode],
  );

  const suggestedQuizzes = useMemo(() => {
    const code = activeSubjectMeta.courseCode;
    const matched = thptQuizzesCatalog
      .filter((q) => (q.course?.code || '').trim().toUpperCase() === code)
      .sort((a, b) => Number(b.attempt_count ?? 0) - Number(a.attempt_count ?? 0));
    if (matched.length > 0) return { items: matched.slice(0, 3), isFallback: false };
    const popularThpt = [...thptQuizzesCatalog]
      .sort((a, b) => Number(b.attempt_count ?? 0) - Number(a.attempt_count ?? 0))
      .slice(0, 3);
    return { items: popularThpt, isFallback: true };
  }, [thptQuizzesCatalog, activeSubjectMeta.courseCode]);

  const gaugeRadius = 52;
  const gaugeCirc = Math.PI * gaugeRadius;
  const gaugeFill = (clampNumber(dxtn, 0, 10) / 10) * gaugeCirc;

  return (
    <div className="space-y-6">
      {/* Khối A: Tính Điểm Xét Tốt Nghiệp THPT 2025+ */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Cột 1: Điểm 4 môn thi + Học bạ + Khuyến khích/Ưu tiên (7 cols) */}
        <div className="hnue-glass-surface hnue-spotlight-card space-y-5 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs lg:col-span-7 dark:border-white/10 dark:bg-slate-900/95">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 uppercase dark:text-emerald-400">
                <GraduationCap className="h-3.5 w-3.5" /> Thông tư 24/2024/TT-BGDĐT (Từ 2025)
              </div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                1. Điểm 4 môn thi &amp; Học bạ THPT (50% – 50%)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setState(DEFAULT_THPT_STATE)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" /> Đặt lại mẫu
            </button>
          </div>

          {/* 4 môn thi: 2 bắt buộc + 2 tự chọn */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ScoreStepInput
              label="Toán"
              sublabel="Bắt buộc"
              value={state.toan}
              isFailing={state.toan <= 1.0}
              onChange={(val) => setState((prev) => ({ ...prev, toan: val }))}
            />
            <ScoreStepInput
              label="Ngữ văn"
              sublabel="Bắt buộc"
              value={state.van}
              isFailing={state.van <= 1.0}
              onChange={(val) => setState((prev) => ({ ...prev, van: val }))}
            />

            {/* Tự chọn 1 */}
            <div className="space-y-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-3 dark:border-emerald-800/40 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  Môn tự chọn 1
                </span>
                <select
                  value={state.elective1Id}
                  onChange={(e) => {
                    const nextId = e.target.value as ThptElectiveId;
                    setState((prev) => ({
                      ...prev,
                      elective1Id: nextId,
                      elective2Id:
                        prev.elective2Id === nextId ? prev.elective1Id : prev.elective2Id,
                    }));
                  }}
                  className="rounded-lg border border-emerald-200 bg-white px-2 py-1 text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-emerald-700/70 dark:bg-slate-900 dark:text-slate-100"
                >
                  {ELECTIVE_IDS.map((id) => (
                    <option key={id} value={id}>
                      {THPT_SUBJECTS[id].label}
                    </option>
                  ))}
                </select>
              </div>
              <ScoreStepInput
                label={THPT_SUBJECTS[state.elective1Id].label}
                value={state.elective1Score}
                isFailing={state.elective1Score <= 1.0}
                onChange={(val) => setState((prev) => ({ ...prev, elective1Score: val }))}
              />
            </div>

            {/* Tự chọn 2 */}
            <div className="space-y-2 rounded-2xl border border-sky-200/70 bg-sky-50/40 p-3 dark:border-sky-800/40 dark:bg-sky-950/20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                  Môn tự chọn 2
                </span>
                <select
                  value={state.elective2Id}
                  onChange={(e) => {
                    const nextId = e.target.value as ThptElectiveId;
                    setState((prev) => ({
                      ...prev,
                      elective2Id: nextId,
                      elective1Id:
                        prev.elective1Id === nextId ? prev.elective2Id : prev.elective1Id,
                    }));
                  }}
                  className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-xs font-bold text-slate-800 focus:border-sky-500 focus:outline-none dark:border-sky-700/70 dark:bg-slate-900 dark:text-slate-100"
                >
                  {ELECTIVE_IDS.map((id) => (
                    <option key={id} value={id}>
                      {THPT_SUBJECTS[id].label}
                    </option>
                  ))}
                </select>
              </div>
              <ScoreStepInput
                label={THPT_SUBJECTS[state.elective2Id].label}
                value={state.elective2Score}
                isFailing={state.elective2Score <= 1.0}
                onChange={(val) => setState((prev) => ({ ...prev, elective2Score: val }))}
              />
            </div>
          </div>

          {/* Học bạ lớp 10, 11, 12 */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                Điểm trung bình các năm học (Học bạ trọng số 1 : 2 : 3)
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                ĐTB năm học: <span className="text-emerald-600 dark:text-emerald-400">{tbNamHoc.toFixed(2)}</span>
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <ScoreStepInput
                label="Lớp 10"
                sublabel="×1"
                value={state.gpa10}
                step={0.1}
                onChange={(val) => setState((prev) => ({ ...prev, gpa10: val }))}
              />
              <ScoreStepInput
                label="Lớp 11"
                sublabel="×2"
                value={state.gpa11}
                step={0.1}
                onChange={(val) => setState((prev) => ({ ...prev, gpa11: val }))}
              />
              <ScoreStepInput
                label="Lớp 12"
                sublabel="×3"
                value={state.gpa12}
                step={0.1}
                onChange={(val) => setState((prev) => ({ ...prev, gpa12: val }))}
              />
            </div>
          </div>

          {/* Khuyến khích & Ưu tiên */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <ScoreStepInput
              label="Điểm khuyến khích"
              sublabel="Tốt nghiệp"
              value={state.diemKK}
              max={4}
              step={0.5}
              onChange={(val) => setState((prev) => ({ ...prev, diemKK: val }))}
            />
            <ScoreStepInput
              label="Điểm ưu tiên TN"
              sublabel="KV / ĐT"
              value={state.diemUTTn}
              max={2}
              step={0.25}
              onChange={(val) => setState((prev) => ({ ...prev, diemUTTn: val }))}
            />
            <ScoreStepInput
              label="Ưu tiên ĐH tối đa"
              sublabel="Thang 30"
              value={state.diemUTDhMax}
              max={2.75}
              step={0.25}
              onChange={(val) => setState((prev) => ({ ...prev, diemUTDhMax: val }))}
            />
          </div>
        </div>

        {/* Cột 2: Kết quả ĐXTN + Cảnh báo điểm liệt + Goal Seek (5 cols) */}
        <div className="hnue-glass-surface hnue-spotlight-card flex flex-col justify-between space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs lg:col-span-5 dark:border-white/10 dark:bg-slate-900/95">
          <div className="text-center">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              2. Điểm Xét Tốt Nghiệp THPT 2025+
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              ((Tổng 4 môn + ĐKK) / 4 + ĐTB<sub>nh</sub>) / 2 + ĐƯT
            </p>
          </div>

          {/* Semicircle Gauge */}
          <div className="flex flex-col items-center justify-center">
            <svg width="160" height="96" viewBox="0 0 160 96" className="overflow-visible">
              <path
                d="M 28 84 A 52 52 0 0 1 132 84"
                fill="none"
                stroke="currentColor"
                strokeWidth="12"
                strokeLinecap="round"
                className="text-slate-100 dark:text-slate-800"
              />
              <path
                d="M 28 84 A 52 52 0 0 1 132 84"
                fill="none"
                stroke={passedGraduation ? '#10b981' : '#f43f5e'}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={`${gaugeFill} ${gaugeCirc}`}
                style={{ transition: 'stroke-dasharray 0.35s ease' }}
              />
              <text
                x="80"
                y="68"
                textAnchor="middle"
                className="fill-slate-900 text-3xl font-black dark:fill-white"
              >
                {dxtn.toFixed(2)}
              </text>
              <text
                x="80"
                y="88"
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-bold uppercase"
              >
                Thang 10.00
              </text>
            </svg>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              {passedGraduation ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đủ điều kiện ĐỖ Tốt nghiệp
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-extrabold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {failingSubjects.length > 0
                    ? `Chưa đạt do điểm liệt (${failingSubjects.map((s) => s.meta.label).join(', ')})`
                    : 'Chưa đạt ngưỡng ĐXTN ≥ 5.00'}
                </span>
              )}
            </div>
          </div>

          {/* 3 mini stats */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-2 py-2 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Tổng 4 bài thi
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">
                {examSum4.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-2 py-2 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                ĐTB Học bạ (50%)
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">
                {tbNamHoc.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-2 py-2 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                TB mỗi môn thi
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">
                {(examSum4 / 4).toFixed(2)}
              </div>
            </div>
          </div>

          {/* Goal Seek nhẹ */}
          <div className="space-y-2.5 rounded-2xl border border-indigo-200/70 bg-indigo-50/60 p-3.5 dark:border-indigo-800/50 dark:bg-indigo-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-800 dark:text-indigo-200">
                <Target className="h-3.5 w-3.5" /> Mục tiêu ĐXTN (giữ nguyên học bạ)
              </span>
              <div className="flex items-center gap-1">
                {[5.0, 7.0, 8.0, 9.0].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setState((prev) => ({ ...prev, goalTarget: preset }))}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                      Math.abs(state.goalTarget - preset) < 0.01
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-white/80 text-slate-600 hover:bg-white dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {preset.toFixed(1)}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {goalSeek.alreadyReached ? (
                <>
                  Với học bạ <strong>{tbNamHoc.toFixed(2)}</strong>, bạn đã vượt mục tiêu{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {state.goalTarget.toFixed(1)}
                  </strong>{' '}
                  (chỉ cần tránh điểm liệt ≤ 1.0).
                </>
              ) : goalSeek.impossible ? (
                <>
                  Để đạt ĐXTN <strong>{state.goalTarget.toFixed(1)}</strong> với học bạ hiện tại, trung
                  bình mỗi môn thi phải đạt{' '}
                  <strong className="text-rose-600 dark:text-rose-400">
                    {goalSeek.neededAvg.toFixed(2)}đ
                  </strong>{' '}
                  (vượt trần 10đ/môn — cần cải thiện thêm ĐTB lớp 12 hoặc ĐKK).
                </>
              ) : goalSeek.onlyAvoidDiemLiet ? (
                <>
                  Học bạ đang gánh tốt! Chỉ cần giữ tất cả 4 môn trên <strong>1.0đ</strong> là đủ vượt
                  mục tiêu {state.goalTarget.toFixed(1)}.
                </>
              ) : (
                <>
                  Cần đạt trung bình{' '}
                  <strong className="text-indigo-700 dark:text-indigo-300">
                    {goalSeek.neededAvg.toFixed(2)} điểm / môn thi
                  </strong>{' '}
                  ({goalSeek.deltaPerExam > 0 ? `tăng thêm +${goalSeek.deltaPerExam.toFixed(2)}đ/môn` : 'đã đủ'}) để chạm ĐXTN{' '}
                  <strong>{state.goalTarget.toFixed(1)}</strong>.
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Khối B: Quy đổi Điểm Tổ hợp Xét tuyển Đại học 2025 */}
      <div className="hnue-glass-surface hnue-spotlight-card space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs sm:p-6 dark:border-white/10 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Layers className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Tổ hợp Xét tuyển Đại học tự động từ 4 môn thi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Áp dụng công thức giảm trừ điểm ưu tiên Bộ GD&amp;ĐT khi tổng 3 môn ≥ 22.50đ: ĐƯT = ((30 − Tổng) / 7.5) × Max ĐƯT
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" /> {matchedCombinations.length} tổ hợp khả dụng
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {matchedCombinations.map((combo, idx) => (
            <div
              key={`${combo.code}-${combo.name}`}
              className={`relative flex flex-col justify-between space-y-3 rounded-2xl border p-4 transition ${
                idx === 0
                  ? 'border-amber-300/90 bg-gradient-to-br from-amber-50/70 to-white shadow-xs dark:border-amber-700/60 dark:from-amber-950/30 dark:to-slate-900/90'
                  : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-700/70 dark:bg-slate-800/45'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-black ${
                      idx === 0
                        ? 'bg-amber-500 text-white'
                        : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    }`}
                  >
                    {idx === 0 && <Award className="h-3 w-3" />}
                    {combo.code}
                  </span>
                  {combo.hasLiet && (
                    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                      Có môn liệt
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{combo.name}</p>
                {combo.highlight && (
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {combo.highlight}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/60">
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {combo.parts.map((part) => (
                    <span
                      key={part.meta.id}
                      className="rounded-md bg-white/80 px-1.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-900/70 dark:text-slate-300"
                    >
                      {part.meta.shortLabel}: <strong>{part.score.toFixed(2)}</strong>
                    </span>
                  ))}
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Gốc: <strong className="text-slate-700 dark:text-slate-200">{combo.rawSum.toFixed(2)}</strong>
                    {state.diemUTDhMax > 0 && (
                      <>
                        {' '}+ ƯT <strong>{combo.actualUt.toFixed(2)}</strong>
                        {combo.isPriorityDecayed && ' (giảm trừ)'}
                      </>
                    )}
                  </div>
                  <div className="text-lg font-black text-indigo-600 tabular-nums dark:text-indigo-400">
                    {combo.total.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Khối C: Gợi ý đề ôn thi kéo điểm môn yếu */}
      <div className="hnue-glass-surface hnue-spotlight-card space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs sm:p-6 dark:border-white/10 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-600 uppercase dark:text-rose-400">
              <TrendingUp className="h-3.5 w-3.5" /> Kéo điểm môn thấp nhất • Tự động xếp hạng
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Gợi ý đề ôn thi THPTQG môn {activeSubjectMeta.label}
            </h2>
          </div>

          <Link
            to={
              activeCourseObj
                ? `/courses?scope=thpt&course=${encodeURIComponent(activeCourseObj.id)}`
                : '/courses?scope=thpt'
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            Xem kho đề {activeSubjectMeta.shortLabel} THPT <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Interactive subject pills sorted weakest-first */}
        <div className="flex flex-wrap items-center gap-2">
          {sortedByWeakest.map((item, idx) => {
            const isSelected = item.id === activeSubjectId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFocusedSubjectId(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                }`}
              >
                {idx === 0 && (
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] font-black uppercase ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    Yếu nhất
                  </span>
                )}
                <span>{item.meta.label}</span>
                <span className={isSelected ? 'text-indigo-100' : 'text-slate-400'}>
                  ({item.score.toFixed(2)})
                </span>
              </button>
            );
          })}
        </div>

        {loadingQuizzes ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-28 animate-pulse rounded-2xl border border-slate-200/70 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40"
              />
            ))}
          </div>
        ) : suggestedQuizzes.items.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <BookOpen className="h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                Chưa có đề thi thử công khai cho môn <strong>{activeSubjectMeta.label}</strong> — bạn có thể tạo đề chuẩn ma trận 2025 bằng AI trong 30 giây!
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/create"
                className="hnue-cta-gloss inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Soạn đề bằng AI <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                to="/courses?scope=thpt"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Khám phá kho THPT
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {suggestedQuizzes.isFallback && (
              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" /> Môn {activeSubjectMeta.label} chưa có đề riêng — gợi ý các đề THPT nổi bật khác:
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {suggestedQuizzes.items.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 transition hover:border-indigo-300 dark:border-slate-700/70 dark:bg-slate-800/50 dark:hover:border-indigo-600/60"
                >
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      {q.course?.code || activeSubjectMeta.courseCode} • {q.course?.name || activeSubjectMeta.label}
                    </div>
                    <h3 className="line-clamp-2 text-sm font-bold text-slate-900 dark:text-white">
                      {q.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <FileText className="h-3 w-3" /> {q.question_count ?? 0} câu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {q.time_limit_minutes} phút
                      </span>
                    </div>
                  </div>
                  <Link
                    to={`/quiz/${q.id}`}
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    Làm đề ngay <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
