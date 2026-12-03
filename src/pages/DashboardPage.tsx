import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  Flame,
  History,
  LayoutDashboard,
  RotateCcw,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import type { Attempt, Question, Quiz } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';

interface WrongQuestionItem {
  question: Question;
  quizTitle: string;
  quizId: string;
}

export const DashboardPage: React.FC = () => {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<'history' | 'mistakes' | 'my-quizzes'>('history');
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [wrongItems, setWrongItems] = useState<WrongQuestionItem[]>([]);
  const [myQuizzes, setMyQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let active = true;
    async function load() {
      setLoading(true);
      const [attRes, myQRes, ansRes] = await Promise.all([
        supabase
          .from('attempts')
          .select('*, quiz:quizzes(id, title, share_code, course:courses(name))')
          .eq('user_id', user!.id)
          .order('completed_at', { ascending: false })
          .limit(30),
        supabase
          .from('quizzes')
          .select('*, course:courses(*), questions(count)')
          .eq('author_id', user!.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('attempt_answers')
          .select('question_id, is_correct, created_at, question:questions(*, quiz:quizzes(id, title))')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      if (!active) return;

      if (attRes.data) setAttempts(attRes.data as Attempt[]);
      if (myQRes.data) {
        setMyQuizzes(
          (myQRes.data as Array<Quiz & { questions?: Array<{ count: number }> }>).map((q) => ({
            ...q,
            question_count: q.questions?.[0]?.count ?? 0,
          })),
        );
      }

      if (ansRes.data) {
        const latestByQuestion = new Map<
          string,
          { isCorrect: boolean; question: Question; quizTitle: string; quizId: string }
        >();

        for (const row of ansRes.data as unknown as Array<{
          question_id: string;
          is_correct: boolean;
          question: (Question & { quiz?: { id: string; title: string } }) | null;
        }>) {
          if (!latestByQuestion.has(row.question_id) && row.question) {
            latestByQuestion.set(row.question_id, {
              isCorrect: row.is_correct,
              question: row.question,
              quizTitle: row.question.quiz?.title || 'Bộ đề Hóa học',
              quizId: row.question.quiz?.id || row.question.quiz_id,
            });
          }
        }

        const list: WrongQuestionItem[] = [];
        latestByQuestion.forEach((val) => {
          if (!val.isCorrect) {
            list.push({
              question: val.question,
              quizTitle: val.quizTitle,
              quizId: val.quizId,
            });
          }
        });
        setWrongItems(list);
      }

      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [user?.id]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <LayoutDashboard className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
          <h1 className="text-xl font-extrabold">Đăng nhập để xem tiến độ cá nhân</h1>
          <p className="mt-2 text-sm text-slate-500">
            Theo dõi lịch sử thi thử, điểm trung bình và tự động lưu toàn bộ các câu bạn làm sai.
          </p>
          <Link
            to="/login"
            state={{ from: '/dashboard' }}
            className="mt-5 inline-block rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white"
          >
            Đăng nhập ngay
          </Link>
        </div>
      </div>
    );
  }

  const avgScore =
    attempts.length > 0
      ? (attempts.reduce((s, a) => s + Number(a.score), 0) / attempts.length).toFixed(2)
      : '—';

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Xin chào, {profile?.full_name || user.email}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {profile?.student_class || 'Sinh viên Khoa Hóa học — Trường ĐHSP Hà Nội'}
            </p>
          </div>
          <Link
            to="/create"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Tạo bộ đề mới
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl bg-indigo-50/70 p-4 dark:bg-indigo-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <History className="h-4 w-4" /> Số lượt đã làm
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {attempts.length}
            </div>
          </div>

          <div className="rounded-2xl bg-emerald-50/70 p-4 dark:bg-emerald-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Award className="h-4 w-4" /> Điểm trung bình
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {avgScore} <span className="text-xs font-normal text-slate-500">/ 10</span>
            </div>
          </div>

          <div className="rounded-2xl bg-amber-50/70 p-4 dark:bg-amber-950/30">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
              <Flame className="h-4 w-4" /> Ngân hàng câu sai
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
              {wrongItems.length} <span className="text-xs font-normal text-slate-500">câu cần ôn</span>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'history'
              ? 'bg-indigo-600 text-white'
              : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          Lịch sử làm bài ({attempts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('mistakes')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'mistakes'
              ? 'bg-amber-500 text-white'
              : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          Ngân hàng câu sai ({wrongItems.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('my-quizzes')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'my-quizzes'
              ? 'bg-indigo-600 text-white'
              : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          Bộ đề tôi tạo ({myQuizzes.length})
        </button>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      ) : tab === 'history' ? (
        <div className="space-y-3">
          {attempts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              Bạn chưa làm bài kiểm tra nào.{' '}
              <Link to="/courses" className="font-bold text-indigo-600 underline">
                Vào kho đề thử ngay!
              </Link>
            </div>
          ) : (
            attempts.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {a.mode === 'exam' ? 'Thi thử' : a.mode === 'study' ? 'Ôn tập' : 'Ôn câu sai'}
                    </span>
                    <span className="text-xs text-slate-400">
                      {new Date(a.completed_at).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {a.quiz?.title || 'Bộ đề Hóa học'}
                  </h3>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-base font-black text-indigo-600 dark:text-indigo-400">
                      {Number(a.score).toFixed(2)}/10
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-slate-500">
                      <Clock className="h-3 w-3" /> {a.correct_count}/{a.total_questions} câu
                    </div>
                  </div>
                  <Link
                    to={`/quiz/${a.quiz_id}`}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Làm lại
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === 'mistakes' ? (
        <div className="space-y-4">
          {wrongItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Tuyệt vời! Bạn không còn câu sai nào tồn đọng.
              </p>
            </div>
          ) : (
            wrongItems.map(({ question, quizTitle, quizId }) => {
              const picked = revealedIds[question.id];
              return (
                <div
                  key={question.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-600 dark:text-amber-400">
                      Từ đề: {quizTitle}
                    </span>
                    <Link
                      to={`/quiz/${quizId}`}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <RotateCcw className="h-3 w-3" /> Luyện lại trong đề
                    </Link>
                  </div>

                  <div className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                    <MathChemRenderer content={question.content} />
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {question.options.map((opt, idx) => {
                      const isRevealed = picked !== undefined;
                      const isCorrect = idx === question.correct_index;
                      const isPicked = idx === picked;
                      let cls =
                        'border-slate-200 bg-slate-50 hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950';
                      if (isRevealed) {
                        if (isCorrect) {
                          cls =
                            'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
                        } else if (isPicked) {
                          cls = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40';
                        }
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => ({ ...prev, [question.id]: idx }))
                          }
                          className={`rounded-xl border p-3 text-left text-xs transition ${cls}`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + idx)}.</strong>
                          <MathChemRenderer content={opt} inline />
                        </button>
                      );
                    })}
                  </div>

                  {picked !== undefined && question.explanation && (
                    <div className="mt-3 rounded-xl bg-indigo-50/60 p-3 text-xs text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                      <strong>Giải thích: </strong>
                      <MathChemRenderer content={question.explanation} />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {myQuizzes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
              Bạn chưa tạo bộ đề nào.
            </div>
          ) : (
            myQuizzes.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Mã: {q.share_code} • {q.question_count ?? 0} câu
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{q.title}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/edit/${q.id}`}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Chỉnh sửa"
                  >
                    <Edit3 className="h-4 w-4" />
                  </Link>
                  <Link
                    to={`/quiz/${q.id}`}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Mở
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
