import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ExternalLink,
  Link2,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Tv,
  Video,
  X,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import { formatGradeLevelLabel, GRADE_LEVEL_OPTIONS, isCourseThpt } from '../../lib/studyTrack';
import {
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  parseVideoStudyNote,
} from '../../lib/videoNotes';
import type { Course, GradeLevel, StudyNote } from '../../types/database';
import { GuestNoticeBanner } from '../GuestNoticeBanner';
import { MathChemRenderer } from '../MathChemRenderer';
import { UserAvatar } from '../UserAvatar';

export interface VideoNotesGalleryViewProps {
  embedded: boolean;
  hideCreateBanner?: boolean;
  emptyMessage?: string;
  isAuthenticated: boolean;
  userId?: string | null;
  isAdmin: boolean;
  isThpt: boolean;
  isEnglish?: boolean;
  loading: boolean;
  loadingNoteContent: boolean;
  trackCourses: Course[];
  trackVideos: StudyNote[];
  filteredVideos: StudyNote[];
  selectedCourseId: string;
  onSelectCourseId: (id: string) => void;
  gradeFilter: 'all' | GradeLevel;
  onChangeGradeFilter: (g: 'all' | GradeLevel) => void;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  activeVideo: StudyNote | null;
  onSelectVideo: (note: StudyNote) => void;
  onClosePlayer: () => void;
  copiedVideoLink: boolean;
  onCopyVideoLink: () => void;
  onDeleteVideo: (id: string) => void;
}

export const VideoNotesGalleryView: React.FC<VideoNotesGalleryViewProps> = ({
  embedded,
  hideCreateBanner = false,
  emptyMessage,
  isAuthenticated,
  userId,
  isAdmin,
  isThpt,
  isEnglish = false,
  loading,
  loadingNoteContent,
  trackCourses,
  trackVideos,
  filteredVideos,
  selectedCourseId,
  onSelectCourseId,
  gradeFilter,
  onChangeGradeFilter,
  searchQuery,
  onChangeSearchQuery,
  activeVideo,
  onSelectVideo,
  onClosePlayer,
  copiedVideoLink,
  onCopyVideoLink,
  onDeleteVideo,
}) => {
  const createVideoLink =
    selectedCourseId !== 'all'
      ? `/create?mode=video&courseId=${selectedCourseId}`
      : '/create?mode=video';

  const activeMeta = activeVideo ? parseVideoStudyNote(activeVideo) : null;
  const activeGradeLabel = activeVideo ? formatGradeLevelLabel(activeVideo.grade_level, true) : null;
  const activeMarkdown = activeMeta?.cleanMarkdown?.trim() || activeVideo?.summary?.trim() || '';

  return (
    <div
      className={
        embedded
          ? 'space-y-4 print:hidden'
          : 'mx-auto max-w-7xl space-y-6 px-4 py-8 print:hidden sm:px-6'
      }
    >
      {embedded ? (
        isAuthenticated && !hideCreateBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <PlayCircle className="h-4 w-4 text-rose-500" />
              <span>Bấm vào thẻ video để xem trực tiếp và đọc ghi chú công thức kèm theo</span>
            </div>
            <Link
              to={createVideoLink}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
            >
              <Plus className="h-4 w-4" />
              Thêm Video mới
            </Link>
          </div>
        )
      ) : (
        <>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <Link
                to="/courses?tab=videos"
                className="mb-2 inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline dark:text-rose-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Quay lại Kho Video
              </Link>
              <h1 className="font-editorial flex items-center gap-2 text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                <Video className="h-6 w-6 shrink-0 text-rose-500" />
                Kho Video Bài Giảng &amp; Ôn Tập
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Tổng hợp video ôn thi cô đọng theo {isEnglish ? 'chứng chỉ' : isThpt ? 'môn học' : 'học phần'} kèm ghi chú công thức
              </p>
            </div>

            {isAuthenticated && (
              <Link
                to={createVideoLink}
                className="hnue-spring-btn inline-flex items-center gap-1.5 self-start rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 sm:self-auto"
              >
                <Plus className="h-4 w-4" />
                Thêm Video mới
              </Link>
            )}
          </div>

          {!isAuthenticated && (
            <GuestNoticeBanner message="Bạn đang xem kho video học tập công khai ở chế độ Khách." />
          )}
        </>
      )}

      {/* Search + Grade/Course Filters */}
      <div className="space-y-3">
        {!embedded && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onChangeSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề video, kênh nguồn, môn học..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onChangeSearchQuery('')}
                  title="Xóa tìm kiếm"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {(() => {
          const coursesWithVideos = trackCourses.filter(
            (c) => trackVideos.some((n) => n.course_id === c.id) || selectedCourseId === c.id,
          );
          if (coursesWithVideos.length <= 1 && selectedCourseId === 'all') return null;
          return (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSelectCourseId('all')}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedCourseId === 'all'
                    ? 'bg-rose-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                Tất cả
              </button>
              {coursesWithVideos.map((c) => {
                const color = getCourseColor(c.code, c.category);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCourseId(c.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      selectedCourseId === c.id
                        ? color.pillActive
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {c.code} — {c.name}
                  </button>
                );
              })}
            </div>
          );
        })()}

        {isThpt && !embedded && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeGradeFilter('all')}
              className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                gradeFilter === 'all'
                  ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              Tất cả khối
            </button>
            {GRADE_LEVEL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeGradeFilter(opt.value)}
                className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                  gradeFilter === opt.value
                    ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Video Player (only rendered when a video is selected or opened via /notes/:noteId) */}
      {activeVideo && activeMeta?.isVideo && activeMeta.youtubeId && (
        <section
          id="video-player-panel"
          className="hnue-glass-surface scroll-mt-24 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/95"
        >
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-md">
                <iframe
                  key={activeMeta.youtubeId}
                  src={getYouTubeEmbedUrl(activeMeta.youtubeId)}
                  title={activeVideo.title}
                  className="h-full w-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-4 lg:col-span-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        getCourseColor(activeVideo.course?.code, activeVideo.course?.category).badge
                      }`}
                    >
                      {activeVideo.course?.code} • {activeVideo.course?.name}
                    </span>
                    {activeGradeLabel && (
                      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {activeGradeLabel}
                      </span>
                    )}
                    {activeVideo.is_official && (
                      <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        {isCourseThpt(activeVideo.course) ? 'Chuẩn THPT' : 'Chuẩn HNUE'}
                      </span>
                    )}
                  </div>

                  {embedded && (
                    <button
                      type="button"
                      onClick={onClosePlayer}
                      title="Đóng trình phát video"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      <X className="h-3.5 w-3.5" /> Đóng
                    </button>
                  )}
                </div>

                <h2 className="font-editorial text-xl font-bold leading-snug text-slate-900 sm:text-2xl dark:text-white">
                  {activeVideo.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {activeMeta.channelName && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                      <Tv className="h-3.5 w-3.5 text-rose-500" />
                      📺 Kênh: {activeMeta.channelName}
                    </span>
                  )}
                  <a
                    href={activeMeta.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-rose-600 hover:underline dark:text-rose-400"
                  >
                    Mở trên YouTube <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="flex min-w-0 items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <UserAvatar
                    src={activeVideo.author?.avatar_url}
                    name={activeVideo.author?.full_name || 'Thành viên'}
                    size="xs"
                  />
                  <span className="shrink-0">Đóng góp:</span>
                  {activeVideo.author_id ? (
                    <Link
                      to={`/user/${activeVideo.author_id}`}
                      className="truncate font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {activeVideo.author?.full_name || 'Thành viên'}
                    </Link>
                  ) : (
                    <span className="truncate font-semibold text-slate-600 dark:text-slate-300">
                      Thành viên
                    </span>
                  )}
                </div>

                {loadingNoteContent && !activeVideo.content ? (
                  <div className="space-y-2 pt-2">
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3.5 w-5/6 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                  </div>
                ) : (
                  activeMarkdown && (
                    <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                      <MathChemRenderer content={activeMarkdown} />
                    </div>
                  )
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onCopyVideoLink}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedVideoLink ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  {copiedVideoLink ? 'Đã chép link' : 'Sao chép link'}
                </button>

                <Link
                  to={activeVideo.course_id ? `/courses/${activeVideo.course_id}` : '/courses'}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Làm đề môn này
                </Link>

                {userId && activeVideo.author_id === userId && (
                  <>
                    <Link
                      to={`/create?mode=video&noteId=${activeVideo.id}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                      title="Chỉnh sửa video"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Sửa
                    </Link>
                    <button
                      type="button"
                      onClick={() => onDeleteVideo(activeVideo.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-rose-500 hover:bg-rose-50 dark:border-slate-700 dark:hover:bg-rose-950/40"
                      title="Xóa video"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa
                    </button>
                  </>
                )}

                {isAdmin && activeVideo.author_id !== userId && (
                  <>
                    <Link
                      to={`/create?mode=video&noteId=${activeVideo.id}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Sửa (Admin)
                    </Link>
                    <button
                      type="button"
                      onClick={() => onDeleteVideo(activeVideo.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa (Admin)
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Video Grid (lazy thumbnails only — zero off-screen iframes) */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800"
            />
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {emptyMessage ||
            (searchQuery
              ? 'Không tìm thấy video phù hợp với từ khóa.'
              : 'Chưa có video bài giảng nào cho mục này.')}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVideos.map((videoNote) => {
            const vMeta = parseVideoStudyNote(videoNote);
            if (!vMeta.youtubeId) return null;
            const isSelected = activeVideo?.id === videoNote.id;
            const gradeBadge = formatGradeLevelLabel(videoNote.grade_level, true);
            const color = getCourseColor(videoNote.course?.code, videoNote.course?.category);

            return (
              <button
                key={videoNote.id}
                type="button"
                onClick={() => onSelectVideo(videoNote)}
                className={`hnue-glass-card hnue-spotlight-card group flex flex-col overflow-hidden rounded-2xl border text-left transition ${
                  isSelected
                    ? 'border-rose-500 ring-2 ring-rose-400/50 bg-rose-50/40 dark:border-rose-500 dark:bg-rose-950/20'
                    : 'border-slate-200 bg-white/95 hover:border-rose-300 dark:border-slate-800 dark:bg-slate-900/95 dark:hover:border-rose-700'
                }`}
              >
                <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                  <img
                    src={getYouTubeThumbnailUrl(vMeta.youtubeId)}
                    alt={videoNote.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/35">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-600/95 text-white shadow-lg transition group-hover:scale-110">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                  </div>
                  {vMeta.channelName && (
                    <span className="absolute right-2 bottom-2 rounded-lg bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                      📺 {vMeta.channelName}
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className={`rounded-md px-2 py-0.5 font-bold ${color.badge}`}>
                        {videoNote.course?.name || (isEnglish ? 'Chứng chỉ chung' : isThpt ? 'Môn học chung' : 'Học phần chung')}
                      </span>
                      {gradeBadge && (
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {gradeBadge}
                        </span>
                      )}
                    </div>
                    <h3 className="line-clamp-2 text-sm font-bold leading-snug text-slate-900 group-hover:text-rose-600 dark:text-white dark:group-hover:text-rose-400">
                      {videoNote.title}
                    </h3>
                    {videoNote.summary && (
                      <p className="line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        {videoNote.summary}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-semibold dark:border-slate-800">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <UserAvatar
                        src={videoNote.author?.avatar_url}
                        name={videoNote.author?.full_name || 'Thành viên'}
                        size="xs"
                      />
                      <span className="truncate text-slate-600 dark:text-slate-300">
                        {videoNote.author?.full_name || 'Thành viên'}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 font-bold text-rose-600 dark:text-rose-400">
                      <PlayCircle className="h-3.5 w-3.5" />
                      {isSelected ? 'Đang phát' : 'Xem ngay'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
