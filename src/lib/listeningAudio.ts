import type { DraftQuestion } from '../types/database';
import { transcribeAudioWithPersonalGemini } from './ai/client';
import { cfMedia, cfTts, isCfPrimaryActive } from './cfDataApi';
import { supabase } from './supabase';

export interface ListeningAudioBlockData {
  url: string;
  transcript: string;
  maxPlays: number;
  title?: string;
}

const AUDIO_FENCE_RE = /```audio\s*\r?\n([\s\S]*?)```/i;
const AUDIO_FENCE_GLOBAL_RE = /```audio\s*\r?\n([\s\S]*?)```/gi;
const KNOWN_AUDIO_KEYS = new Set([
  'url',
  'src',
  'audio',
  'transcript',
  'script',
  'maxplays',
  'max_plays',
  'title',
  'label',
]);

export function hasAudioBlockInPassage(passage?: string | null): boolean {
  if (!passage) return false;
  return AUDIO_FENCE_RE.test(passage);
}

export function sanitizeAudioUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '';
}

function normalizeMaxPlays(raw: unknown): number {
  if (raw === 0 || raw === '0' || String(raw || '').trim().toLowerCase() === 'unlimited') {
    return 0;
  }
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 1) {
    return Math.min(10, Math.max(1, Math.round(num)));
  }
  return 2;
}

function unescapeInlineNewlines(text: string): string {
  return text.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').trim();
}

export function parseAudioFenceBlock(rawCode: string): ListeningAudioBlockData | null {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const url = sanitizeAudioUrl(
          typeof parsed.url === 'string'
            ? parsed.url
            : typeof parsed.src === 'string'
              ? parsed.src
              : typeof parsed.audio === 'string'
                ? parsed.audio
                : '',
        );
        const transcript = unescapeInlineNewlines(
          typeof parsed.transcript === 'string'
            ? parsed.transcript
            : typeof parsed.script === 'string'
              ? parsed.script
              : '',
        );
        const title =
          typeof parsed.title === 'string'
            ? parsed.title.trim()
            : typeof parsed.label === 'string'
              ? parsed.label.trim()
              : undefined;
        return {
          url,
          transcript,
          maxPlays: normalizeMaxPlays(parsed.maxPlays ?? parsed.max_plays ?? 2),
          ...(title ? { title } : {}),
        };
      }
    } catch {
      // Fall through to line-by-line key: value parser
    }
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  let url = '';
  let title = '';
  let maxPlays = 2;
  const transcriptLines: string[] = [];
  let readingTranscriptBlock = false;
  let yamlBlockIndent: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const kvMatch = rawLine.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    const keyLower = kvMatch ? kvMatch[1].toLowerCase() : '';

    if (kvMatch && KNOWN_AUDIO_KEYS.has(keyLower)) {
      readingTranscriptBlock = false;
      yamlBlockIndent = null;
      const val = kvMatch[2].trim();

      if (keyLower === 'url' || keyLower === 'src' || keyLower === 'audio') {
        url = sanitizeAudioUrl(val.replace(/^["']|["']$/g, ''));
      } else if (keyLower === 'maxplays' || keyLower === 'max_plays') {
        maxPlays = normalizeMaxPlays(val.replace(/^["']|["']$/g, ''));
      } else if (keyLower === 'title' || keyLower === 'label') {
        title = val.replace(/^["']|["']$/g, '').trim();
      } else if (keyLower === 'transcript' || keyLower === 'script') {
        readingTranscriptBlock = true;
        if (val === '|' || val === '|-' || val === '>' || val === '>-') {
          yamlBlockIndent = null;
        } else if (val) {
          transcriptLines.push(unescapeInlineNewlines(val.replace(/^["']|["']$/g, '')));
        }
      }
      continue;
    }

    if (readingTranscriptBlock) {
      if (yamlBlockIndent === null && rawLine.trim()) {
        const leading = rawLine.match(/^(\s*)/)?.[1]?.length ?? 0;
        yamlBlockIndent = leading;
      }
      const unindented =
        yamlBlockIndent && yamlBlockIndent > 0 && rawLine.startsWith(' '.repeat(yamlBlockIndent))
          ? rawLine.slice(yamlBlockIndent)
          : rawLine.trimStart();
      transcriptLines.push(unescapeInlineNewlines(unindented));
    }
  }

  const transcript = transcriptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!url && !transcript && !title) return null;

  return {
    url,
    transcript,
    maxPlays,
    ...(title ? { title } : {}),
  };
}

export function extractFirstAudioBlockFromPassage(
  passage?: string | null,
): ListeningAudioBlockData | null {
  if (!passage) return null;
  const match = passage.match(AUDIO_FENCE_RE);
  if (!match?.[1]) return null;
  return parseAudioFenceBlock(match[1]);
}

export function composeAudioFenceBlock(data: {
  url?: string | null;
  transcript?: string | null;
  maxPlays?: number;
  title?: string | null;
}): string {
  const cleanUrl = sanitizeAudioUrl(data.url);
  const cleanTitle = String(data.title || '').replace(/\r?\n/g, ' ').trim();
  const maxPlays = normalizeMaxPlays(data.maxPlays ?? 2);
  const cleanTranscript = String(data.transcript || '').replace(/\r\n/g, '\n').trim();

  const lines: string[] = ['```audio', `url: ${cleanUrl}`];
  if (cleanTitle) {
    lines.push(`title: ${cleanTitle}`);
  }
  lines.push(`maxPlays: ${maxPlays}`);

  if (cleanTranscript) {
    if (cleanTranscript.includes('\n')) {
      lines.push('transcript: |');
      for (const line of cleanTranscript.split('\n')) {
        lines.push(`  ${line}`);
      }
    } else {
      lines.push(`transcript: ${cleanTranscript}`);
    }
  } else {
    lines.push('transcript: ');
  }

  lines.push('```');
  return lines.join('\n');
}

export function insertOrReplaceAudioBlockInPassage(
  existingPassage: string | undefined | null,
  nextAudioBlock: string,
): string {
  const raw = String(existingPassage || '').trim();
  if (!raw) return nextAudioBlock;
  if (AUDIO_FENCE_RE.test(raw)) {
    return raw.replace(AUDIO_FENCE_RE, nextAudioBlock).trim();
  }
  return `${nextAudioBlock}\n\n${raw}`;
}

export function removeAudioBlockFromPassage(
  existingPassage: string | undefined | null,
): string {
  const raw = String(existingPassage || '').trim();
  if (!raw) return '';
  return raw.replace(AUDIO_FENCE_GLOBAL_RE, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function stripAudioBlocksForPrint(passage?: string | null): string {
  if (!passage) return '';
  return passage.replace(AUDIO_FENCE_GLOBAL_RE, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function replaceAudioBlocksForPrint(passage?: string | null): string {
  if (!passage) return '';
  return passage.replace(AUDIO_FENCE_GLOBAL_RE, (_full, inner: string) => {
    const parsed = parseAudioFenceBlock(inner);
    const titlePart = parsed?.title ? `: ${parsed.title}` : '';
    const playsPart =
      parsed && parsed.maxPlays > 0 ? ` *(tối đa ${parsed.maxPlays} lượt nghe)*` : '';
    return `> 🎧 **Bài nghe Listening${titlePart}**${playsPart} — Thí sinh nghe file âm thanh trên hệ thống để trả lời câu hỏi.`;
  });
}

export function getContiguousPassageBounds(
  questions: DraftQuestion[],
  targetIdx: number,
): { startIdx: number; endIdx: number } {
  const targetPassage = questions[targetIdx]?.passage?.trim() || '';
  if (!targetPassage) {
    return { startIdx: targetIdx, endIdx: targetIdx };
  }
  let startIdx = targetIdx;
  while (startIdx > 0 && (questions[startIdx - 1]?.passage?.trim() || '') === targetPassage) {
    startIdx -= 1;
  }
  let endIdx = targetIdx;
  while (
    endIdx + 1 < questions.length &&
    (questions[endIdx + 1]?.passage?.trim() || '') === targetPassage
  ) {
    endIdx += 1;
  }
  return { startIdx, endIdx };
}

export interface PendingListeningPassageGroup {
  rawPassage: string;
  block: ListeningAudioBlockData;
  questionIndices: number[];
}

export function findPendingListeningGroups(
  questions: DraftQuestion[],
): PendingListeningPassageGroup[] {
  const groupsByPassage = new Map<string, PendingListeningPassageGroup>();

  questions.forEach((q, idx) => {
    const rawPassage = q.passage?.trim() || '';
    if (!rawPassage) return;
    const block = extractFirstAudioBlockFromPassage(rawPassage);
    if (!block || block.url || !block.transcript.trim()) return;

    const existing = groupsByPassage.get(rawPassage);
    if (existing) {
      existing.questionIndices.push(idx);
    } else {
      groupsByPassage.set(rawPassage, {
        rawPassage,
        block,
        questionIndices: [idx],
      });
    }
  });

  return Array.from(groupsByPassage.values());
}

const MAX_AUDIO_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_AUDIO_EXT_SET = new Set(['mp3', 'wav', 'ogg', 'm4a', 'webm']);

export async function uploadListeningAudioFile(
  file: File,
  userId?: string,
): Promise<string> {
  if (!userId) {
    throw new Error('Vui lòng đăng nhập để tải file âm thanh lên.');
  }
  const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const isAudioMime = Boolean(file.type && file.type.startsWith('audio/'));
  if (!isAudioMime && !ALLOWED_AUDIO_EXT_SET.has(ext)) {
    throw new Error('Chỉ hỗ trợ file âm thanh (.mp3, .wav, .m4a, .ogg, .webm).');
  }
  if (file.size === 0) {
    throw new Error('File âm thanh rỗng.');
  }
  if (file.size > MAX_AUDIO_UPLOAD_BYTES) {
    throw new Error('File âm thanh quá lớn (tối đa 25MB).');
  }

  const finalExt = ALLOWED_AUDIO_EXT_SET.has(ext) ? ext : 'mp3';

  if (isCfPrimaryActive()) {
    const uploaded = await cfMedia.upload({
      bucket: 'listening-audio',
      blob: file,
      ext: finalExt,
      name: file.name,
    });
    if (!uploaded.publicUrl) {
      throw new Error('Không nhận được URL audio sau khi tải lên R2.');
    }
    return uploaded.publicUrl;
  }

  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const path = `listening-audio/${userId}/${Date.now()}-${randomSuffix}.${finalExt}`;
  const { error } = await supabase.storage.from('question-images').upload(path, file, {
    contentType: file.type || 'audio/mpeg',
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) {
    throw new Error(`Không thể tải file âm thanh lên: ${error.message}`);
  }
  const { data } = supabase.storage.from('question-images').getPublicUrl(path);
  return data.publicUrl;
}

export async function generateListeningAudioWithAzure(params: {
  script: string;
  accent?: 'en-US' | 'en-GB' | 'vi-VN';
  rate?: string | number;
  voice?: string;
  title?: string;
}) {
  return await cfTts.generateListeningAudio(params);
}

export async function transcribeListeningAudioWithAI(params: {
  file?: File | null;
  audioUrl?: string;
  preferredModel?: string;
}): Promise<{ transcript: string; model: string }> {
  let blob: Blob | null = params.file ?? null;
  let fileName = params.file?.name || 'listening.mp3';

  if (!blob) {
    const url = (params.audioUrl || '').trim();
    if (!url) {
      throw new Error('Hãy chọn file âm thanh hoặc nhập URL audio trước khi chép Transcript.');
    }
    let res: Response;
    try {
      res = await fetch(url);
    } catch {
      throw new Error(
        'Không thể tải trực tiếp file audio từ URL (CORS hoặc lỗi mạng). Hãy chọn tải file từ máy để AI chép Transcript.',
      );
    }
    if (!res.ok) {
      throw new Error(`Không tải được audio từ URL (HTTP ${res.status}).`);
    }
    blob = await res.blob();
    const tail = url.split('?')[0].split('/').pop();
    if (tail) fileName = tail;
  }

  return await transcribeAudioWithPersonalGemini({
    blob,
    fileName,
    preferredModel: params.preferredModel,
  });
}
