/**
 * Cloudflare Worker: hnue-quiz-cache (D1 Read-Replica + R2 JSON CDN Sync + PostgREST Edge Cache + Edge TTS + Site Notice + RealtimeHub DO)
 * Bindings expected in Cloudflare Dashboard:
 *   - D1 Database binding: DB (pointing to `hnue-quiz-public`)
 *   - R2 Bucket binding: R2_CDN (pointing to `hnue-quiz-cdn`, custom domain: https://cdn.iamjulies.id.vn)
 *   - Optional Secrets / Env Vars:
 *       SUPABASE_ORIGIN (default: https://tmkhcachbvsrzfvisrub.supabase.co)
 *       SUPABASE_SERVICE_ROLE_KEY (for /d1/sync & /r2/rebuild)
 *       SUPABASE_ANON_KEY (for verifying user JWT on /d1/sync)
 *       SYNC_SECRET (for webhook / admin /r2/rebuild calls)
 *       USE_D1_READ (default: 'true'; set 'false' for instant rollback to SUPABASE_ORIGIN)
 */

export const DEFAULT_SUPABASE_ORIGIN = 'https://tmkhcachbvsrzfvisrub.supabase.co';

export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_81MENZ627nEvwKbhHls68Q_sHbs1WZj';

export const R2_CACHE_CONTROL = 'public, max-age=0, s-maxage=15, must-revalidate';

export function buildSupabaseHeaders(supaKey) {
  const headers = { apikey: supaKey };
  if (typeof supaKey === 'string' && supaKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${supaKey}`;
  }
  return headers;
}

export const ALLOWED_PUBLIC_TABLES = new Set([
  'courses',
  'quizzes',
  'questions',
  'study_notes',
  'quiz_collections',
  'quiz_collection_items',
  'preset_messages',
  'donations',
  'quiz_ratings',
  'app_reviews',
  'profiles_public',
]);

export const D1_TABLES = new Set([
  'courses',
  'quizzes',
  'questions',
  'study_notes',
  'quiz_collections',
  'quiz_collection_items',
  'preset_messages',
  'donations',
  'quiz_ratings',
  'app_reviews',
  'profiles_public',
]);

export const PROFILES_PUBLIC_COLS = [
  'id',
  'full_name',
  'student_class',
  'school',
  'avatar_url',
  'updated_at',
];

export const PROFILES_PUBLIC_COL_SET = new Set(PROFILES_PUBLIC_COLS);

export const TABLE_CACHE_CONTROL = {
  courses: 'public, s-maxage=30, stale-while-revalidate=15',
  quizzes: 'public, s-maxage=30, stale-while-revalidate=15',
  questions: 'public, s-maxage=30, stale-while-revalidate=15',
  study_notes: 'public, s-maxage=30, stale-while-revalidate=15',
  quiz_collections: 'public, s-maxage=30, stale-while-revalidate=15',
  quiz_collection_items: 'public, s-maxage=30, stale-while-revalidate=15',
  preset_messages: 'public, s-maxage=300, stale-while-revalidate=60',
  donations: 'public, s-maxage=60, stale-while-revalidate=30',
  quiz_ratings: 'public, s-maxage=60, stale-while-revalidate=30',
  app_reviews: 'public, s-maxage=60, stale-while-revalidate=30',
  profiles_public: 'public, s-maxage=120, stale-while-revalidate=30',
};

export const JSON_COLUMNS = new Set([
  'options',
  'option_images',
  'option_image_prompts',
  'correct_indices',
  'tf_answers',
  'short_answers',
  'match_items',
  'question_types_summary',
  'tags',
]);

export const BOOLEAN_COLUMNS = new Set([
  'is_official',
  'is_archived',
  'is_author_featured',
  'shuffle_questions',
  'shuffle_options',
  'is_active',
  'is_anonymous',
]);

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'apikey, authorization, content-type, x-client-info, prefer, range, accept-profile, x-d1-bypass, x-sync-secret, x-gemini-api-key',
  'Access-Control-Expose-Headers': 'content-range, x-cache, x-data-source, x-tts-provider',
};

export const APP_ADMIN_EMAILS = new Set([
  'duwchao@gmail.com',
  'stu765211004@hnue.edu.vn',
]);

export const USER_JSON_COLUMNS = new Set([
  'streak_freeze_dates',
  'social_links',
  'selected_indices',
  'tf_selected',
  'match_answers',
  'draft_payload',
  'metadata',
  'answers_json',
]);

export const USER_BOOLEAN_COLUMNS = new Set([
  'show_active_status',
  'is_correct',
  'is_mastered',
  'is_read',
]);
