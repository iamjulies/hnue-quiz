import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Clock, FileText, Swords, User } from 'lucide-react';
import { cfArena } from '../../lib/cfDataApi';
import { fetchPublicProfilesWithFallback } from '../../lib/profile';
import { fetchFromR2Cdn, queryPublicWithFallback } from '../../lib/supabase';
import { UserAvatar } from '../UserAvatar';
import type { Profile, Quiz, StudyNote } from '../../types/database';

export type InternalLinkKind = 'quiz' | 'user' | 'notes' | 'arena';

export interface ParsedInternalLink {
  kind: InternalLinkKind;
  id: string;
  path: string;
}

const INTERNAL_LINK_REGEX =
  /(?:https?:\/\/(?:hnue-quiz\.iamjulies\.id\.vn|iamjulies\.id\.vn|hnue-quiz\.pages\.dev|localhost(?::\d+)?))?\/(quiz|user|notes|arena)\/([0-9a-f]{8}-[0-9a-f-]{27}|[A-Za-z0-9_-]{6,})|\[arena:([A-Za-z0-9]{6})\]/gi;

export function extractInternalLinks(text?: string | null): ParsedInternalLink[] {
  if (!text) return [];
  const seen = new Set<string>();
  const results: ParsedInternalLink[] = [];
  let match: RegExpExecArray | null;
  INTERNAL_LINK_REGEX.lastIndex = 0;
  while ((match = INTERNAL_LINK_REGEX.exec(text)) !== null) {
    const kind = (match[3] ? 'arena' : match[1].toLowerCase()) as InternalLinkKind;
    const rawId = match[3] || match[2];
    const id = kind === 'arena' ? rawId.toUpperCase() : rawId;
    const key = `${kind}:${id}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ kind, id, path: `/${kind}/${id}` });
      if (results.length >= 2) break;
    }
  }
  return results;
}

interface PreviewData {
  kind: InternalLinkKind;
  title: string;
  subtitle?: string;
  badge?: string;
  avatarUrl?: string | null;
  meta?: string;
}

const previewMemoryCache = new Map<string, PreviewData | null>();
const inflightPreviewMap = new Map<string, Promise<PreviewData | null>>();

async function loadInternalLinkPreview(link: ParsedInternalLink): Promise<PreviewData | null> {
  const key = `${link.kind}:${link.id}`;
  if (previewMemoryCache.has(key)) {
    return previewMemoryCache.get(key) ?? null;
  }
  const existing = inflightPreviewMap.get(key);
  if (existing) return existing;

  const task = (async (): Promise<PreviewData | null> => {
    try {
      if (link.kind === 'quiz') {
        let quiz: Quiz | null = null;
        const bundle = await fetchFromR2Cdn<{ quiz?: Quiz; questions?: unknown[] }>(
          `quizzes/${link.id}.json`,
        );
        if (bundle?.quiz) {
          quiz = {
            ...bundle.quiz,
            question_count: Array.isArray(bundle.questions)
              ? bundle.questions.length
              : bundle.quiz.question_count,
          };
        } else {
          const catalog = await fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json');
          if (Array.isArray(catalog)) {
            quiz = catalog.find((q) => q.id === link.id) ?? null;
          }
        }
        if (!quiz) {
          const { data } = await queryPublicWithFallback((client) =>
            client
              .from('quizzes')
              .select(
                'id, title, share_code, time_limit_minutes, question_count, course:courses(code, name)',
              )
              .eq('id', link.id)
              .maybeSingle(),
          );
          quiz = (data as unknown as Quiz | null) ?? null;
        }
        if (!quiz) return null;
        const courseLabel = quiz.course
          ? `${quiz.course.code} — ${quiz.course.name}`
          : undefined;
        const qCount = Number(quiz.question_count) || 0;
        const tLimit = Number(quiz.time_limit_minutes) || 0;
        const metaParts = [];
        if (qCount > 0) metaParts.push(`${qCount} câu`);
        if (tLimit > 0) metaParts.push(`${tLimit} phút`);
        if (quiz.share_code) metaParts.push(`#${quiz.share_code}`);
        return {
          kind: 'quiz',
          title: quiz.title,
          subtitle: courseLabel,
          badge: quiz.course?.code || 'Bộ đề',
          meta: metaParts.join(' • '),
        };
      }

      if (link.kind === 'arena') {
        const room = await cfArena.getRoomState(link.id);
        if (!room) return null;
        const modeLabel = room.mode === 'race' ? 'Đua cả đề' : 'Đấu từng câu (Kahoot)';
        const statusLabel =
          room.status === 'finished'
            ? 'Đã kết thúc'
            : room.status === 'lobby'
              ? 'Đang mở sảnh chờ'
              : 'Đang diễn ra';
        return {
          kind: 'arena',
          title: room.quizTitle,
          subtitle: `Chủ phòng: ${room.hostName} • ${modeLabel}`,
          badge: `⚔️ Phòng #${room.roomCode}`,
          meta: `${statusLabel} • ${room.players.length} người tham gia`,
        };
      }

      if (link.kind === 'notes') {
        let note: StudyNote | null = null;
        const catalog = await fetchFromR2Cdn<StudyNote[]>('catalog/study_notes.json');
        if (Array.isArray(catalog)) {
          note = catalog.find((n) => n.id === link.id) ?? null;
        }
        if (!note) {
          const { data } = await queryPublicWithFallback((client) =>
            client
              .from('study_notes')
              .select('id, title, summary, course:courses(code, name)')
              .eq('id', link.id)
              .maybeSingle(),
          );
          note = (data as unknown as StudyNote | null) ?? null;
        }
        if (!note) return null;
        return {
          kind: 'notes',
          title: note.title,
          subtitle: note.course ? `${note.course.code} — ${note.course.name}` : 'Tóm tắt Lý thuyết',
          badge: 'Lý thuyết',
          meta: note.summary?.trim() || undefined,
        };
      }

      // link.kind === 'user'
      let prof: Pick<
        Profile,
        'id' | 'full_name' | 'student_class' | 'school' | 'avatar_url'
      > & { faculty?: string } | null = null;
      const lb = await fetchFromR2Cdn<{ profiles?: Record<string, Profile> }>(
        'catalog/leaderboard-attempts.json',
      );
      if (lb?.profiles?.[link.id]) {
        prof = lb.profiles[link.id];
      } else {
        const profMap = await fetchPublicProfilesWithFallback([link.id]);
        prof = profMap.get(link.id) ?? null;
      }
      if (!prof) return null;
      const sub = [prof.student_class, prof.faculty, prof.school].filter(Boolean).join(' • ');
      return {
        kind: 'user',
        title: prof.full_name?.trim() || 'Thành viên HNUE Quiz',
        subtitle: sub || 'Thành viên cộng đồng HNUE Quiz',
        avatarUrl: prof.avatar_url,
        badge: 'Hồ sơ',
      };
    } catch {
      return null;
    }
  })();

  inflightPreviewMap.set(key, task);
  const res = await task;
  inflightPreviewMap.delete(key);
  previewMemoryCache.set(key, res);
  return res;
}

interface ChatInternalLinkPreviewProps {
  link: ParsedInternalLink;
  isMine: boolean;
  onNavigate: (path: string) => void;
}

export const ChatInternalLinkPreview: React.FC<ChatInternalLinkPreviewProps> = ({
  link,
  isMine,
  onNavigate,
}) => {
  const [data, setData] = useState<PreviewData | null | undefined>(() => {
    const key = `${link.kind}:${link.id}`;
    return previewMemoryCache.has(key) ? previewMemoryCache.get(key) : undefined;
  });

  useEffect(() => {
    let active = true;
    void loadInternalLinkPreview(link).then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [link]);

  if (!data) return null;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onNavigate(link.path);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onNavigate(link.path);
        }
      }}
      className={`mt-2 cursor-pointer rounded-xl border p-2.5 text-left transition ${
        isMine
          ? 'border-white/25 bg-white/15 text-white hover:bg-white/25'
          : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {data.kind === 'user' ? (
          <UserAvatar src={data.avatarUrl} name={data.title} size="sm" className="shrink-0" />
        ) : (
          <span
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              isMine
                ? 'bg-white/20 text-white'
                : data.kind === 'notes'
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : data.kind === 'arena'
                    ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
            }`}
          >
            {data.kind === 'notes' ? (
              <FileText className="h-3.5 w-3.5" />
            ) : data.kind === 'arena' ? (
              <Swords className="h-3.5 w-3.5" />
            ) : (
              <BookOpen className="h-3.5 w-3.5" />
            )}
          </span>
        )}

        <div className="min-w-0 flex-1">
          {data.badge && (
            <span
              className={`mb-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[9px] font-extrabold uppercase ${
                isMine
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {data.kind === 'user' && <User className="h-2.5 w-2.5" />}
              {data.badge}
            </span>
          )}
          <div className="line-clamp-2 text-[11px] leading-snug font-extrabold">{data.title}</div>
          {data.subtitle && (
            <div className="mt-0.5 line-clamp-1 text-[10px] opacity-85">{data.subtitle}</div>
          )}
          {data.meta && (
            <div className="mt-0.5 line-clamp-1 flex items-center gap-1 text-[10px] opacity-80">
              {data.kind === 'quiz' && <Clock className="h-2.5 w-2.5 shrink-0" />}
              <span className="truncate">{data.meta}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] font-bold opacity-90">
        <span>Mở ngay</span>
        <ArrowRight className="h-3 w-3" />
      </div>
    </div>
  );
};
