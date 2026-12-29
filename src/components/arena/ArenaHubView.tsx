import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crown,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import type { ArenaMode, ArenaPublicRoomItem, ArenaVisibility } from '../../lib/cfDataApi';
import type { Quiz } from '../../types/database';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import { ArenaSettingsControls } from './ArenaSettingsControls';
import { formatMmSs } from './arenaHelpers';

export interface ArenaHubViewProps {
  userId?: string | null;
  isThpt: boolean;
  isEnglish?: boolean;
  joinCodeInput: string;
  joinError: string;
  onJoinCodeChange: (value: string) => void;
  onJoinByCode: (e: React.FormEvent) => void;
  quizSearch: string;
  onQuizSearchChange: (value: string) => void;
  loadingQuizzes: boolean;
  filteredHubQuizzes: Quiz[];
  selectedQuizId: string;
  onSelectQuizId: (id: string) => void;
  selectedQuizObj: Quiz | null;
  createMode: ArenaMode;
  onChangeCreateMode: (mode: ArenaMode) => void;
  createVisibility: ArenaVisibility;
  onChangeCreateVisibility: (vis: ArenaVisibility) => void;
  timePerQuestionSec: number;
  onChangeTimePerQuestionSec: (sec: number) => void;
  raceMinutes: number;
  onChangeRaceMinutes: (mins: number) => void;
  maxQuestions: number;
  onChangeMaxQuestions: (limit: number) => void;
  guestAllowed: boolean;
  onChangeGuestAllowed: (val: boolean) => void;
  allowLateJoin: boolean;
  onChangeAllowLateJoin: (val: boolean) => void;
  enablePowerUps: boolean;
  onChangeEnablePowerUps: (val: boolean) => void;
  creatingRoom: boolean;
  createError: string;
  onCreateRoom: () => void;
  publicRooms: ArenaPublicRoomItem[];
  loadingPublicRooms: boolean;
  onRefreshPublicRooms: () => void;
  hubNowTick: number;
  serverOffsetMs: number;
  pendingPublicLateRoom: ArenaPublicRoomItem | null;
  onChangePendingPublicLateRoom: (room: ArenaPublicRoomItem | null) => void;
}

export const ArenaHubView: React.FC<ArenaHubViewProps> = ({
  userId,
  isThpt,
  isEnglish = false,
  joinCodeInput,
  joinError,
  onJoinCodeChange,
  onJoinByCode,
  quizSearch,
  onQuizSearchChange,
  loadingQuizzes,
  filteredHubQuizzes,
  selectedQuizId,
  onSelectQuizId,
  selectedQuizObj,
  createMode,
  onChangeCreateMode,
  createVisibility,
  onChangeCreateVisibility,
  timePerQuestionSec,
  onChangeTimePerQuestionSec,
  raceMinutes,
  onChangeRaceMinutes,
  maxQuestions,
  onChangeMaxQuestions,
  guestAllowed,
  onChangeGuestAllowed,
  allowLateJoin,
  onChangeAllowLateJoin,
  enablePowerUps,
  onChangeEnablePowerUps,
  creatingRoom,
  createError,
  onCreateRoom,
  publicRooms,
  loadingPublicRooms,
  onRefreshPublicRooms,
  hubNowTick,
  serverOffsetMs,
  pendingPublicLateRoom,
  onChangePendingPublicLateRoom,
}) => {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-6xl space-y-6 overflow-x-hidden px-4 py-6 sm:px-6 lg:py-8">
      <div className="hnue-glass-surface hnue-spotlight-card relative overflow-hidden rounded-3xl border border-indigo-200/80 bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-6 text-white shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-extrabold backdrop-blur-xs">
              <Swords className="h-3.5 w-3.5 text-amber-300" />
              Đấu Trường Live • Kahoot &amp; Race
            </span>
            <h1 className="font-editorial break-words text-2xl font-black tracking-tight sm:text-3xl">
              Phòng Thi Đấu Trực Tiếp Cùng Lớp
            </h1>
            <p className="max-w-2xl break-words text-xs leading-relaxed text-indigo-100 sm:text-sm">
              Tạo phòng đấu từng câu kiểu Kahoot (chấm điểm tốc độ 500–1000đ) hoặc Đua cả đề dài
              40–80 câu với bảng xếp hạng nhảy trực tiếp theo thời gian thực.
            </p>
          </div>
          <Link
            to="/courses"
            className="hnue-spring-btn inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-white/25 bg-white/15 px-4 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/25"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Về kho đề
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Join with 6-char room code */}
        <div className="hnue-glass-surface hnue-spotlight-card min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-5 dark:border-white/10 dark:bg-slate-900/85">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Zap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Tham gia bằng mã phòng
              </h2>
              <p className="break-words text-xs text-slate-500 dark:text-slate-400">
                Nhập mã 6 ký tự từ chủ phòng hoặc link mời
              </p>
            </div>
          </div>

          <form onSubmit={onJoinByCode} className="space-y-3">
            <input
              type="text"
              maxLength={6}
              value={joinCodeInput}
              onChange={(e) =>
                onJoinCodeChange(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
              }
              placeholder="VD: K9M4P2"
              className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-3 py-3.5 text-center font-mono text-xl font-black tracking-[0.18em] text-slate-900 uppercase outline-none focus:border-indigo-500 focus:bg-white sm:px-4 sm:text-2xl sm:tracking-[0.28em] dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-950"
            />
            {joinError && (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{joinError}</p>
            )}
            <button
              type="submit"
              className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-emerald-700"
            >
              Vào phòng ngay <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <p className="font-bold text-slate-800 dark:text-slate-100">Mẹo thi đấu nhanh:</p>
            <ul className="mt-1.5 list-disc space-y-1 break-words pl-4">
              <li>
                <strong>Đấu từng câu (Kahoot):</strong> Trả lời đúng càng nhanh điểm càng cao
                (500–1000đ/câu), hiện giải thích LaTeX ngay sau mỗi câu.
              </li>
              <li>
                <strong>Đua cả đề:</strong> Phù hợp đề dài 40–80 câu, tự do chuyển câu và xem thanh
                tiến độ bạn bè nhảy realtime.
              </li>
            </ul>
          </div>
        </div>

        {/* Right: Create new Arena room */}
        <div className="hnue-glass-surface hnue-spotlight-card min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-7 dark:border-white/10 dark:bg-slate-900/85">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Crown className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Mở phòng Đấu Trường mới
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chọn bộ đề công khai bất kỳ (từ 3 câu trở lên)
                </p>
              </div>
            </div>
            {!userId && (
              <Link
                to="/login?redirect=/arena"
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                Đăng nhập để làm chủ phòng
              </Link>
            )}
          </div>

          <div className="space-y-4">
            {/* Search & Select Quiz */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                1. Chọn bộ đề thi đấu
              </label>
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={quizSearch}
                  onChange={(e) => onQuizSearchChange(e.target.value)}
                  placeholder={
                    isEnglish
                      ? 'Tìm tên đề, mã đề, chứng chỉ...'
                      : isThpt
                        ? 'Tìm tên đề, mã đề, môn học...'
                        : 'Tìm tên đề, mã đề, học phần...'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              {loadingQuizzes ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tải kho đề...
                </div>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/50">
                  {filteredHubQuizzes.map((q) => {
                    const active = q.id === selectedQuizId;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => onSelectQuizId(q.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-100'
                            : 'border-transparent bg-white/80 text-slate-700 hover:border-slate-200 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{q.title}</p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {q.course?.name || (isEnglish ? 'Chứng chỉ chung' : isThpt ? 'Môn học chung' : 'Học phần chung')} •{' '}
                            {q.question_count ?? 0} câu
                            {q.share_code ? ` • #${q.share_code}` : ''}
                          </p>
                        </div>
                        {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />}
                      </button>
                    );
                  })}
                  {filteredHubQuizzes.length === 0 && (
                    <p className="py-4 text-center text-xs text-slate-400">
                      Không tìm thấy bộ đề phù hợp.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Mode Selection */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                2. Chế độ đấu
              </label>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onChangeCreateMode('kahoot')}
                  className={`rounded-2xl border p-3 text-left transition ${
                    createMode === 'kahoot'
                      ? 'border-indigo-500 bg-indigo-50/90 ring-2 ring-indigo-300 dark:border-indigo-400 dark:bg-indigo-950/60 dark:ring-indigo-500/30'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
                    <Zap className="h-4 w-4" /> Đấu từng câu (Kahoot)
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Đếm ngược mỗi câu, cộng điểm theo tốc độ phản xạ.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCreateMode('race')}
                  className={`rounded-2xl border p-3 text-left transition ${
                    createMode === 'race'
                      ? 'border-amber-500 bg-amber-50/90 ring-2 ring-amber-300 dark:border-amber-400 dark:bg-amber-950/50 dark:ring-amber-500/30'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                    <Sparkles className="h-4 w-4" /> Đua cả đề (Quizizz)
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Hợp đề dài 40–80 câu, tự làm theo nhịp riêng &amp; đua tiến độ.
                  </p>
                </button>
              </div>
            </div>

            {/* Visibility (Public vs Private) */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                3. Hiển thị phòng
              </label>
              <LiquidSegmentedTabs
                value={createVisibility}
                onChange={onChangeCreateVisibility}
                variant="compact"
                wrap
                ariaLabel="Hiển thị phòng"
                items={[
                  {
                    id: 'public',
                    label: '🌍 Công khai',
                    title: 'Hiện trên danh sách phòng Đấu Trường đang Live',
                    capsuleClassName: 'bg-gradient-to-b from-emerald-500 to-teal-600',
                  },
                  {
                    id: 'private',
                    label: '🔒 Riêng tư',
                    title: 'Chỉ tham gia qua mã phòng 6 ký tự hoặc link mời',
                  },
                ]}
              />
              <p className="mt-1.5 break-words text-[11px] text-slate-500 dark:text-slate-400">
                Công khai: hiện ở danh sách Live • Riêng tư: chỉ vào qua mã/link mời.
              </p>
            </div>

            {/* Time & Question Count */}
            <ArenaSettingsControls
              mode={createMode}
              timePerQuestionSec={timePerQuestionSec}
              raceMinutes={raceMinutes}
              questionLimit={maxQuestions}
              totalQuestions={Number(selectedQuizObj?.question_count ?? 0)}
              guestAllowed={guestAllowed}
              allowLateJoin={allowLateJoin}
              enablePowerUps={enablePowerUps}
              onChange={(patch) => {
                if (patch.mode !== undefined) onChangeCreateMode(patch.mode);
                if (patch.timePerQuestionSec !== undefined) {
                  onChangeTimePerQuestionSec(patch.timePerQuestionSec);
                }
                if (patch.raceMinutes !== undefined) onChangeRaceMinutes(patch.raceMinutes);
                if (patch.questionLimit !== undefined) onChangeMaxQuestions(patch.questionLimit);
                if (patch.guestAllowed !== undefined) onChangeGuestAllowed(patch.guestAllowed);
                if (patch.allowLateJoin !== undefined) onChangeAllowLateJoin(patch.allowLateJoin);
                if (patch.enablePowerUps !== undefined) {
                  onChangeEnablePowerUps(patch.enablePowerUps);
                }
              }}
            />

            {createError && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {createError}
              </p>
            )}

            <button
              type="button"
              disabled={creatingRoom || !selectedQuizId}
              onClick={onCreateRoom}
              className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
            >
              {creatingRoom ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tạo phòng Đấu Trường...
                </>
              ) : (
                <>
                  <Swords className="h-4 w-4" /> Mở phòng Đấu Trường Live{' '}
                  {selectedQuizObj ? `(${selectedQuizObj.question_count ?? 0} câu)` : ''}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Public Active Live Rooms Directory */}
      <section className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/90 p-5 sm:p-6 dark:border-white/10 dark:bg-slate-900/85">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Globe className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Phòng Đấu Trường đang Live ({publicRooms.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tự động làm mới mỗi 15 giây — bấm Tham gia để vào đấu ngay cùng cộng đồng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshPublicRooms}
            disabled={loadingPublicRooms}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingPublicRooms ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        {loadingPublicRooms && publicRooms.length === 0 ? (
          <div className="flex items-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải các phòng Đấu Trường công khai...
          </div>
        ) : publicRooms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
            Hiện chưa có phòng công khai nào đang mở. Hãy mở một phòng <strong>Công khai</strong>{' '}
            ở trên để mời mọi người cùng thi đấu!
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {publicRooms.map((room, idx) => {
              const isLobby = room.status === 'lobby';
              const blockedLate = !isLobby && !room.allowLateJoin;
              const liveNow = hubNowTick + serverOffsetMs;
              const raceRemLabel =
                room.mode === 'race' && !isLobby && room.raceEndsAtMs > 0
                  ? formatMmSs(Math.max(0, room.raceEndsAtMs - liveNow))
                  : null;
              return (
                <div
                  key={room.roomCode}
                  style={{ '--stagger-i': idx } as React.CSSProperties}
                  className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 max-w-full flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-950/75"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-lg bg-indigo-600 px-2 py-0.5 font-mono text-[11px] font-black text-white">
                          #{room.roomCode}
                        </span>
                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {room.mode === 'race' ? '🏃 Đua cả đề' : '⚡ Kahoot'}
                        </span>
                        {room.courseCode && (
                          <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                            {room.courseCode}
                          </span>
                        )}
                        {room.enablePowerUps !== false && (
                          <span className="rounded-lg bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                            🃏 Kỹ năng
                          </span>
                        )}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          isLobby
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isLobby ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        {isLobby
                          ? 'Đang chờ ở sảnh'
                          : room.mode === 'kahoot'
                            ? `Đang đấu câu ${room.currentIndex + 1}/${room.questionCount}`
                            : raceRemLabel
                              ? `Đang đua • còn ${raceRemLabel}`
                              : 'Đang đua'}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <h3 className="line-clamp-2 break-words text-sm font-extrabold text-slate-900 dark:text-white">
                        {room.quizTitle}
                      </h3>
                      <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        Chủ phòng:{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {room.hostName}
                        </strong>{' '}
                        • {room.questionCount} câu
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                      <Users className="h-3.5 w-3.5 text-indigo-500" />
                      {room.playerCount} người
                    </span>

                    {blockedLate ? (
                      <span className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        Không nhận vào muộn
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isLobby && room.allowLateJoin) {
                            onChangePendingPublicLateRoom(room);
                          } else {
                            navigate(`/arena/${room.roomCode}`);
                          }
                        }}
                        className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700"
                      >
                        Tham gia <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirm Late-Join Modal when clicking an active public room in Hub */}
      {pendingPublicLateRoom && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => onChangePendingPublicLateRoom(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6"
          >
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Xác nhận vào phòng đang đấu?
                </h3>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  #{pendingPublicLateRoom.roomCode} • {pendingPublicLateRoom.quizTitle}
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {pendingPublicLateRoom.mode === 'kahoot' ? (
                <>
                  Trận đấu đã bắt đầu (hiện đang ở câu{' '}
                  <strong>
                    {pendingPublicLateRoom.currentIndex + 1}/
                    {pendingPublicLateRoom.questionCount}
                  </strong>
                  ). Bạn sẽ bỏ lỡ các câu trước đó và không thể gỡ điểm những câu đã qua.
                </>
              ) : (
                <>
                  Trận Đua cả đề đã bắt đầu! Bạn vẫn làm đủ{' '}
                  <strong>{pendingPublicLateRoom.questionCount} câu</strong> nhưng chỉ còn{' '}
                  <strong>
                    {formatMmSs(
                      Math.max(
                        0,
                        pendingPublicLateRoom.raceEndsAtMs - (hubNowTick + serverOffsetMs),
                      ),
                    )}
                  </strong>{' '}
                  (giới hạn thời gian hơn các bạn vào từ đầu). Bạn có chắc chắn muốn vào đua?
                </>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onChangePendingPublicLateRoom(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingPublicLateRoom.roomCode;
                  onChangePendingPublicLateRoom(null);
                  navigate(`/arena/${target}?lateOk=1`);
                }}
                className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
              >
                Vẫn tham gia ngay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
