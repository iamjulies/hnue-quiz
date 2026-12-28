/**
 * HNUE Quiz / THPT Quiz Cloudflare Worker Entrypoint
 *
 * Modularized architecture under `cloudflare/worker/`:
 *  - `lib/`: constants, HTTP helpers, Auth/JWT, D1 row helpers, R2 catalog builders, Notifications, Site Status, OG Cache, Arena helpers
 *  - `routes/`: router, D1/R2 sync, public PostgREST replica, site/live/leaderboard, /api/cf/* endpoints, AI Quiz, Media, TTS, Vectorize, Arena
 *  - `cron/`: scheduled cron handler, metrics & weekly leaderboard snapshots
 *  - `durable/`: WebSocket Hibernation Durable Objects (RealtimeHub, QuizRoomDO)
 */

import { handleFetch } from './worker/routes/router.js';
import { handleScheduled } from './worker/cron/scheduled.js';

export { RealtimeHub } from './worker/durable/RealtimeHub.js';
export { QuizRoomDO } from './worker/durable/QuizRoomDO.js';

export default {
  fetch: handleFetch,
  scheduled: handleScheduled,
};
