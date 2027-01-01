import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import {
  cfArena,
  cfFollows,
  isCfPrimaryActive,
  type ArenaAttackEffect,
  type ArenaLobbyChatMessage,
  type ArenaMode,
  type ArenaPlayer,
  type ArenaPowerUpCard,
  type ArenaPowerUpEvent,
  type ArenaPrivatePowerUpState,
  type ArenaPublicRoomItem,
  type ArenaRoomState,
  type ArenaVisibility,
  type CfFollowMember,
} from '../lib/cfDataApi';
import { normalizeVietnamese } from '../lib/vietnamese';
import { usePageMeta } from '../lib/pageMeta';
import { sendFriendPing } from '../lib/presetMessages';
import { playCelebration, playPop, playTap, playWrong } from '../lib/sfx';
import {
  isCourseBridgedToEnglish,
  isCourseEnglish,
  isCourseThpt,
  matchesStudyTrackCourse,
  useStudyTrack,
} from '../lib/studyTrack';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { fetchFromR2Cdn, queryPublicWithFallback, supabase } from '../lib/supabase';
import type { Quiz } from '../types/database';
import {
  GUEST_NICKNAME_KEY,
  formatPowerUpFeedText,
  getOrCreateArenaGuestId,
  shuffleRaceQuestionsDeterministic,
  type ArenaQuestionInputState,
} from '../components/arena/arenaHelpers';
import { ArenaHubView } from '../components/arena/ArenaHubView';
import {
  ArenaGuestDisallowedView,
  ArenaGuestNicknameGate,
  ArenaLateJoinBlockView,
  ArenaLateJoinConfirmModal,
  ArenaRoomLoadingView,
  ArenaRoomNotFoundView,
} from '../components/arena/ArenaJoinGates';
import { ArenaConfirmEndModal, ArenaRoomHeader } from '../components/arena/ArenaRoomHeader';
import { ArenaInviteFriendsModal, ArenaLobbyView } from '../components/arena/ArenaLobbyView';
import {
  ArenaMysteryBoxModal,
  ArenaPowerupBar,
  ArenaTargetPickerModal,
} from '../components/arena/ArenaPowerupBar';
import { ArenaKahootView } from '../components/arena/ArenaKahootView';
import { ArenaRaceView } from '../components/arena/ArenaRaceView';
import { ArenaResultView } from '../components/arena/ArenaResultView';
import { ListeningPlaybackProvider } from '../components/quiz/ListeningAudioPlayer';

export const ArenaPage: React.FC = () => {
  const { code } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack(profile?.school);

  const roomCodeParam = code ? code.trim().toUpperCase() : '';
  usePageMeta(
    roomCodeParam ? `Đấu Trường #${roomCodeParam} — ${brand.name}` : `Đấu Trường Live — ${brand.name}`,
    `Phòng thi đấu trắc nghiệm trực tiếp kiểu Kahoot & Đua tốc độ trên ${brand.name}.`,
  );

  // Hub state (when /arena without :code)
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinError, setJoinError] = useState('');
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [quizSearch, setQuizSearch] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState<string>(() => searchParams.get('createQuizId') || '');
  const [createMode, setCreateMode] = useState<ArenaMode>('kahoot');
  const [createVisibility, setCreateVisibility] = useState<ArenaVisibility>('public');
  const [timePerQuestionSec, setTimePerQuestionSec] = useState<number>(20);
  const [raceMinutes, setRaceMinutes] = useState<number>(15);
  const [maxQuestions, setMaxQuestions] = useState<number>(0);
  const [guestAllowed, setGuestAllowed] = useState<boolean>(true);
  const [allowLateJoin, setAllowLateJoin] = useState<boolean>(true);
  const [enablePowerUps, setEnablePowerUps] = useState<boolean>(true);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [createError, setCreateError] = useState('');
  const [publicRooms, setPublicRooms] = useState<ArenaPublicRoomItem[]>([]);
  const [loadingPublicRooms, setLoadingPublicRooms] = useState(false);
  const [hubNowTick, setHubNowTick] = useState(() => Date.now());
  const [pendingPublicLateRoom, setPendingPublicLateRoom] = useState<ArenaPublicRoomItem | null>(null);

  // Active Room state (when /arena/:code)
  const [roomLoading, setRoomLoading] = useState<boolean>(() => Boolean(roomCodeParam));
  const [roomNotFound, setRoomNotFound] = useState(false);
  const [activeRoomReferenceNote, setActiveRoomReferenceNote] = useState('');
  const [arenaRefNoteExpanded, setArenaRefNoteExpanded] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsError, setWsError] = useState('');
  const [roomState, setRoomState] = useState<ArenaRoomState | null>(null);
  const [myPid, setMyPid] = useState<string>('');
  const [isHost, setIsHost] = useState<boolean>(false);
  const [lateJoinConfirmed, setLateJoinConfirmed] = useState<boolean>(() =>
    searchParams.get('lateOk') === '1',
  );
  const [guestNameInput, setGuestNameInput] = useState<string>(() => {
    try {
      return sessionStorage.getItem(GUEST_NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinedNickname, setJoinedNickname] = useState<string>(() => {
    try {
      return sessionStorage.getItem(GUEST_NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });

  // Gameplay local state
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [answersByIdx, setAnswersByIdx] = useState<Record<number, ArenaQuestionInputState>>({});
  const [raceCursor, setRaceCursor] = useState(0);
  const [showReviewInFinished, setShowReviewInFinished] = useState(false);
  const [lobbySettingsOpen, setLobbySettingsOpen] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  // Power-Ups & Mystery Boxes local state
  const [myPowerUps, setMyPowerUps] = useState<ArenaPrivatePowerUpState>({
    mysteryBoxes: 0,
    powerUps: [],
    doubleNextActive: false,
    streakSaverActive: false,
    shieldUntilMs: 0,
    bonusScore: 0,
  });
  const [mysteryModalOpen, setMysteryModalOpen] = useState(false);
  const [mysteryPickedBox, setMysteryPickedBox] = useState<number | null>(null);
  const [mysteryRevealedCard, setMysteryRevealedCard] = useState<ArenaPowerUpCard | null>(null);
  const [targetPickerCard, setTargetPickerCard] = useState<ArenaPowerUpCard | null>(null);
  const [eliminatedByQIdx, setEliminatedByQIdx] = useState<Record<number, number[]>>({});
  const [freezeEffect, setFreezeEffect] = useState<ArenaAttackEffect | null>(null);
  const [freezeTapCount, setFreezeTapCount] = useState(0);
  const [inkEffect, setInkEffect] = useState<ArenaAttackEffect | null>(null);
  const [inkTapCount, setInkTapCount] = useState(0);
  const [battleFeed, setBattleFeed] = useState<Array<{ id: string; text: string; reflected?: boolean }>>([]);
  const [powerNotice, setPowerNotice] = useState<string>('');
  const powerNoticeTimerRef = useRef<number | null>(null);

  // Invite friends via Chat modal inside Lobby
  const [inviteOpen, setInviteOpen] = useState(false);
  const [friendsList, setFriendsList] = useState<CfFollowMember[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [invitedUserIds, setInvitedUserIds] = useState<Set<string>>(() => new Set());
  const [invitingUid, setInvitingUid] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const loadPublicRooms = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingPublicRooms(true);
    try {
      const res = await cfArena.listPublicRooms(studyTrack);
      const rawRooms = Array.isArray(res.rooms) ? res.rooms : [];
      const filteredRooms = rawRooms.filter((room) => {
        if (
          room.studyTrack === 'thpt' ||
          room.studyTrack === 'university' ||
          room.studyTrack === 'english'
        ) {
          return room.studyTrack === studyTrack;
        }
        const roomIsThpt = isCourseThpt({ code: room.courseCode });
        const roomIsEng = isCourseEnglish({ code: room.courseCode });
        if (studyTrack === 'thpt') return roomIsThpt;
        if (studyTrack === 'english') {
          return roomIsEng || isCourseBridgedToEnglish({ code: room.courseCode });
        }
        return !roomIsThpt && !roomIsEng;
      });
      setPublicRooms(filteredRooms);
      if (res.serverNowMs) {
        setServerOffsetMs(res.serverNowMs - Date.now());
      }
      setHubNowTick(Date.now());
    } finally {
      if (showSpinner) setLoadingPublicRooms(false);
    }
  }, [studyTrack]);

  // Load quizzes & public Live rooms when on Arena Hub
  useEffect(() => {
    if (roomCodeParam) return;
    let active = true;
    setLoadingQuizzes(true);
    void fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json')
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        const valid = rows
          .filter(
            (q) => q.visibility === 'public' && !q.is_archived && Number(q.question_count ?? 0) >= 3,
          )
          .sort((a, b) => (b.attempt_count ?? 0) - (a.attempt_count ?? 0));
        setQuizzes(valid);
      })
      .finally(() => {
        if (active) setLoadingQuizzes(false);
      });

    void loadPublicRooms(true);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPublicRooms(false);
      }
    }, 15_000);
    const tick = window.setInterval(() => setHubNowTick(Date.now()), 1000);

    return () => {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [roomCodeParam, loadPublicRooms]);

  // Load exam-wide reference note for active Arena room
  const activeArenaQuizId = roomState?.quizId || '';
  useEffect(() => {
    if (!activeArenaQuizId) {
      setActiveRoomReferenceNote('');
      return;
    }
    const localQuiz = quizzes.find((q) => q.id === activeArenaQuizId);
    if (localQuiz) {
      setActiveRoomReferenceNote(parseQuizDescription(localQuiz.description).referenceNote);
      return;
    }

    let active = true;
    void (async () => {
      const cdnQuizzes = await fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json').catch(() => null);
      const fromCdn = Array.isArray(cdnQuizzes)
        ? cdnQuizzes.find((q) => q.id === activeArenaQuizId)
        : undefined;
      if (fromCdn) {
        if (active) {
          setActiveRoomReferenceNote(parseQuizDescription(fromCdn.description).referenceNote);
        }
        return;
      }
      const { data } = await queryPublicWithFallback((client) =>
        client.from('quizzes').select('id, description').eq('id', activeArenaQuizId).maybeSingle(),
      );
      if (active) {
        const desc = (data as { description?: string | null } | null)?.description;
        setActiveRoomReferenceNote(parseQuizDescription(desc).referenceNote);
      }
    })();

    return () => {
      active = false;
    };
  }, [activeArenaQuizId, quizzes]);

  const trackQuizzes = useMemo(
    () => quizzes.filter((q) => matchesStudyTrackCourse(q.course, studyTrack)),
    [quizzes, studyTrack],
  );

  useEffect(() => {
    if (loadingQuizzes && quizzes.length === 0) return;
    setSelectedQuizId((prev) => {
      if (prev && trackQuizzes.some((q) => q.id === prev)) return prev;
      return trackQuizzes[0]?.id || '';
    });
  }, [trackQuizzes, loadingQuizzes, quizzes.length]);

  const filteredHubQuizzes = useMemo(() => {
    const norm = normalizeVietnamese(quizSearch);
    if (!norm) return trackQuizzes.slice(0, 24);
    return trackQuizzes
      .filter((q) =>
        normalizeVietnamese(
          `${q.title} ${q.share_code || ''} ${q.course?.name || ''} ${q.course?.code || ''}`,
        ).includes(norm),
      )
      .slice(0, 24);
  }, [quizSearch, trackQuizzes]);

  const selectedQuizObj = useMemo(
    () => trackQuizzes.find((q) => q.id === selectedQuizId) ?? null,
    [trackQuizzes, selectedQuizId],
  );

  const myCandidatePid = useMemo(
    () => (user?.id ? user.id : `guest:${getOrCreateArenaGuestId()}`),
    [user?.id],
  );

  useEffect(() => {
    setLateJoinConfirmed(searchParams.get('lateOk') === '1');
  }, [roomCodeParam, searchParams]);

  const amIAlreadyInRoom = useMemo(
    () => Boolean(roomState && myCandidatePid && roomState.players.some((p) => p.id === myCandidatePid)),
    [roomState, myCandidatePid],
  );

  const needsLateJoinBlock = Boolean(
    roomCodeParam &&
      !roomLoading &&
      roomState &&
      !wsConnected &&
      !myPid &&
      roomState.status !== 'lobby' &&
      roomState.status !== 'finished' &&
      !amIAlreadyInRoom &&
      roomState.allowLateJoin === false,
  );

  const needsLateJoinConfirm = Boolean(
    roomCodeParam &&
      !roomLoading &&
      roomState &&
      !wsConnected &&
      !myPid &&
      roomState.status !== 'lobby' &&
      roomState.status !== 'finished' &&
      !amIAlreadyInRoom &&
      roomState.allowLateJoin !== false &&
      !lateJoinConfirmed,
  );

  // Pre-fetch room HTTP state when entering /arena/:code
  useEffect(() => {
    if (!roomCodeParam) {
      setRoomState(null);
      setRoomNotFound(false);
      setRoomLoading(false);
      return;
    }
    let active = true;
    setRoomLoading(true);
    setRoomNotFound(false);
    setWsError('');
    void cfArena
      .getRoomState(roomCodeParam)
      .then((state) => {
        if (!active) return;
        if (!state) {
          setRoomNotFound(true);
          return;
        }
        setRoomState(state);
        if (state.serverNowMs) {
          setServerOffsetMs(state.serverNowMs - Date.now());
        }
      })
      .finally(() => {
        if (active) setRoomLoading(false);
      });
    return () => {
      active = false;
    };
  }, [roomCodeParam]);

  // WebSocket connection for active room
  useEffect(() => {
    if (!roomCodeParam || roomNotFound || roomLoading || !roomState) return;
    if (roomState.status === 'finished' && !amIAlreadyInRoom) return;
    if (needsLateJoinBlock || needsLateJoinConfirm) return;
    const effectiveGuestName = !user?.id ? joinedNickname.trim() : '';
    if (!user?.id && effectiveGuestName.length < 2) return;

    let active = true;
    let attempts = 0;

    const cleanupTimers = () => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connect = async () => {
      if (!active) return;
      cleanupTimers();

      let token: string | null = null;
      if (user?.id) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          token = session?.access_token ?? null;
        } catch {
          token = null;
        }
      }

      const wsUrl = cfArena.buildWsUrl(roomCodeParam, {
        token,
        name: user?.id ? profile?.full_name || undefined : effectiveGuestName,
        guestId: user?.id ? undefined : getOrCreateArenaGuestId(),
      });

      const sock = new WebSocket(wsUrl);
      wsRef.current = sock;

      sock.onopen = () => {
        if (!active || wsRef.current !== sock) return;
        attempts = 0;
        setWsConnected(true);
        setWsError('');
        heartbeatRef.current = window.setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) {
            try {
              sock.send('ping');
            } catch {
              // ignore
            }
          }
        }, 28_000);
      };

      sock.onmessage = (ev) => {
        if (!active || typeof ev.data !== 'string' || ev.data === 'pong') return;
        let msg: Record<string, unknown> | null = null;
        try {
          msg = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'arena_welcome') {
          const st = msg.state as ArenaRoomState;
          setMyPid(String(msg.pid || ''));
          setIsHost(Boolean(msg.isHost));
          setRoomState(st);
          if (st?.serverNowMs) {
            setServerOffsetMs(st.serverNowMs - Date.now());
          }
          if (msg.myPowerUps && typeof msg.myPowerUps === 'object') {
            const mp = msg.myPowerUps as ArenaPrivatePowerUpState;
            setMyPowerUps({
              mysteryBoxes: Number(mp.mysteryBoxes || 0),
              powerUps: Array.isArray(mp.powerUps) ? mp.powerUps : [],
              doubleNextActive: Boolean(mp.doubleNextActive),
              streakSaverActive: Boolean(mp.streakSaverActive),
              shieldUntilMs: Number(mp.shieldUntilMs || 0),
              bonusScore: Number(mp.bonusScore || 0),
            });
          }
          const myAns = msg.myAnswers as Record<string, { response?: ArenaQuestionInputState }> | undefined;
          if (myAns && typeof myAns === 'object') {
            const restored: Record<number, ArenaQuestionInputState> = {};
            for (const [k, v] of Object.entries(myAns)) {
              const qIdx = Number(k);
              if (Number.isInteger(qIdx) && v?.response) {
                restored[qIdx] = v.response;
              }
            }
            setAnswersByIdx(restored);
          }
          return;
        }

        if (msg.type === 'arena_state') {
          const st = msg.state as ArenaRoomState;
          setRoomState((prev) => ({
            ...st,
            raceQuestions: st.raceQuestions ?? prev?.raceQuestions ?? null,
            lobbyMessages: st.lobbyMessages ?? prev?.lobbyMessages ?? [],
          }));
          if (st?.serverNowMs) {
            setServerOffsetMs(st.serverNowMs - Date.now());
          }
          if (st?.status === 'lobby' || st?.status === 'finished') {
            setFreezeEffect(null);
            setInkEffect(null);
            setMysteryModalOpen(false);
            setTargetPickerCard(null);
          }
          return;
        }

        if (msg.type === 'arena_my_powerups') {
          setMyPowerUps({
            mysteryBoxes: Number(msg.mysteryBoxes || 0),
            powerUps: Array.isArray(msg.powerUps) ? (msg.powerUps as ArenaPowerUpCard[]) : [],
            doubleNextActive: Boolean(msg.doubleNextActive),
            streakSaverActive: Boolean(msg.streakSaverActive),
            shieldUntilMs: Number(msg.shieldUntilMs || 0),
            bonusScore: Number(msg.bonusScore || 0),
          });
          return;
        }

        if (msg.type === 'arena_box_earned') {
          playCelebration();
          if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
          setPowerNotice('🎁 Bạn vừa nhận được 1 Túi Bí Ẩn mới! Nhấn để mở thẻ kỹ năng!');
          powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3800);
          return;
        }

        if (msg.type === 'arena_mystery_result') {
          playPop();
          setMysteryRevealedCard((msg.card as ArenaPowerUpCard) || null);
          return;
        }

        if (msg.type === 'arena_powerup_hint') {
          if (Array.isArray(msg.eliminateIndices) && Number.isInteger(Number(msg.qIdx))) {
            playPop();
            const qIdxHint = Number(msg.qIdx);
            const indices = (msg.eliminateIndices as unknown[]).map((x) => Number(x));
            setEliminatedByQIdx((prev) => ({ ...prev, [qIdxHint]: indices }));
          } else if (msg.shieldActivated) {
            playCelebration();
            if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
            setPowerNotice('🛡️ Khiên Phản Đòn đã bật bí mật 25s — chờ địch tự sập bẫy!');
            powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3800);
          }
          return;
        }

        if (msg.type === 'arena_attack_effect') {
          playWrong();
          const eff = msg as unknown as ArenaAttackEffect;
          if (eff.skillType === 'freeze') {
            setFreezeEffect(eff);
            setFreezeTapCount(0);
          } else if (eff.skillType === 'ink_blur') {
            setInkEffect(eff);
            setInkTapCount(0);
          }
          return;
        }

        if (msg.type === 'arena_powerup_event') {
          const ev = msg as unknown as ArenaPowerUpEvent;
          if (ev.reflected && ev.targetId === myPid) {
            playCelebration();
          }
          const fid = ev.id || `${Date.now()}-${Math.random()}`;
          const text = formatPowerUpFeedText(ev);
          setBattleFeed((prev) => [...prev.slice(-1), { id: fid, text, reflected: ev.reflected }]);
          window.setTimeout(() => {
            setBattleFeed((prev) => prev.filter((item) => item.id !== fid));
          }, 4500);
          return;
        }

        if (msg.type === 'arena_error') {
          const message = String(msg.message || '');
          if (message) {
            if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
            setPowerNotice(`⚠️ ${message}`);
            powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3600);
          }
          return;
        }

        if (msg.type === 'arena_players') {
          const nextPlayers = msg.players as ArenaPlayer[];
          const nextStatus = msg.status as ArenaRoomState['status'];
          const srvNow = Number(msg.serverNowMs || 0);
          if (srvNow) setServerOffsetMs(srvNow - Date.now());
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  status: nextStatus || prev.status,
                  players: Array.isArray(nextPlayers) ? nextPlayers : prev.players,
                }
              : prev,
          );
          return;
        }

        if (msg.type === 'arena_round_ack') {
          const locked = Array.isArray(msg.lockedPlayerIds)
            ? (msg.lockedPlayerIds as string[])
            : [];
          setRoomState((prev) => (prev ? { ...prev, lockedPlayerIds: locked } : prev));
          return;
        }

        if (msg.type === 'arena_ready_ack') {
          const readyIds = Array.isArray(msg.readyPlayerIds)
            ? (msg.readyPlayerIds as string[])
            : [];
          setRoomState((prev) => (prev ? { ...prev, readyPlayerIds: readyIds } : prev));
          return;
        }

        if (msg.type === 'arena_lobby_chat_msg' && msg.message && typeof msg.message === 'object') {
          const chatMsg = msg.message as ArenaLobbyChatMessage;
          setRoomState((prev) => {
            if (!prev) return prev;
            const existing = Array.isArray(prev.lobbyMessages) ? prev.lobbyMessages : [];
            if (existing.some((m) => m.id === chatMsg.id)) return prev;
            return {
              ...prev,
              lobbyMessages: [...existing, chatMsg].slice(-30),
            };
          });
          return;
        }

        if (msg.type === 'arena_personal_submitted') {
          const finAt = Number(msg.finishedAtMs || Date.now());
          const scoreHidden = Boolean(msg.scoreHidden);
          const sc = scoreHidden ? 0 : Number(msg.score || 0);
          const cc = scoreHidden ? 0 : Number(msg.correctCount || 0);
          setRoomState((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              players: prev.players.map((p) =>
                p.id === myPid
                  ? { ...p, finishedAtMs: finAt, scoreHidden, score: sc, correctCount: cc }
                  : p,
              ),
            };
          });
        }
      };

      sock.onerror = () => {
        if (!active || wsRef.current !== sock) return;
        setWsConnected(false);
      };

      sock.onclose = (ev) => {
        if (!active || wsRef.current !== sock) return;
        cleanupTimers();
        setWsConnected(false);
        if (ev.code === 1000 && ev.reason === 'Arena room expired') {
          setRoomNotFound(true);
          return;
        }
        if (roomState?.status !== 'lobby' && !roomState?.allowLateJoin && !amIAlreadyInRoom) {
          setWsError('Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.');
          return;
        }
        const delay = Math.min(12_000, 1000 * Math.pow(2, attempts));
        attempts = Math.min(attempts + 1, 4);
        reconnectTimerRef.current = window.setTimeout(() => {
          void connect();
        }, delay);
      };
    };

    void connect();

    return () => {
      active = false;
      cleanupTimers();
      const sock = wsRef.current;
      wsRef.current = null;
      if (sock) {
        try {
          sock.close(1000, 'Left arena');
        } catch {
          // ignore
        }
      }
    };
  }, [
    roomCodeParam,
    roomNotFound,
    roomLoading,
    Boolean(roomState),
    roomState?.status,
    needsLateJoinBlock,
    needsLateJoinConfirm,
    amIAlreadyInRoom,
    user?.id,
    profile?.full_name,
    joinedNickname,
    myPid,
  ]);

  // Smooth countdown ticker during active question / reveal / racing
  useEffect(() => {
    if (!roomState) return;
    if (
      roomState.status !== 'question' &&
      roomState.status !== 'reveal' &&
      roomState.status !== 'racing'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 150);
    return () => window.clearInterval(timer);
  }, [roomState?.status]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const sock = wsRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    try {
      sock.send(JSON.stringify(payload));
    } catch {
      // ignore send errors
    }
  }, []);

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCodeInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (clean.length !== 6) {
      setJoinError('Mã phòng Đấu Trường gồm đúng 6 ký tự.');
      return;
    }
    setJoinError('');
    navigate(`/arena/${clean}`);
  };

  const handleCreateRoom = async () => {
    if (!user?.id) {
      navigate(`/login?redirect=${encodeURIComponent('/arena')}`);
      return;
    }
    if (!selectedQuizId || creatingRoom) return;
    setCreatingRoom(true);
    setCreateError('');
    try {
      const res = await cfArena.createRoom({
        quizId: selectedQuizId,
        mode: createMode,
        visibility: createVisibility,
        timePerQuestionSec,
        raceMinutes,
        guestAllowed,
        allowLateJoin,
        enablePowerUps,
        questionLimit: maxQuestions,
      });
      navigate(`/arena/${res.roomCode}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Không thể tạo phòng lúc này.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSaveGuestName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = guestNameInput.replace(/\s+/g, ' ').trim().slice(0, 32);
    if (clean.length < 2) return;
    try {
      sessionStorage.setItem(GUEST_NICKNAME_KEY, clean);
    } catch {
      // ignore
    }
    setJoinedNickname(clean);
  };

  const handleCopy = (kind: 'code' | 'link', text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1600);
    });
  };

  const handleOpenInviteFriends = async () => {
    setInviteOpen(true);
    if (!user?.id || friendsList.length > 0 || loadingFriends) return;
    setLoadingFriends(true);
    try {
      if (isCfPrimaryActive()) {
        const res = await cfFollows.getFull(user.id);
        const map = new Map<string, CfFollowMember>();
        for (const f of [...(res.following ?? []), ...(res.followers ?? [])]) {
          if (f.id !== user.id && !map.has(f.id)) map.set(f.id, f);
        }
        setFriendsList(Array.from(map.values()));
      }
    } catch {
      setFriendsList([]);
    } finally {
      setLoadingFriends(false);
    }
  };

  const handleSendArenaInvite = async (friendId: string) => {
    if (!roomState || invitingUid) return;
    setInvitingUid(friendId);
    try {
      await sendFriendPing({
        targetUserId: friendId,
        quizId: roomState.quizId,
        customText: `⚔️ Mời bạn vào Đấu Trường Live (${roomState.quizTitle})! Tham gia ngay: /arena/${roomState.roomCode}`,
      });
      setInvitedUserIds((prev) => new Set(prev).add(friendId));
    } finally {
      setInvitingUid(null);
    }
  };

  const mePlayer = useMemo(
    () => roomState?.players.find((p) => p.id === myPid) ?? null,
    [roomState?.players, myPid],
  );
  const myRank = useMemo(() => {
    if (!roomState || !myPid) return 0;
    const idx = roomState.players.findIndex((p) => p.id === myPid);
    return idx >= 0 ? idx + 1 : 0;
  }, [roomState, myPid]);

  const orderedRaceQuestions = useMemo(() => {
    if (!roomState || roomState.mode !== 'race' || !Array.isArray(roomState.raceQuestions)) {
      return [];
    }
    const seed = `${roomState.roomCode}:${myPid || myCandidatePid}`;
    return shuffleRaceQuestionsDeterministic(roomState.raceQuestions, seed);
  }, [roomState?.raceQuestions, roomState?.mode, roomState?.roomCode, myPid, myCandidatePid]);

  useEffect(() => {
    if (orderedRaceQuestions.length > 0 && raceCursor >= orderedRaceQuestions.length) {
      setRaceCursor(0);
    }
  }, [orderedRaceQuestions.length, raceCursor]);

  // ---------------------------------------------------------------------------
  // VIEW 1: ARENA HUB (/arena)
  // ---------------------------------------------------------------------------
  if (!roomCodeParam) {
    return (
      <ArenaHubView
        userId={user?.id}
        isThpt={isThpt}
        isEnglish={isEnglish}
        joinCodeInput={joinCodeInput}
        joinError={joinError}
        onJoinCodeChange={(value) => {
          setJoinError('');
          setJoinCodeInput(value);
        }}
        onJoinByCode={handleJoinByCode}
        quizSearch={quizSearch}
        onQuizSearchChange={setQuizSearch}
        loadingQuizzes={loadingQuizzes}
        filteredHubQuizzes={filteredHubQuizzes}
        selectedQuizId={selectedQuizId}
        onSelectQuizId={setSelectedQuizId}
        selectedQuizObj={selectedQuizObj}
        createMode={createMode}
        onChangeCreateMode={setCreateMode}
        createVisibility={createVisibility}
        onChangeCreateVisibility={setCreateVisibility}
        timePerQuestionSec={timePerQuestionSec}
        onChangeTimePerQuestionSec={setTimePerQuestionSec}
        raceMinutes={raceMinutes}
        onChangeRaceMinutes={setRaceMinutes}
        maxQuestions={maxQuestions}
        onChangeMaxQuestions={setMaxQuestions}
        guestAllowed={guestAllowed}
        onChangeGuestAllowed={setGuestAllowed}
        allowLateJoin={allowLateJoin}
        onChangeAllowLateJoin={setAllowLateJoin}
        enablePowerUps={enablePowerUps}
        onChangeEnablePowerUps={setEnablePowerUps}
        creatingRoom={creatingRoom}
        createError={createError}
        onCreateRoom={() => void handleCreateRoom()}
        publicRooms={publicRooms}
        loadingPublicRooms={loadingPublicRooms}
        onRefreshPublicRooms={() => void loadPublicRooms(true)}
        hubNowTick={hubNowTick}
        serverOffsetMs={serverOffsetMs}
        pendingPublicLateRoom={pendingPublicLateRoom}
        onChangePendingPublicLateRoom={setPendingPublicLateRoom}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // LOADING / 404 / GUEST GATE STATES FOR /arena/:code
  // ---------------------------------------------------------------------------
  if (roomLoading && !roomState) {
    return <ArenaRoomLoadingView roomCodeParam={roomCodeParam} />;
  }

  if (roomNotFound || !roomState) {
    return <ArenaRoomNotFoundView roomCodeParam={roomCodeParam} />;
  }

  if (!user?.id && !roomState.guestAllowed) {
    return <ArenaGuestDisallowedView roomCodeParam={roomCodeParam} />;
  }

  if (needsLateJoinBlock) {
    return <ArenaLateJoinBlockView roomCodeParam={roomCodeParam} />;
  }

  if (needsLateJoinConfirm) {
    return (
      <ArenaLateJoinConfirmModal
        roomState={roomState}
        serverOffsetMs={serverOffsetMs}
        onCancel={() => navigate('/arena')}
        onConfirm={() => setLateJoinConfirmed(true)}
      />
    );
  }

  if (!user?.id && joinedNickname.trim().length < 2) {
    return (
      <ArenaGuestNicknameGate
        roomState={roomState}
        guestNameInput={guestNameInput}
        onChangeGuestName={setGuestNameInput}
        onSubmit={handleSaveGuestName}
      />
    );
  }

  const syncedNow = nowTick + serverOffsetMs;
  const powerUpsEnabled = roomState.enablePowerUps !== false;
  const shieldRemMs = Math.max(0, (myPowerUps.shieldUntilMs || 0) - syncedNow);
  const freezeRemMs = freezeEffect ? Math.max(0, freezeEffect.expiresAtMs - syncedNow) : 0;
  const inkRemMs = inkEffect ? Math.max(0, inkEffect.expiresAtMs - syncedNow) : 0;
  const canUsePowerHud =
    powerUpsEnabled &&
    Boolean(mePlayer) &&
    !mePlayer?.finishedAtMs &&
    (roomState.status === 'question' || roomState.status === 'reveal' || roomState.status === 'racing');

  const handleActivateCard = (card: ArenaPowerUpCard) => {
    if (card.kind === 'attack') {
      playTap();
      setTargetPickerCard(card);
      return;
    }
    playTap();
    const targetQIdx =
      roomState.mode === 'race'
        ? (orderedRaceQuestions[raceCursor]?.index ?? raceCursor)
        : roomState.currentIndex;
    sendWs({
      type: 'use_power_up',
      powerUpId: card.id,
      qIdx: targetQIdx,
    });
  };

  const handleTapInk = () => {
    playTap();
    const next = inkTapCount + 1;
    if (next >= 3) {
      setInkEffect(null);
      setInkTapCount(0);
    } else {
      setInkTapCount(next);
    }
  };

  const handleTapFreeze = () => {
    playTap();
    const next = freezeTapCount + 1;
    if (next >= 4) {
      setFreezeEffect(null);
      setFreezeTapCount(0);
    } else {
      setFreezeTapCount(next);
    }
  };

  const isEnglishArenaRoom = Boolean(
    studyTrack === 'english' ||
      isCourseEnglish({ code: roomState?.courseCode }) ||
      isCourseBridgedToEnglish({ code: roomState?.courseCode }),
  );

  // ---------------------------------------------------------------------------
  // RENDER ACTIVE ROOM PHASES
  // ---------------------------------------------------------------------------
  return (
    <ListeningPlaybackProvider mode="study" isSubmitted={false} quizId={roomState.quizId}>
    <div className="mx-auto max-w-6xl space-y-5 overflow-x-hidden px-4 py-5 sm:px-6">
      <ArenaRoomHeader
        roomState={roomState}
        mePlayer={mePlayer}
        myRank={myRank}
        wsConnected={wsConnected}
        wsError={wsError}
        isHost={isHost}
        userId={user?.id}
        copiedType={copiedType}
        battleFeed={battleFeed}
        powerNotice={powerNotice}
        onCopyLink={() =>
          handleCopy('link', `${window.location.origin}/arena/${roomState.roomCode}`)
        }
        onOpenInviteFriends={() => void handleOpenInviteFriends()}
        onOpenConfirmEnd={() => setConfirmEndOpen(true)}
      />

      {/* PHASE A: LOBBY */}
      {roomState.status === 'lobby' && (
        <ArenaLobbyView
          roomState={roomState}
          myPid={myPid}
          isHost={isHost}
          wsConnected={wsConnected}
          copiedType={copiedType}
          lobbySettingsOpen={lobbySettingsOpen}
          lobbyMessages={roomState.lobbyMessages ?? []}
          onToggleLobbySettings={() => setLobbySettingsOpen((v) => !v)}
          onCopyCode={() => handleCopy('code', roomState.roomCode)}
          onUpdateSettings={(patch) => sendWs({ type: 'update_settings', ...patch })}
          onStartMatch={() => sendWs({ type: 'start' })}
          onSendLobbyChat={(text) => sendWs({ type: 'arena_lobby_chat', text })}
        />
      )}

      {/* PERSONAL POWER-UP HUD BAR (Kahoot & Race) */}
      {canUsePowerHud && (
        <ArenaPowerupBar
          mode={roomState.mode}
          status={roomState.status}
          myPowerUps={myPowerUps}
          shieldRemMs={shieldRemMs}
          onOpenMysteryBox={() => {
            playPop();
            setMysteryPickedBox(null);
            setMysteryRevealedCard(null);
            setMysteryModalOpen(true);
          }}
          onActivateCard={handleActivateCard}
        />
      )}

      {/* PHASE B: KAHOOT QUESTION / REVEAL */}
      {(roomState.status === 'question' || roomState.status === 'reveal') &&
        roomState.currentQuestion && (
          <ArenaKahootView
            roomState={roomState}
            myPid={myPid}
            mePlayer={mePlayer}
            syncedNow={syncedNow}
            answersByIdx={answersByIdx}
            eliminatedByQIdx={eliminatedByQIdx}
            inkRemMs={inkRemMs}
            inkEffect={inkEffect}
            inkTapCount={inkTapCount}
            freezeRemMs={freezeRemMs}
            freezeEffect={freezeEffect}
            freezeTapCount={freezeTapCount}
            onChangeAnswer={(qIdx, nextVal) =>
              setAnswersByIdx((prev) => ({ ...prev, [qIdx]: nextVal }))
            }
            onQuickSubmitMcq={(qIdx, selectedIndex) => {
              const resp = { selectedIndex };
              setAnswersByIdx((prev) => ({ ...prev, [qIdx]: resp }));
              sendWs({ type: 'answer', questionIndex: qIdx, response: resp });
            }}
            onSubmitComplex={(qIdx) => {
              sendWs({
                type: 'answer',
                questionIndex: qIdx,
                response: answersByIdx[qIdx] ?? {},
              });
            }}
            onTapInk={handleTapInk}
            onTapFreeze={handleTapFreeze}
            onReadyNext={() => sendWs({ type: 'ready_next' })}
            referenceNote={activeRoomReferenceNote}
            refNoteExpanded={arenaRefNoteExpanded}
            onToggleRefNote={() => setArenaRefNoteExpanded((v) => !v)}
            isEnglishQuiz={isEnglishArenaRoom}
          />
        )}

      {/* PHASE C: RACE MODE */}
      {roomState.status === 'racing' && (
        <ArenaRaceView
          roomState={roomState}
          orderedQuestions={orderedRaceQuestions}
          myPid={myPid}
          mePlayer={mePlayer}
          isHost={isHost}
          syncedNow={syncedNow}
          raceCursor={raceCursor}
          answersByIdx={answersByIdx}
          eliminatedByQIdx={eliminatedByQIdx}
          inkRemMs={inkRemMs}
          inkEffect={inkEffect}
          inkTapCount={inkTapCount}
          freezeRemMs={freezeRemMs}
          freezeEffect={freezeEffect}
          freezeTapCount={freezeTapCount}
          onChangeCursor={setRaceCursor}
          onChangeAnswer={(qIdx, nextVal) => {
            setAnswersByIdx((prev) => ({ ...prev, [qIdx]: nextVal }));
            sendWs({
              type: 'race_progress',
              questionIndex: qIdx,
              response: nextVal,
            });
          }}
          onSubmitRace={() => sendWs({ type: 'race_submit', answers: answersByIdx })}
          onOpenConfirmEnd={() => setConfirmEndOpen(true)}
          onTapInk={handleTapInk}
          onTapFreeze={handleTapFreeze}
          referenceNote={activeRoomReferenceNote}
          refNoteExpanded={arenaRefNoteExpanded}
          onToggleRefNote={() => setArenaRefNoteExpanded((v) => !v)}
          isEnglishQuiz={isEnglishArenaRoom}
        />
      )}

      {/* PHASE D: PODIUM FINISHED */}
      {roomState.status === 'finished' && (
        <ArenaResultView
          roomState={roomState}
          myPid={myPid}
          answersByIdx={answersByIdx}
          showReviewInFinished={showReviewInFinished}
          onToggleReview={() => setShowReviewInFinished((v) => !v)}
          isEnglishQuiz={isEnglishArenaRoom}
        />
      )}

      {/* Mystery Box 3-Box Picker Modal */}
      <ArenaMysteryBoxModal
        open={mysteryModalOpen}
        mysteryPickedBox={mysteryPickedBox}
        mysteryRevealedCard={mysteryRevealedCard}
        onClose={() => {
          setMysteryModalOpen(false);
          setMysteryPickedBox(null);
        }}
        onPickBox={(boxIdx) => {
          setMysteryPickedBox(boxIdx);
          sendWs({ type: 'open_mystery_box', choiceIndex: boxIdx });
        }}
        onConfirmRevealed={() => {
          setMysteryModalOpen(false);
          setMysteryRevealedCard(null);
          setMysteryPickedBox(null);
        }}
      />

      {/* Attack Target Picker Modal */}
      <ArenaTargetPickerModal
        targetPickerCard={targetPickerCard}
        roomState={roomState}
        myPid={myPid}
        myRank={myRank}
        onClose={() => setTargetPickerCard(null)}
        onAttackTarget={(cardId, targetPid) => {
          sendWs({
            type: 'use_power_up',
            powerUpId: cardId,
            targetPid,
          });
          setTargetPickerCard(null);
        }}
      />

      {/* Confirm End Match Modal (Host Only) */}
      <ArenaConfirmEndModal
        open={confirmEndOpen}
        roomCode={roomState.roomCode}
        onClose={() => setConfirmEndOpen(false)}
        onConfirmEnd={() => {
          setConfirmEndOpen(false);
          sendWs({ type: 'finish' });
        }}
      />

      {/* Invite Friends Modal */}
      <ArenaInviteFriendsModal
        open={inviteOpen}
        roomCode={roomState.roomCode}
        loadingFriends={loadingFriends}
        friendsList={friendsList}
        invitedUserIds={invitedUserIds}
        invitingUid={invitingUid}
        onClose={() => setInviteOpen(false)}
        onSendInvite={(friendId) => void handleSendArenaInvite(friendId)}
      />
    </div>
    </ListeningPlaybackProvider>
  );
};
