import { DurableObject } from 'cloudflare:workers';

// ============================================================================
// 6. DURABLE OBJECT WEBSOCKET HIBERNATION HUB (RealtimeHub)
// ============================================================================

export class RealtimeHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.guestPings = new Map();
    this.lastKvSyncAt = 0;
    this.publicOrigin = '';
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  computeLiveQuizCounts(excludeWs = null) {
    const now = Date.now();
    for (const [sid, info] of this.guestPings.entries()) {
      if (!info || info.expiresAt <= now) {
        this.guestPings.delete(sid);
      }
    }

    const counts = {};
    const onlineUsers = new Set();
    const countedUserQuiz = new Set();

    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.userId) continue;
      onlineUsers.add(String(att.userId));
      const qid = att.activeQuiz?.id ? String(att.activeQuiz.id) : null;
      if (qid) {
        const pairKey = `${att.userId}:${qid}`;
        if (!countedUserQuiz.has(pairKey)) {
          countedUserQuiz.add(pairKey);
          counts[qid] = (counts[qid] ?? 0) + 1;
        }
      }
    }

    for (const info of this.guestPings.values()) {
      if (info?.quizId) {
        counts[info.quizId] = (counts[info.quizId] ?? 0) + 1;
      }
    }

    const inExamCount = Object.values(counts).reduce((sum, n) => sum + Number(n || 0), 0);
    return {
      counts,
      totalOnline: onlineUsers.size + this.guestPings.size,
      inExamCount,
      updatedAt: new Date(now).toISOString(),
    };
  }

  async purgeEdgeLiveCountsCache() {
    if (!this.publicOrigin) return;
    try {
      await caches.default.delete(
        new Request(`${this.publicOrigin}/live-quiz-counts`, { method: 'GET' }),
      );
    } catch {
      // non-fatal Edge cache purge failure
    }
  }

  broadcastLiveQuizCounts(snapshot = null, excludeWs = null) {
    const snap = snapshot || this.computeLiveQuizCounts(excludeWs);
    const payloadStr = JSON.stringify({
      type: 'live_quiz_counts',
      counts: snap.counts,
      totalOnline: snap.totalOnline,
      inExamCount: snap.inExamCount,
      updatedAt: snap.updatedAt,
    });
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att?.subscribeLiveCounts) continue;
      try {
        ws.send(payloadStr);
      } catch {
        // ignore stale socket
      }
    }
  }

  async maybeFlushLiveCountsToKv(force = false, excludeWs = null) {
    const snapshot = this.computeLiveQuizCounts(excludeWs);
    if (!this.env?.HNUE_KV) return snapshot;
    const now = Date.now();
    if (!force && now - this.lastKvSyncAt < 60_000) return snapshot;
    this.lastKvSyncAt = now;
    try {
      await this.env.HNUE_KV.put('live:quiz-counts', JSON.stringify(snapshot), {
        expirationTtl: 600,
      });
    } catch {
      // non-fatal KV write error
    }
    return snapshot;
  }

  getPresenceSnapshot(excludeWs = null) {
    const onlineSet = new Set();
    const activeQuizByUser = {};
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.userId || !att.trackPresence) continue;
      const uid = String(att.userId);
      onlineSet.add(uid);
      if (att.activeQuiz && att.activeQuiz.id && att.activeQuiz.title) {
        activeQuizByUser[uid] = {
          id: String(att.activeQuiz.id),
          title: String(att.activeQuiz.title),
          courseCode: att.activeQuiz.courseCode ? String(att.activeQuiz.courseCode) : null,
        };
      }
    }
    return {
      type: 'presence_state',
      onlineUserIds: Array.from(onlineSet),
      activeQuizByUser,
    };
  }

  broadcastPresence(excludeWs = null) {
    const payloadStr = JSON.stringify(this.getPresenceSnapshot(excludeWs));
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att?.subscribePresence) continue;
      try {
        ws.send(payloadStr);
      } catch {
        // ignore stale socket
      }
    }
  }

  async fetch(request) {
    const reqUrl = new URL(request.url);

    if (reqUrl.pathname === '/push' && request.method === 'POST') {
      let body = null;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad JSON', { status: 400 });
      }
      if (!body?.event) return new Response('Missing event', { status: 400 });
      const payloadStr = JSON.stringify(body.event);
      const sentSockets = new Set();

      if (Array.isArray(body.userIds)) {
        for (const uid of body.userIds) {
          if (typeof uid !== 'string' || !uid.trim()) continue;
          for (const ws of this.ctx.getWebSockets(`user:${uid.trim()}`)) {
            if (sentSockets.has(ws)) continue;
            sentSockets.add(ws);
            try {
              ws.send(payloadStr);
            } catch {
              // ignore stale socket
            }
          }
        }
      }

      if (body.broadcastDonations) {
        for (const ws of this.ctx.getWebSockets()) {
          if (sentSockets.has(ws)) continue;
          let att = null;
          try {
            att = ws.deserializeAttachment();
          } catch {
            att = null;
          }
          if (!att?.subscribeDonations) continue;
          sentSockets.add(ws);
          try {
            ws.send(payloadStr);
          } catch {
            // ignore stale socket
          }
        }
      }

      return new Response('ok');
    }

    if (reqUrl.pathname === '/live-ping' && request.method === 'POST') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      let body = null;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad JSON', { status: 400 });
      }
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
      const quizId = typeof body?.quizId === 'string' && body.quizId.trim() ? body.quizId.trim() : null;
      if (sessionId) {
        const prevQuizId = this.guestPings.get(sessionId)?.quizId ?? null;
        if (quizId) {
          this.guestPings.set(sessionId, {
            quizId,
            expiresAt: Date.now() + 120_000,
          });
        } else {
          this.guestPings.delete(sessionId);
        }
        const changed = prevQuizId !== quizId;
        const snapshot = await this.maybeFlushLiveCountsToKv(changed);
        if (changed) {
          await this.purgeEdgeLiveCountsCache();
          this.broadcastLiveQuizCounts(snapshot);
        }
      }
      return new Response('ok');
    }

    if (reqUrl.pathname === '/live-counts' && request.method === 'GET') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      const snapshot = await this.maybeFlushLiveCountsToKv(false);
      return new Response(JSON.stringify(snapshot), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if ((request.headers.get('Upgrade') || '').toLowerCase() === 'websocket') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      const userId = (request.headers.get('x-ws-user-id') || '').trim();
      if (!userId) return new Response('Unauthorized', { status: 401 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [`user:${userId}`]);
      server.serializeAttachment({
        userId,
        trackPresence: false,
        subscribePresence: false,
        subscribeDonations: false,
        subscribeLiveCounts: false,
        activeQuiz: null,
      });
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
    if (!data || typeof data !== 'object') return;

    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    const userId = typeof att?.userId === 'string' ? att.userId : '';
    if (!userId) return;

    if (data.type === 'presence') {
      const nextTrack =
        typeof data.track === 'boolean' ? data.track : Boolean(att.trackPresence);
      const nextSubscribe =
        typeof data.subscribe === 'boolean' ? data.subscribe : Boolean(att.subscribePresence);

      let nextQuiz = att.activeQuiz || null;
      if (data.activeQuiz !== undefined) {
        if (
          data.activeQuiz &&
          typeof data.activeQuiz === 'object' &&
          typeof data.activeQuiz.id === 'string' &&
          typeof data.activeQuiz.title === 'string'
        ) {
          nextQuiz = {
            id: data.activeQuiz.id.slice(0, 80),
            title: data.activeQuiz.title.slice(0, 60),
            courseCode:
              typeof data.activeQuiz.courseCode === 'string'
                ? data.activeQuiz.courseCode.slice(0, 24)
                : null,
          };
        } else {
          nextQuiz = null;
        }
      }

      const prevQuizKey = att.activeQuiz
        ? `${att.activeQuiz.id}|${att.activeQuiz.title}|${att.activeQuiz.courseCode || ''}`
        : '';
      const nextQuizKey = nextQuiz
        ? `${nextQuiz.id}|${nextQuiz.title}|${nextQuiz.courseCode || ''}`
        : '';

      const visibilityChanged =
        nextTrack !== Boolean(att.trackPresence) || prevQuizKey !== nextQuizKey;
      const newlySubscribed = !att.subscribePresence && nextSubscribe;

      ws.serializeAttachment({
        ...att,
        trackPresence: nextTrack,
        subscribePresence: nextSubscribe,
        activeQuiz: nextQuiz,
      });

      if (visibilityChanged) {
        this.broadcastPresence();
        if (prevQuizKey !== nextQuizKey) {
          const snapshot = await this.maybeFlushLiveCountsToKv(true);
          await this.purgeEdgeLiveCountsCache();
          this.broadcastLiveQuizCounts(snapshot);
        }
      } else if (nextSubscribe || newlySubscribed) {
        try {
          ws.send(JSON.stringify(this.getPresenceSnapshot()));
        } catch {
          // ignore
        }
      }
      return;
    }

    if (data.type === 'live_counts') {
      const sub = Boolean(data.subscribe);
      ws.serializeAttachment({
        ...att,
        subscribeLiveCounts: sub,
      });
      if (sub) {
        const snap = this.computeLiveQuizCounts();
        try {
          ws.send(
            JSON.stringify({
              type: 'live_quiz_counts',
              counts: snap.counts,
              totalOnline: snap.totalOnline,
              inExamCount: snap.inExamCount,
              updatedAt: snap.updatedAt,
            }),
          );
        } catch {
          // ignore
        }
      }
      return;
    }

    if (data.type === 'donations') {
      ws.serializeAttachment({
        ...att,
        subscribeDonations: Boolean(data.subscribe),
      });
      return;
    }

    if (data.type === 'typing') {
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId.trim() : '';
      if (!toUserId || toUserId === userId) return;
      const payloadStr = JSON.stringify({
        type: 'typing',
        fromUserId: userId,
        toUserId,
        isTyping: Boolean(data.isTyping),
      });
      for (const targetWs of this.ctx.getWebSockets(`user:${toUserId}`)) {
        try {
          targetWs.send(payloadStr);
        } catch {
          // ignore stale socket
        }
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
    if (att?.trackPresence || att?.activeQuiz?.id || att?.userId) {
      this.broadcastPresence(ws);
    }
    if (att?.activeQuiz?.id) {
      const snapshot = await this.maybeFlushLiveCountsToKv(true, ws);
      await this.purgeEdgeLiveCountsCache();
      this.broadcastLiveQuizCounts(snapshot, ws);
    }
  }

  async webSocketError(ws) {
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
    if (att?.trackPresence || att?.activeQuiz?.id || att?.userId) {
      this.broadcastPresence(ws);
    }
    if (att?.activeQuiz?.id) {
      const snapshot = await this.maybeFlushLiveCountsToKv(true, ws);
      await this.purgeEdgeLiveCountsCache();
      this.broadcastLiveQuizCounts(snapshot, ws);
    }
  }
}
