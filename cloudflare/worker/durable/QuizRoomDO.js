import { DurableObject } from 'cloudflare:workers';
import {
  computeArenaRaceScore,
  deletePublicArenaRoomFromD1,
  drawRandomArenaPowerUp,
  evaluateArenaQuestionResponse,
  shuffleArenaQuestionOptions,
  stripArenaQuestion,
  syncPublicArenaRoomToD1,
} from '../lib/arenaHelpers.js';
import { resolveWorkerCourseStudyTrack } from '../lib/d1Helpers.js';
import { randomHex32 } from '../lib/http.js';

export class QuizRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tablesReady = false;
    this.lastLobbyChatAt = new Map();
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  ensureTables() {
    if (this.tablesReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS arena_kv (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_questions (
        idx INTEGER PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_players (
        pid TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_answers (
        q_idx INTEGER NOT NULL,
        pid TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (q_idx, pid)
      );
    `);
    this.tablesReady = true;
  }

  getMeta() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec("SELECT v FROM arena_kv WHERE k = 'meta' LIMIT 1")
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      const meta = JSON.parse(String(rows[0].v));
      if (!meta || (meta.cleanupAtMs && Date.now() >= meta.cleanupAtMs)) {
        return null;
      }
      return meta;
    } catch {
      return null;
    }
  }

  saveMeta(meta) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO arena_kv (k, v) VALUES ('meta', ?)",
      JSON.stringify(meta),
    );
  }

  getLobbyMessages() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec("SELECT v FROM arena_kv WHERE k = 'lobby_chat' LIMIT 1")
      .toArray();
    if (!rows || rows.length === 0) return [];
    try {
      const parsed = JSON.parse(String(rows[0].v));
      return Array.isArray(parsed) ? parsed.slice(-30) : [];
    } catch {
      return [];
    }
  }

  saveLobbyMessages(messages) {
    this.ensureTables();
    const trimmed = Array.isArray(messages) ? messages.slice(-30) : [];
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO arena_kv (k, v) VALUES ('lobby_chat', ?)",
      JSON.stringify(trimmed),
    );
  }

  getQuestion(idx) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_questions WHERE idx = ? LIMIT 1', idx)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  getAllQuestions() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_questions ORDER BY idx ASC')
      .toArray();
    const list = [];
    for (const r of rows) {
      try {
        list.push(JSON.parse(String(r.payload)));
      } catch {
        // skip corrupted row
      }
    }
    return list;
  }

  getPlayer(pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_players WHERE pid = ? LIMIT 1', pid)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  savePlayer(player) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO arena_players (pid, payload) VALUES (?, ?)',
      player.id,
      JSON.stringify(player),
    );
  }

  getAllPlayers() {
    this.ensureTables();
    const rows = this.ctx.storage.sql.exec('SELECT payload FROM arena_players').toArray();
    const list = [];
    for (const r of rows) {
      try {
        list.push(JSON.parse(String(r.payload)));
      } catch {
        // ignore
      }
    }
    return list;
  }

  getConnectedPidSet(excludeWs = null) {
    const set = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (att?.pid) set.add(String(att.pid));
    }
    return set;
  }

  getAnswersForQuestion(qIdx) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT pid, payload FROM arena_answers WHERE q_idx = ?', qIdx)
      .toArray();
    const map = {};
    for (const r of rows) {
      try {
        map[String(r.pid)] = JSON.parse(String(r.payload));
      } catch {
        // ignore
      }
    }
    return map;
  }

  getAnswer(qIdx, pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_answers WHERE q_idx = ? AND pid = ? LIMIT 1', qIdx, pid)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  getPlayerAnswers(pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT q_idx, payload FROM arena_answers WHERE pid = ? ORDER BY q_idx ASC', pid)
      .toArray();
    const out = {};
    for (const r of rows) {
      try {
        out[Number(r.q_idx)] = JSON.parse(String(r.payload));
      } catch {
        // ignore
      }
    }
    return out;
  }

  saveAnswer(qIdx, pid, payload) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO arena_answers (q_idx, pid, payload) VALUES (?, ?, ?)',
      qIdx,
      pid,
      JSON.stringify(payload),
    );
  }

  async scheduleNextAlarm(meta) {
    if (!meta) return;
    const candidates = [];
    if (meta.cleanupAtMs > 0) candidates.push(meta.cleanupAtMs);
    if (meta.status === 'question' && meta.questionEndsAtMs > 0) {
      candidates.push(meta.questionEndsAtMs);
    }
    if (meta.status === 'reveal' && meta.revealEndsAtMs > 0) {
      candidates.push(meta.revealEndsAtMs);
    }
    if (meta.status === 'racing' && meta.raceEndsAtMs > 0) {
      candidates.push(meta.raceEndsAtMs);
    }
    const valid = candidates.filter((t) => Number.isFinite(t) && t > 0);
    if (valid.length === 0) return;
    const nextAt = Math.min(...valid);
    await this.ctx.storage.setAlarm(nextAt);
  }

  buildPrivatePowerUpState(player, meta = null) {
    const hideRaceScores = meta?.mode === 'race' && meta?.status === 'racing';
    if (!player) {
      return {
        mysteryBoxes: 0,
        powerUps: [],
        doubleNextActive: false,
        streakSaverActive: false,
        shieldUntilMs: 0,
        bonusScore: 0,
      };
    }
    return {
      mysteryBoxes: Number(player.mysteryBoxes || 0),
      powerUps: Array.isArray(player.powerUps) ? player.powerUps : [],
      doubleNextActive: Boolean(player.doubleNextActive),
      streakSaverActive: Boolean(player.streakSaverActive),
      shieldUntilMs: Number(player.shieldUntilMs || 0),
      bonusScore: hideRaceScores ? 0 : Number(player.bonusScore || 0),
    };
  }

  sendToPlayer(pid, payload) {
    if (!pid) return;
    const str = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets(`pid:${pid}`)) {
      try {
        ws.send(str);
      } catch {
        // ignore closed socket
      }
    }
  }

  sendPrivatePowerUpState(pid, meta = null) {
    const player = this.getPlayer(pid);
    if (!player) return;
    const activeMeta = meta || this.getMeta();
    this.sendToPlayer(pid, {
      type: 'arena_my_powerups',
      ...this.buildPrivatePowerUpState(player, activeMeta),
    });
  }

  buildRankedPlayers(connectedSet, meta = null) {
    const hideRaceScores = meta?.mode === 'race' && meta?.status === 'racing';
    const players = this.getAllPlayers().map((p) => ({
      id: p.id,
      name: p.name,
      avatarUrl: p.avatarUrl || null,
      isGuest: Boolean(p.isGuest),
      isHost: Boolean(p.isHost),
      connected: connectedSet.has(p.id),
      score: hideRaceScores ? 0 : Number(p.score || 0),
      bonusScore: hideRaceScores ? 0 : Number(p.bonusScore || 0),
      correctCount: hideRaceScores ? 0 : Number(p.correctCount || 0),
      scoreHidden: hideRaceScores,
      answeredCount: Number(p.answeredCount || 0),
      streak: Number(p.streak || 0),
      lastDeltaPoints: hideRaceScores ? 0 : Number(p.lastDeltaPoints || 0),
      lastCorrect: hideRaceScores ? null : (p.lastCorrect ?? null),
      mysteryBoxes: Number(p.mysteryBoxes || 0),
      powerUpCount: Array.isArray(p.powerUps) ? p.powerUps.length : 0,
      doubleNextActive: Boolean(p.doubleNextActive),
      streakSaverActive: Boolean(p.streakSaverActive),
      finishedAtMs: p.finishedAtMs ?? null,
      joinedAtMs: Number(p.joinedAtMs || 0),
    }));
    players.sort((a, b) => {
      if (hideRaceScores) {
        const aSubmitted = a.finishedAtMs ? 1 : 0;
        const bSubmitted = b.finishedAtMs ? 1 : 0;
        if (bSubmitted !== aSubmitted) return bSubmitted - aSubmitted;
        if ((b.answeredCount || 0) !== (a.answeredCount || 0)) {
          return (b.answeredCount || 0) - (a.answeredCount || 0);
        }
        const aFin = a.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
        const bFin = b.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
        if (aFin !== bFin) return aFin - bFin;
        return (a.joinedAtMs || 0) - (b.joinedAtMs || 0);
      }
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if ((b.correctCount || 0) !== (a.correctCount || 0)) {
        return (b.correctCount || 0) - (a.correctCount || 0);
      }
      const aFin = a.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
      const bFin = b.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
      if (aFin !== bFin) return aFin - bFin;
      return (a.joinedAtMs || 0) - (b.joinedAtMs || 0);
    });
    return players;
  }

  buildPublicState(meta, { includeRaceQuestions = false, excludeWs = null } = {}) {
    const connectedSet = this.getConnectedPidSet(excludeWs);
    const players = this.buildRankedPlayers(connectedSet, meta);

    let currentQuestion = null;
    let lockedPlayerIds = [];
    let roundDistribution = null;

    if (meta.mode === 'kahoot' && (meta.status === 'question' || meta.status === 'reveal')) {
      const q = this.getQuestion(meta.currentIndex);
      currentQuestion = stripArenaQuestion(q, meta.status === 'reveal');
      const roundAns = this.getAnswersForQuestion(meta.currentIndex);
      lockedPlayerIds = Object.keys(roundAns);
      if (meta.status === 'reveal' && q && (q.question_type === 'mcq' || !q.question_type)) {
        const optLen = Array.isArray(q.options) ? q.options.length : 4;
        const counts = new Array(optLen).fill(0);
        for (const ans of Object.values(roundAns)) {
          const sel = Number(ans?.response?.selectedIndex);
          if (Number.isInteger(sel) && sel >= 0 && sel < optLen) {
            counts[sel] += 1;
          }
        }
        roundDistribution = counts;
      }
    }

    let raceQuestions = null;
    if (includeRaceQuestions && meta.mode === 'race' && meta.status === 'racing') {
      raceQuestions = this.getAllQuestions()
        .slice(0, meta.questionCount)
        .map((q) => stripArenaQuestion(q, false));
    }

    let reviewQuestions = null;
    if (meta.status === 'finished') {
      reviewQuestions = this.getAllQuestions()
        .slice(0, meta.questionCount)
        .map((q) => stripArenaQuestion(q, true));
    }

    return {
      roomCode: meta.roomCode,
      status: meta.status,
      mode: meta.mode,
      visibility: meta.visibility === 'public' ? 'public' : 'private',
      quizId: meta.quizId,
      quizTitle: meta.quizTitle,
      courseCode: meta.courseCode,
      courseName: meta.courseName,
      hostId: meta.hostId,
      hostName: meta.hostName,
      hostAvatar: meta.hostAvatar,
      guestAllowed: Boolean(meta.guestAllowed),
      allowLateJoin: meta.allowLateJoin !== false,
      enablePowerUps: meta.enablePowerUps !== false,
      timePerQuestionSec: meta.timePerQuestionSec,
      raceMinutes: meta.raceMinutes,
      questionCount: meta.questionCount,
      totalQuestionCount: meta.totalQuestionCount ?? meta.questionCount,
      questionLimit: meta.questionLimit ?? 0,
      currentIndex: meta.currentIndex,
      questionStartedAtMs: meta.questionStartedAtMs || 0,
      questionEndsAtMs: meta.questionEndsAtMs || 0,
      revealEndsAtMs: meta.revealEndsAtMs || 0,
      raceStartedAtMs: meta.raceStartedAtMs || 0,
      raceEndsAtMs: meta.raceEndsAtMs || 0,
      createdAtMs: meta.createdAtMs,
      serverNowMs: Date.now(),
      players,
      currentQuestion,
      lockedPlayerIds,
      readyPlayerIds: Array.isArray(meta.readyNextPids) ? meta.readyNextPids : [],
      roundDistribution,
      raceQuestions,
      reviewQuestions,
      lobbyMessages: meta.status === 'lobby' ? this.getLobbyMessages() : [],
    };
  }

  broadcastEvent(eventObj, excludeWs = null) {
    const str = JSON.stringify(eventObj);
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      try {
        ws.send(str);
      } catch {
        // ignore closed socket
      }
    }
  }

  broadcastState(meta, options = {}) {
    const state = this.buildPublicState(meta, options);
    this.broadcastEvent({ type: 'arena_state', state }, options.excludeWs || null);
  }

  broadcastPlayers(meta, excludeWs = null) {
    const connectedSet = this.getConnectedPidSet(excludeWs);
    const players = this.buildRankedPlayers(connectedSet, meta);
    this.broadcastEvent(
      {
        type: 'arena_players',
        status: meta.status,
        serverNowMs: Date.now(),
        players,
      },
      excludeWs,
    );
  }

  async syncDirectory(meta) {
    if (!meta?.roomCode) return;
    const playerCount = this.getAllPlayers().length;
    await syncPublicArenaRoomToD1(this.env, meta, playerCount);
  }

  async revealKahootRound(meta) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'question') return meta;
    const now = Date.now();
    meta.status = 'reveal';
    meta.questionEndsAtMs = now;
    meta.revealEndsAtMs = now + 12_000;
    meta.readyNextPids = [];

    const roundAns = this.getAnswersForQuestion(meta.currentIndex);
    for (const p of this.getAllPlayers()) {
      if (!roundAns[p.id]) {
        p.lastDeltaPoints = 0;
        p.lastCorrect = null;
        p.streak = 0;
        this.savePlayer(p);
      }
    }

    this.saveMeta(meta);
    await this.scheduleNextAlarm(meta);
    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastState(meta);
    return meta;
  }

  async advanceKahootNextOrFinish(meta) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'reveal') return meta;
    const nextIdx = (meta.currentIndex || 0) + 1;
    if (nextIdx >= meta.questionCount) {
      return await this.finishArena(meta);
    }
    const now = Date.now();
    meta.status = 'question';
    meta.currentIndex = nextIdx;
    meta.questionStartedAtMs = now;
    meta.questionEndsAtMs = now + meta.timePerQuestionSec * 1000;
    meta.revealEndsAtMs = 0;
    meta.readyNextPids = [];
    this.saveMeta(meta);
    await this.scheduleNextAlarm(meta);
    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastState(meta);
    return meta;
  }

  async checkReadyConsensus(meta, excludeWs = null) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'reveal') return false;
    const connectedPids = this.getConnectedPidSet(excludeWs);
    if (connectedPids.size === 0) return false;
    const readySet = new Set(Array.isArray(meta.readyNextPids) ? meta.readyNextPids : []);
    const allReady = Array.from(connectedPids).every((pid) => readySet.has(pid));
    if (allReady) {
      await this.advanceKahootNextOrFinish(meta);
      return true;
    }
    return false;
  }

  async finishArena(meta) {
    if (!meta || meta.status === 'finished') return meta;
    const now = Date.now();
    meta.status = 'finished';
    meta.revealEndsAtMs = 0;
    meta.readyNextPids = [];
    meta.cleanupAtMs = now + 2 * 60 * 60 * 1000;
    this.saveMeta(meta);
    await Promise.all([
      this.scheduleNextAlarm(meta),
      deletePublicArenaRoomFromD1(this.env, meta.roomCode),
    ]);
    this.broadcastState(meta);
    return meta;
  }

  async alarm() {
    this.ensureTables();
    let rawRoomCode = '';
    try {
      const rawRows = this.ctx.storage.sql
        .exec("SELECT v FROM arena_kv WHERE k = 'meta' LIMIT 1")
        .toArray();
      if (rawRows?.[0]?.v) {
        rawRoomCode = String(JSON.parse(String(rawRows[0].v))?.roomCode || '');
      }
    } catch {
      rawRoomCode = '';
    }
    const meta = this.getMeta();
    const now = Date.now();
    if (!meta || (meta.cleanupAtMs && now >= meta.cleanupAtMs)) {
      await deletePublicArenaRoomFromD1(this.env, meta?.roomCode || rawRoomCode);
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, 'Arena room expired');
        } catch {
          // ignore
        }
      }
      try {
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_kv');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_questions');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_players');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_answers');
      } catch {
        // ignore
      }
      this.tablesReady = false;
      await this.ctx.storage.deleteAll();
      return;
    }

    if (meta.mode === 'kahoot' && meta.status === 'question' && meta.questionEndsAtMs <= now) {
      await this.revealKahootRound(meta);
      return;
    }

    if (
      meta.mode === 'kahoot' &&
      meta.status === 'reveal' &&
      meta.revealEndsAtMs > 0 &&
      meta.revealEndsAtMs <= now
    ) {
      await this.advanceKahootNextOrFinish(meta);
      return;
    }

    if (meta.mode === 'race' && meta.status === 'racing' && meta.raceEndsAtMs <= now) {
      await this.finishArena(meta);
      return;
    }

    await this.scheduleNextAlarm(meta);
  }

  async fetch(request) {
    const reqUrl = new URL(request.url);

    if (reqUrl.pathname === '/init' && request.method === 'POST') {
      const existing = this.getMeta();
      if (existing && existing.status !== 'finished') {
        return new Response(JSON.stringify({ error: 'Room code already active' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      const body = await request.json();
      const questions = Array.isArray(body?.questions) ? body.questions : [];
      if (!body?.roomCode || !body?.quizId || questions.length < 3) {
        return new Response(JSON.stringify({ error: 'Invalid room init payload' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      this.ensureTables();
      this.ctx.storage.sql.exec("DELETE FROM arena_kv WHERE k = 'lobby_chat'");
      this.ctx.storage.sql.exec('DELETE FROM arena_questions');
      this.ctx.storage.sql.exec('DELETE FROM arena_players');
      this.ctx.storage.sql.exec('DELETE FROM arena_answers');
      this.lastLobbyChatAt.clear();

      for (let i = 0; i < questions.length; i += 1) {
        const q = shuffleArenaQuestionOptions({ ...questions[i], index: i });
        this.ctx.storage.sql.exec(
          'INSERT INTO arena_questions (idx, payload) VALUES (?, ?)',
          i,
          JSON.stringify(q),
        );
      }

      const now = Date.now();
      const totalQuestionCount = questions.length;
      const rawLimit = Math.trunc(Number(body.questionLimit ?? body.maxQuestions ?? 0) || 0);
      const questionLimit = rawLimit >= 3 ? Math.min(rawLimit, totalQuestionCount) : 0;
      const meta = {
        roomCode: String(body.roomCode).toUpperCase(),
        status: 'lobby',
        mode: body.mode === 'race' ? 'race' : 'kahoot',
        visibility: body.visibility === 'public' ? 'public' : 'private',
        studyTrack:
          body.studyTrack === 'thpt' || body.studyTrack === 'english' || body.studyTrack === 'university'
            ? body.studyTrack
            : resolveWorkerCourseStudyTrack({ code: body.courseCode }),
        quizId: String(body.quizId),
        quizTitle: String(body.quizTitle || 'Đấu Trường HNUE Quiz'),
        courseCode: String(body.courseCode || ''),
        courseName: String(body.courseName || ''),
        hostId: String(body.hostId),
        hostName: String(body.hostName || 'Chủ phòng'),
        hostAvatar: body.hostAvatar ? String(body.hostAvatar) : null,
        guestAllowed: body.guestAllowed !== false,
        allowLateJoin: body.allowLateJoin !== false,
        enablePowerUps: body.enablePowerUps !== false,
        timePerQuestionSec: Math.min(180, Math.max(5, Number(body.timePerQuestionSec) || 20)),
        raceMinutes: Math.min(180, Math.max(1, Number(body.raceMinutes) || 15)),
        totalQuestionCount,
        questionLimit,
        questionCount: questionLimit >= 3 ? questionLimit : totalQuestionCount,
        currentIndex: 0,
        questionStartedAtMs: 0,
        questionEndsAtMs: 0,
        revealEndsAtMs: 0,
        readyNextPids: [],
        raceStartedAtMs: 0,
        raceEndsAtMs: 0,
        createdAtMs: now,
        cleanupAtMs: now + 2 * 60 * 60 * 1000,
      };
      this.saveMeta(meta);
      await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);

      return new Response(JSON.stringify({ ok: true, roomCode: meta.roomCode }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (reqUrl.pathname === '/state' && request.method === 'GET') {
      const meta = this.getMeta();
      if (!meta) {
        return new Response(JSON.stringify({ error: 'Room not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const state = this.buildPublicState(meta, { includeRaceQuestions: false });
      return new Response(JSON.stringify(state), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if ((request.headers.get('Upgrade') || '').toLowerCase() === 'websocket') {
      const meta = this.getMeta();
      if (!meta) {
        return new Response('Room not found', { status: 404 });
      }
      const userId = (request.headers.get('x-arena-user-id') || '').trim();
      const rawName = request.headers.get('x-arena-user-name') || '';
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawName).trim();
      } catch {
        decodedName = rawName.trim();
      }
      const avatarUrl = (request.headers.get('x-arena-avatar') || '').trim() || null;
      const guestId = (request.headers.get('x-arena-guest-id') || '').trim();

      if (!userId && !meta.guestAllowed) {
        return new Response('Room requires signed-in account', { status: 401 });
      }

      const pid = userId || (guestId ? `guest:${guestId}` : `guest:${randomHex32().slice(0, 12)}`);
      const isHost = Boolean(userId && userId === meta.hostId);
      const displayName = (decodedName || (isHost ? meta.hostName : 'Sinh viên HNUE')).slice(0, 48);

      const existingPlayer = this.getPlayer(pid);
      if (meta.status === 'finished' && !existingPlayer) {
        return new Response('Trận đấu đã kết thúc.', { status: 410 });
      }
      if (meta.status !== 'lobby' && !existingPlayer && meta.allowLateJoin === false) {
        return new Response('Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.', {
          status: 403,
        });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [`pid:${pid}`]);
      server.serializeAttachment({
        pid,
        isHost,
        userId: userId || null,
      });

      const now = Date.now();
      const player = existingPlayer
        ? {
            ...existingPlayer,
            name: displayName,
            avatarUrl: avatarUrl || existingPlayer.avatarUrl || null,
            isHost,
          }
        : {
            id: pid,
            name: displayName,
            avatarUrl,
            isGuest: !userId,
            isHost,
            score: 0,
            bonusScore: 0,
            correctCount: 0,
            answeredCount: 0,
            streak: 0,
            lastDeltaPoints: 0,
            lastCorrect: null,
            mysteryBoxes: 0,
            powerUps: [],
            doubleNextActive: false,
            streakSaverActive: false,
            shieldUntilMs: 0,
            raceEarnedBoxes: 0,
            finishedAtMs: null,
            joinedAtMs: now,
          };
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      const fullState = this.buildPublicState(meta, { includeRaceQuestions: true });
      const myAnswers = this.getPlayerAnswers(pid);
      try {
        server.send(
          JSON.stringify({
            type: 'arena_welcome',
            pid,
            isHost,
            state: fullState,
            myAnswers,
            myPowerUps: this.buildPrivatePowerUpState(player, meta),
          }),
        );
      } catch {
        // ignore
      }

      this.broadcastPlayers(meta, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {
        // ignore
      }
      return;
    }

    let data = null;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (!data || typeof data.type !== 'string') return;

    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    const pid = typeof att?.pid === 'string' ? att.pid : '';
    if (!pid) return;

    const meta = this.getMeta();
    if (!meta) {
      try {
        ws.close(1000, 'Room expired');
      } catch {
        // ignore
      }
      return;
    }

    const isHost = pid === meta.hostId;
    const now = Date.now();

    if (data.type === 'arena_lobby_chat') {
      if (meta.status !== 'lobby') return;
      const player = this.getPlayer(pid);
      if (!player) return;
      const cleanText = String(data.text || '')
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
      if (!cleanText) return;

      const lastSentAt = Number(this.lastLobbyChatAt.get(pid) || 0);
      if (now - lastSentAt < 950) {
        this.sendToPlayer(pid, {
          type: 'arena_error',
          message: 'Bạn nhắn hơi nhanh, vui lòng chờ 1 giây nhé!',
        });
        return;
      }
      this.lastLobbyChatAt.set(pid, now);

      const chatMsg = {
        id: randomHex32().slice(0, 12),
        pid: player.id,
        name: player.name,
        avatarUrl: player.avatarUrl || null,
        isHost: Boolean(player.isHost),
        text: cleanText,
        createdAtMs: now,
      };
      const nextMsgs = [...this.getLobbyMessages(), chatMsg].slice(-30);
      this.saveLobbyMessages(nextMsgs);
      this.broadcastEvent({
        type: 'arena_lobby_chat_msg',
        message: chatMsg,
      });
      return;
    }

    if (data.type === 'update_settings') {
      if (!isHost || meta.status !== 'lobby') return;
      if (data.mode === 'kahoot' || data.mode === 'race') {
        meta.mode = data.mode;
      }
      if (Number.isFinite(Number(data.timePerQuestionSec))) {
        meta.timePerQuestionSec = Math.min(
          180,
          Math.max(5, Math.trunc(Number(data.timePerQuestionSec))),
        );
      }
      if (Number.isFinite(Number(data.raceMinutes))) {
        meta.raceMinutes = Math.min(180, Math.max(1, Math.trunc(Number(data.raceMinutes))));
      }
      if (data.questionLimit !== undefined || data.maxQuestions !== undefined) {
        const total = Math.max(3, Number(meta.totalQuestionCount ?? meta.questionCount) || 3);
        const rawLim = Math.trunc(Number(data.questionLimit ?? data.maxQuestions ?? 0) || 0);
        const nextLim = rawLim >= 3 ? Math.min(rawLim, total) : 0;
        meta.questionLimit = nextLim;
        meta.questionCount = nextLim >= 3 ? nextLim : total;
      }
      if (typeof data.guestAllowed === 'boolean') {
        meta.guestAllowed = data.guestAllowed;
      }
      if (data.visibility === 'public' || data.visibility === 'private') {
        meta.visibility = data.visibility;
      }
      if (typeof data.allowLateJoin === 'boolean') {
        meta.allowLateJoin = data.allowLateJoin;
      }
      if (typeof data.enablePowerUps === 'boolean') {
        meta.enablePowerUps = data.enablePowerUps;
      }
      this.saveMeta(meta);
      await this.syncDirectory(meta);
      this.broadcastState(meta);
      return;
    }

    if (data.type === 'open_mystery_box') {
      if (meta.enablePowerUps === false) return;
      if (meta.status === 'lobby' || meta.status === 'finished') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;
      const boxes = Number(player.mysteryBoxes || 0);
      if (boxes <= 0) return;

      const hand = Array.isArray(player.powerUps) ? [...player.powerUps] : [];
      if (hand.length >= 2) {
        this.sendToPlayer(pid, {
          type: 'arena_error',
          message: 'Bạn đang giữ tối đa 2 thẻ kỹ năng. Hãy dùng bớt 1 thẻ trước khi mở túi mới!',
        });
        return;
      }

      const def = drawRandomArenaPowerUp();
      const card = {
        id: randomHex32().slice(0, 10),
        type: def.type,
        kind: def.kind,
        label: def.label,
      };
      player.mysteryBoxes = Math.max(0, boxes - 1);
      hand.push(card);
      player.powerUps = hand;
      this.savePlayer(player);

      this.sendToPlayer(pid, {
        type: 'arena_mystery_result',
        card,
        choiceIndex: Number(data.choiceIndex ?? 0),
      });
      this.sendPrivatePowerUpState(pid);
      this.broadcastPlayers(meta);
      return;
    }

    if (data.type === 'use_power_up') {
      if (meta.enablePowerUps === false) return;
      if (meta.status === 'lobby' || meta.status === 'finished') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;

      const hand = Array.isArray(player.powerUps) ? [...player.powerUps] : [];
      const cardIdx = hand.findIndex((c) => c && c.id === String(data.powerUpId || ''));
      if (cardIdx < 0) return;
      const card = hand[cardIdx];

      if (card.type === 'fifty_fifty') {
        const targetQIdx = meta.mode === 'kahoot' ? meta.currentIndex : Number(data.qIdx);
        if (meta.mode === 'kahoot') {
          if (meta.status !== 'question' || this.getAnswer(targetQIdx, pid)) {
            this.sendToPlayer(pid, {
              type: 'arena_error',
              message: 'Thẻ 50/50 chỉ dùng khi đang làm câu hiện tại!',
            });
            return;
          }
        } else if (!Number.isInteger(targetQIdx) || targetQIdx < 0 || targetQIdx >= meta.questionCount) {
          return;
        }
        const q = this.getQuestion(targetQIdx);
        const qType = q?.question_type || 'mcq';
        const opts = Array.isArray(q?.options) ? q.options : [];
        if (!q || qType !== 'mcq' || opts.length < 3) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Thẻ 50/50 chỉ dùng được cho câu trắc nghiệm 3–4 đáp án!',
          });
          return;
        }
        const correctIdx = Number(q.correct_index ?? 0);
        const wrongIndices = [];
        for (let i = 0; i < opts.length; i += 1) {
          if (i !== correctIdx) wrongIndices.push(i);
        }
        for (let i = wrongIndices.length - 1; i > 0; i -= 1) {
          const rArr = new Uint32Array(1);
          crypto.getRandomValues(rArr);
          const j = rArr[0] % (i + 1);
          [wrongIndices[i], wrongIndices[j]] = [wrongIndices[j], wrongIndices[i]];
        }
        const eliminateCount = opts.length >= 4 ? 2 : 1;
        const eliminateIndices = wrongIndices.slice(0, eliminateCount);

        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        this.savePlayer(player);
        this.sendToPlayer(pid, {
          type: 'arena_powerup_hint',
          qIdx: targetQIdx,
          eliminateIndices,
        });
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'fifty_fifty',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'double_points') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.doubleNextActive = true;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'double_points',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'streak_saver') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.streakSaverActive = true;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'streak_saver',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'mirror_shield') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.shieldUntilMs = now + 25_000;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.sendToPlayer(pid, {
          type: 'arena_powerup_hint',
          shieldActivated: true,
          shieldUntilMs: player.shieldUntilMs,
        });
        this.broadcastPlayers(meta);
        return;
      }

      if (card.type === 'freeze' || card.type === 'ink_blur' || card.type === 'steal_points') {
        const targetPid = String(data.targetPid || '').trim();
        const targetPlayer = targetPid ? this.getPlayer(targetPid) : null;
        if (!targetPlayer || targetPid === pid) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Vui lòng chọn 1 đối thủ hợp lệ để tung chiêu!',
          });
          return;
        }
        if (meta.mode === 'race' && targetPlayer.finishedAtMs) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Đối thủ này đã nộp bài xong rồi, hãy chọn mục tiêu khác!',
          });
          return;
        }

        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        this.savePlayer(player);

        const reflected = Number(targetPlayer.shieldUntilMs || 0) > now;
        let actualAttacker = player;
        let actualVictim = targetPlayer;
        if (reflected) {
          targetPlayer.shieldUntilMs = 0;
          this.savePlayer(targetPlayer);
          this.sendPrivatePowerUpState(targetPid);
          actualAttacker = targetPlayer;
          actualVictim = player;
        }

        let stealAmt = 0;
        if (card.type === 'freeze') {
          this.sendToPlayer(actualVictim.id, {
            type: 'arena_attack_effect',
            skillType: 'freeze',
            durationMs: 4000,
            expiresAtMs: now + 4000,
            fromName: actualAttacker.name,
            reflected,
          });
        } else if (card.type === 'ink_blur') {
          this.sendToPlayer(actualVictim.id, {
            type: 'arena_attack_effect',
            skillType: 'ink_blur',
            durationMs: 5000,
            expiresAtMs: now + 5000,
            fromName: actualAttacker.name,
            reflected,
          });
        } else if (card.type === 'steal_points') {
          const freshVictim = this.getPlayer(actualVictim.id) || actualVictim;
          const freshAttacker = this.getPlayer(actualAttacker.id) || actualAttacker;
          stealAmt = Math.min(200, Math.max(0, Number(freshVictim.score || 0)));
          if (stealAmt > 0) {
            freshVictim.bonusScore = Number(freshVictim.bonusScore || 0) - stealAmt;
            freshVictim.score = Number(freshVictim.score || 0) - stealAmt;
            freshAttacker.bonusScore = Number(freshAttacker.bonusScore || 0) + stealAmt;
            freshAttacker.score = Number(freshAttacker.score || 0) + stealAmt;
            this.savePlayer(freshVictim);
            this.savePlayer(freshAttacker);
            this.sendPrivatePowerUpState(freshVictim.id);
            this.sendPrivatePowerUpState(freshAttacker.id);
            this.ctx.waitUntil(this.syncDirectory(meta));
          }
        }

        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: card.type,
          actorId: player.id,
          actorName: player.name,
          targetId: targetPlayer.id,
          targetName: targetPlayer.name,
          reflected,
          amount: card.type === 'steal_points' ? stealAmt : undefined,
          atMs: now,
        });
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        return;
      }
      return;
    }

    if (data.type === 'start') {
      if (!isHost || meta.status !== 'lobby') return;
      if (meta.mode === 'kahoot') {
        meta.status = 'question';
        meta.currentIndex = 0;
        meta.questionStartedAtMs = now;
        meta.questionEndsAtMs = now + meta.timePerQuestionSec * 1000;
        meta.revealEndsAtMs = 0;
        meta.readyNextPids = [];
        this.saveMeta(meta);
        await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);
        this.broadcastState(meta);
      } else {
        meta.status = 'racing';
        meta.raceStartedAtMs = now;
        meta.raceEndsAtMs = now + meta.raceMinutes * 60_000;
        meta.revealEndsAtMs = 0;
        meta.readyNextPids = [];
        this.saveMeta(meta);
        await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);
        this.broadcastState(meta, { includeRaceQuestions: true });
      }
      return;
    }

    if (data.type === 'ready_next') {
      if (meta.mode !== 'kahoot' || meta.status !== 'reveal') return;
      const readySet = new Set(Array.isArray(meta.readyNextPids) ? meta.readyNextPids : []);
      if (!readySet.has(pid)) {
        readySet.add(pid);
        meta.readyNextPids = Array.from(readySet);
        this.saveMeta(meta);
      }
      const advanced = await this.checkReadyConsensus(meta);
      if (!advanced) {
        this.broadcastEvent({
          type: 'arena_ready_ack',
          readyPlayerIds: meta.readyNextPids,
        });
      }
      return;
    }

    if (data.type === 'finish') {
      if (!isHost) return;
      await this.finishArena(meta);
      return;
    }

    if (data.type === 'answer') {
      if (meta.mode !== 'kahoot' || meta.status !== 'question') return;
      const qIdx = Number(data.questionIndex);
      if (qIdx !== meta.currentIndex) return;
      const existingAns = this.getAnswer(qIdx, pid);
      if (existingAns) return;

      const q = this.getQuestion(qIdx);
      const player = this.getPlayer(pid);
      if (!q || !player) return;

      const evalRes = evaluateArenaQuestionResponse(q, data.response);
      if (!evalRes.isAnswered) return;

      const durationMs = Math.max(1000, meta.questionEndsAtMs - meta.questionStartedAtMs);
      const remainingMs = Math.max(0, meta.questionEndsAtMs - now);
      const remainingRatio = Math.min(1, Math.max(0, remainingMs / durationMs));
      const basePoints =
        evalRes.earnedRatio > 0
          ? Math.round((500 + 500 * remainingRatio) * evalRes.earnedRatio)
          : -250;

      const powerEnabled = meta.enablePowerUps !== false;
      let earnedPoints = basePoints;
      let streakSaved = false;
      let earnedBox = false;
      let powerStateDirty = false;

      if (powerEnabled && basePoints > 0 && player.doubleNextActive) {
        earnedPoints = basePoints * 2;
        player.doubleNextActive = false;
        powerStateDirty = true;
      } else if (powerEnabled && basePoints <= 0 && player.streakSaverActive) {
        earnedPoints = 0;
        player.streakSaverActive = false;
        streakSaved = true;
        powerStateDirty = true;
      }

      player.score = (player.score || 0) + earnedPoints;
      player.answeredCount = (player.answeredCount || 0) + 1;
      if (evalRes.isFullyCorrect) {
        player.correctCount = (player.correctCount || 0) + 1;
        player.streak = (player.streak || 0) + 1;
        if (powerEnabled && player.streak > 0 && player.streak % 2 === 0) {
          const curBoxes = Number(player.mysteryBoxes || 0);
          if (curBoxes < 2) {
            player.mysteryBoxes = curBoxes + 1;
            earnedBox = true;
            powerStateDirty = true;
          }
        }
      } else if (earnedPoints > 0) {
        player.streak = 0;
      } else if (!streakSaved) {
        player.streak = 0;
      }
      player.lastDeltaPoints = earnedPoints;
      player.lastCorrect = streakSaved ? null : earnedPoints > 0;
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
        if (earnedBox) {
          this.sendToPlayer(pid, {
            type: 'arena_box_earned',
            mysteryBoxes: player.mysteryBoxes,
            reason: 'streak',
            streak: player.streak,
          });
        }
      }

      this.saveAnswer(qIdx, pid, {
        response: data.response || {},
        earnedPoints,
        isFullyCorrect: evalRes.isFullyCorrect,
        earnedRatio: evalRes.earnedRatio,
        isAnswered: true,
        answeredAtMs: now,
      });

      const roundAns = this.getAnswersForQuestion(qIdx);
      const lockedPlayerIds = Object.keys(roundAns);
      const connectedPids = this.getConnectedPidSet();
      const allConnectedAnswered =
        connectedPids.size > 0 &&
        Array.from(connectedPids).every((connectedPid) => Boolean(roundAns[connectedPid]));

      if (allConnectedAnswered) {
        await this.revealKahootRound(meta);
      } else {
        this.broadcastEvent({
          type: 'arena_round_ack',
          qIdx,
          lockedPlayerIds,
        });
      }
      return;
    }

    if (data.type === 'race_progress') {
      if (meta.mode !== 'race' || meta.status !== 'racing') return;
      const qIdx = Number(data.questionIndex);
      if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= meta.questionCount) return;
      const player = this.getPlayer(pid);
      const q = this.getQuestion(qIdx);
      if (!player || !q || player.finishedAtMs) return;

      const powerEnabled = meta.enablePowerUps !== false;
      const existingAns = this.getAnswer(qIdx, pid);
      const evalRes = evaluateArenaQuestionResponse(q, data.response);
      let powerStateDirty = false;
      if (evalRes.isAnswered) {
        let doubleApplied = Boolean(existingAns?.doubleApplied);
        let forgiven = Boolean(existingAns?.forgiven);
        if (powerEnabled) {
          if (!doubleApplied && player.doubleNextActive) {
            doubleApplied = true;
            player.doubleNextActive = false;
            powerStateDirty = true;
          }
          if (evalRes.earnedRatio <= 0 && !forgiven && player.streakSaverActive) {
            forgiven = true;
            player.streakSaverActive = false;
            powerStateDirty = true;
          }
        }
        this.saveAnswer(qIdx, pid, {
          response: data.response || {},
          earnedRatio: evalRes.earnedRatio,
          isFullyCorrect: evalRes.isFullyCorrect,
          isAnswered: true,
          doubleApplied,
          forgiven,
          answeredAtMs: now,
        });
      } else {
        this.ensureTables();
        this.ctx.storage.sql.exec(
          'DELETE FROM arena_answers WHERE q_idx = ? AND pid = ?',
          qIdx,
          pid,
        );
      }

      const allMyAns = this.getPlayerAnswers(pid);
      const raceScore = computeArenaRaceScore(allMyAns, meta.questionCount);
      player.answeredCount = raceScore.answeredCount;
      player.correctCount = raceScore.correctCount;
      player.score = raceScore.score + Number(player.bonusScore || 0);

      let earnedBox = false;
      if (powerEnabled) {
        const milestones = Math.floor((raceScore.correctCount || 0) / 2);
        const prevMilestones = Number(player.raceEarnedBoxes || 0);
        if (milestones > prevMilestones) {
          const gain = milestones - prevMilestones;
          player.raceEarnedBoxes = milestones;
          const curBoxes = Number(player.mysteryBoxes || 0);
          if (curBoxes < 2) {
            player.mysteryBoxes = Math.min(2, curBoxes + gain);
            earnedBox = true;
            powerStateDirty = true;
          }
        }
      }

      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
        if (earnedBox) {
          this.sendToPlayer(pid, {
            type: 'arena_box_earned',
            mysteryBoxes: player.mysteryBoxes,
            reason: 'race_correct',
            correctCount: player.correctCount,
          });
        }
      }

      this.broadcastPlayers(meta);
      return;
    }

    if (data.type === 'race_submit') {
      if (meta.mode !== 'race' || meta.status !== 'racing') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;

      const powerEnabled = meta.enablePowerUps !== false;
      let powerStateDirty = false;
      if (data.answers && typeof data.answers === 'object') {
        const questions = this.getAllQuestions().slice(0, meta.questionCount);
        for (const [k, resp] of Object.entries(data.answers)) {
          const qIdx = Number(k);
          const q = questions[qIdx];
          if (!q) continue;
          const existingAns = this.getAnswer(qIdx, pid);
          const evalRes = evaluateArenaQuestionResponse(q, resp);
          if (evalRes.isAnswered) {
            let doubleApplied = Boolean(existingAns?.doubleApplied);
            let forgiven = Boolean(existingAns?.forgiven);
            if (powerEnabled) {
              if (!doubleApplied && player.doubleNextActive) {
                doubleApplied = true;
                player.doubleNextActive = false;
                powerStateDirty = true;
              }
              if (evalRes.earnedRatio <= 0 && !forgiven && player.streakSaverActive) {
                forgiven = true;
                player.streakSaverActive = false;
                powerStateDirty = true;
              }
            }
            this.saveAnswer(qIdx, pid, {
              response: resp,
              earnedRatio: evalRes.earnedRatio,
              isFullyCorrect: evalRes.isFullyCorrect,
              isAnswered: true,
              doubleApplied,
              forgiven,
              answeredAtMs: now,
            });
          } else {
            this.ensureTables();
            this.ctx.storage.sql.exec(
              'DELETE FROM arena_answers WHERE q_idx = ? AND pid = ?',
              qIdx,
              pid,
            );
          }
        }
      }

      const allMyAns = this.getPlayerAnswers(pid);
      const raceScore = computeArenaRaceScore(allMyAns, meta.questionCount, {
        raceStartedAtMs: meta.raceStartedAtMs,
        raceEndsAtMs: meta.raceEndsAtMs,
        finishedAtMs: now,
      });

      player.answeredCount = raceScore.answeredCount;
      player.correctCount = raceScore.correctCount;
      player.score = raceScore.score + Number(player.bonusScore || 0);
      player.finishedAtMs = now;
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));
      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
      }

      try {
        ws.send(
          JSON.stringify({
            type: 'arena_personal_submitted',
            scoreHidden: meta.status === 'racing',
            score: meta.status === 'racing' ? 0 : player.score,
            correctCount: meta.status === 'racing' ? 0 : player.correctCount,
            finishedAtMs: player.finishedAtMs,
          }),
        );
      } catch {
        // ignore
      }

      const connectedPids = this.getConnectedPidSet();
      const allPlayers = this.getAllPlayers();
      const playerById = new Map(allPlayers.map((p) => [p.id, p]));
      const allConnectedFinished =
        connectedPids.size > 0 &&
        Array.from(connectedPids).every((cpid) => Boolean(playerById.get(cpid)?.finishedAtMs));

      if (allConnectedFinished) {
        await this.finishArena(meta);
      } else {
        this.broadcastPlayers(meta);
      }
    }
  }

  async handleDisconnectCheck(ws) {
    const meta = this.getMeta();
    if (!meta) return;
    const connectedPids = this.getConnectedPidSet(ws);

    if (meta.mode === 'kahoot' && meta.status === 'question' && connectedPids.size > 0) {
      const roundAns = this.getAnswersForQuestion(meta.currentIndex);
      const allAnswered = Array.from(connectedPids).every((cpid) => Boolean(roundAns[cpid]));
      if (allAnswered) {
        await this.revealKahootRound(meta);
        return;
      }
    }

    if (meta.mode === 'kahoot' && meta.status === 'reveal') {
      const advanced = await this.checkReadyConsensus(meta, ws);
      if (advanced) return;
    }

    if (meta.mode === 'race' && meta.status === 'racing' && connectedPids.size > 0) {
      const allPlayers = this.getAllPlayers();
      const playerById = new Map(allPlayers.map((p) => [p.id, p]));
      const allFinished = Array.from(connectedPids).every((cpid) =>
        Boolean(playerById.get(cpid)?.finishedAtMs),
      );
      if (allFinished) {
        await this.finishArena(meta);
        return;
      }
    }

    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastPlayers(meta, ws);
  }

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
    await this.handleDisconnectCheck(ws);
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
    await this.handleDisconnectCheck(ws);
  }
}
