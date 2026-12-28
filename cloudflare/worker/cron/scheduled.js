import { captureWeeklyLeaderboardSnapshot, rebuildR2AdminMetricsSummary } from './metricsAndSnapshots.js';
import { purgeEdgeCacheForTable } from '../lib/http.js';
import {
  ensureDailyContent,
  rebuildR2CollectionsCatalog,
  rebuildR2CoursesCatalog,
  rebuildR2LeaderboardAttempts,
  rebuildR2QuizzesCatalog,
  rebuildR2StudyNotesCatalog,
  runR2QuizBundlesSync,
} from '../lib/r2Catalog.js';

export async function handleScheduled(event, env, ctx) {
if (!env.DB || !env.R2_CDN) return;
  const cron = String(event?.cron || '*/5 * * * *').trim();

  ctx.waitUntil(
    (async () => {
      try {
        if (cron === '*/10 * * * *') {
          await rebuildR2AdminMetricsSummary(env);
          return;
        }

        if (cron === '5 17 * * *') {
          await Promise.all([
            ensureDailyContent(env, { force: true }).catch((err) => {
              console.error('Scheduled 00:05 VN ensureDailyContent failed:', err);
              return null;
            }),
            env.DB.prepare(
              "DELETE FROM quiz_drafts WHERE updated_at < datetime('now', '-30 days')",
            )
              .run()
              .catch(() => null),
          ]);
          return;
        }

        if (cron === '1 17 * * SUN' || cron === '1 17 * * 1' || cron === '1 17 * * 0') {
          await captureWeeklyLeaderboardSnapshot(
            env,
            { targetWeekOffset: -1, sendNotifications: true },
            ctx,
          );
          return;
        }

        // Default / "*/5 * * * *"
        await Promise.all([
          rebuildR2CoursesCatalog(env),
          rebuildR2QuizzesCatalog(env),
          rebuildR2StudyNotesCatalog(env),
          rebuildR2CollectionsCatalog(env),
          rebuildR2LeaderboardAttempts(env),
          ensureDailyContent(env).catch((err) => {
            console.error('Scheduled ensureDailyContent failed:', err);
            return null;
          }),
          (async () => {
            if (!env.HNUE_KV || !env.DB || !env.R2_CDN) return;
            const KV_KEY = 'r2:quiz-bundles-sync-offset:v1';
            const rawOffset = await env.HNUE_KV.get(KV_KEY).catch(() => null);
            const offset = Math.max(0, Number(rawOffset || 0) || 0);
            const res = await runR2QuizBundlesSync(env, { offset, limit: 40 });
            const nextVal = res?.nextOffset !== null && res?.nextOffset !== undefined ? res.nextOffset : 0;
            await env.HNUE_KV.put(KV_KEY, String(nextVal)).catch(() => {});
          })().catch((err) => {
            console.error('Scheduled quiz bundles rotating resync failed:', err);
          }),
        ]);
        await purgeEdgeCacheForTable('quizzes');
      } catch (err) {
        console.error(`Scheduled cron (${cron}) failed:`, err);
      }
    })(),
  );
}
