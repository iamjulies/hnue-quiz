import { PUBLIC_CACHE_URL } from './supabase';

/**
 * Helpers for Web Speech API, Edge Neural TTS (Cloudflare Worker), and Gemini TTS on study notes.
 */

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Converts Markdown + LaTeX/mhchem study notes into natural spoken text.
 */
export function markdownToSpeakableText(
  markdown: string,
  language: 'vi' | 'en' = 'vi',
): string {
  if (!markdown) return '';
  const isEn = language === 'en';
  let text = markdown.replace(/\r\n/g, '\n');

  // 1. Replace diagram/code fenced blocks (both 4-backtick wrappers and 3-backtick blocks)
  text = text.replace(/```(?:mermaid|chart)\b[\s\S]*?```/gi, isEn ? ' See the diagram. ' : ' Xem sơ đồ minh họa. ');
  text = text.replace(/```(?:svg|smiles)\b[\s\S]*?```/gi, isEn ? ' See the illustration. ' : ' Xem hình vẽ minh họa. ');
  text = text.replace(/```[\s\S]*?```/g, ' ');

  // 2. Links and images
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
    alt ? ` ${alt} ` : isEn ? ' See the illustration. ' : ' Xem hình vẽ minh họa. ',
  );
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 3. Remove table separator rows and pipe delimiters
  text = text.replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ');
  text = text.replace(/\|/g, ', ');

  // 4. Clean LaTeX & Chemistry expressions
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  text = text.replace(/\$([^$\n]+?)\$/g, ' $1 ');
  text = text.replace(/\\ce\{([^}]*)\}/g, '$1');
  text = text.replace(/\\text\{([^}]*)\}/g, '$1');
  text = text.replace(/\\mathrm\{([^}]*)\}/g, '$1');
  text = text.replace(/\\mathbf\{([^}]*)\}/g, '$1');
  text = text.replace(
    /\\frac\{([^{}]+)\}\{([^{}]+)\}/g,
    isEn ? '$1 over $2' : '$1 phần $2',
  );
  text = text.replace(
    /\\sqrt\{([^{}]+)\}/g,
    isEn ? 'square root of $1' : 'căn bậc hai của $1',
  );

  // Common LaTeX arrows & operators
  const replacements: Array<[RegExp, string]> = [
    [/\\rightleftharpoons|\\leftrightarrow/g, isEn ? ' reversible ' : ' thuận nghịch '],
    [/\\rightarrow|\\longrightarrow|\\to\b/g, isEn ? ' yields ' : ' suy ra '],
    [/\\Rightarrow|\\implies/g, isEn ? ' implies ' : ' suy ra '],
    [/\\approx/g, isEn ? ' approximately ' : ' xấp xỉ '],
    [/\\leq|\\le\b/g, isEn ? ' less than or equal to ' : ' nhỏ hơn hoặc bằng '],
    [/\\geq|\\ge\b/g, isEn ? ' greater than or equal to ' : ' lớn hơn hoặc bằng '],
    [/\\neq|\\ne\b/g, isEn ? ' not equal to ' : ' khác '],
    [/\\times|\\cdot/g, isEn ? ' times ' : ' nhân '],
    [/\\pm/g, isEn ? ' plus or minus ' : ' cộng trừ '],
    [/\\infty/g, isEn ? ' infinity ' : ' vô cùng '],
    [/\^\{\\circ\}|\\circ/g, isEn ? ' degrees ' : ' độ '],
    [/\\Delta\b/g, ' delta '],
    [/\\alpha\b/g, ' alpha '],
    [/\\beta\b/g, ' beta '],
    [/\\gamma\b/g, ' gamma '],
    [/\\lambda\b/g, ' lambda '],
    [/\\sigma\b/g, ' sigma '],
    [/\\pi\b/g, ' pi '],
    [/\\mu\b/g, ' muy '],
    [/\\theta\b/g, ' theta '],
  ];
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  // Strip any remaining LaTeX commands & braces so TTS never says "backslash"
  text = text.replace(/\\[a-zA-Z]+/g, ' ');
  text = text.replace(/[\\{}]/g, ' ');

  // 5. Strip Markdown formatting
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/^\s*\d+\.\s+/gm, '');
  text = text.replace(/[*_~`]+/g, '');
  text = text.replace(/<[^>]+>/g, ' ');

  // 6. Collapse whitespace while preserving line breaks as sentence pauses
  text = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('. ');

  return text
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Splits clean spoken text into ~180-240 char chunks for reliable cross-browser Web Speech playback.
 */
export function splitSpeechChunks(text: string, maxLen = 220): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const rawSentences = cleaned.split(/(?<=[.!?;])\s+/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const sentence of rawSentences) {
    const s = sentence.trim();
    if (!s) continue;

    if (s.length > maxLen) {
      pushCurrent();
      // Split long sentence by comma or word boundary
      const subParts = s.split(/(?<=,)\s+/);
      let sub = '';
      for (const part of subParts) {
        if (part.length > maxLen) {
          if (sub.trim()) {
            chunks.push(sub.trim());
            sub = '';
          }
          const words = part.split(/\s+/);
          let wordBuf = '';
          for (const w of words) {
            if ((wordBuf + ' ' + w).trim().length > maxLen && wordBuf) {
              chunks.push(wordBuf.trim());
              wordBuf = w;
            } else {
              wordBuf = wordBuf ? `${wordBuf} ${w}` : w;
            }
          }
          if (wordBuf.trim()) chunks.push(wordBuf.trim());
        } else if ((sub + ' ' + part).trim().length > maxLen && sub) {
          chunks.push(sub.trim());
          sub = part;
        } else {
          sub = sub ? `${sub} ${part}` : part;
        }
      }
      if (sub.trim()) chunks.push(sub.trim());
      continue;
    }

    if ((current + ' ' + s).trim().length > maxLen && current) {
      pushCurrent();
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }

  pushCurrent();
  return chunks;
}

function scoreVoice(voice: SpeechSynthesisVoice, language: 'vi' | 'en'): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  // Priority 1: Natural / Neural / Online / Edge Vietnamese voices
  if (/(natural|hoaimy|namminh|online|neural)/.test(name)) {
    score += 1000;
  }
  // Priority 2: Google / Apple high-quality voices
  if (/(google|linh|siri|samantha|ava|allison|daniel|karen)/.test(name)) {
    score += 500;
  }

  // Locale precision
  if (language === 'vi') {
    if (lang === 'vi-vn') score += 50;
    else if (lang.startsWith('vi')) score += 20;
  } else {
    if (lang === 'en-us') score += 50;
    else if (lang === 'en-gb') score += 40;
    else if (lang.startsWith('en')) score += 20;
  }

  return score;
}

export function getVoicesForLanguage(
  voices: SpeechSynthesisVoice[],
  language: 'vi' | 'en' = 'vi',
): SpeechSynthesisVoice[] {
  if (!voices || voices.length === 0) return [];
  const prefix = language === 'en' ? 'en' : 'vi';
  return voices
    .filter((v) => v.lang.toLowerCase().startsWith(prefix))
    .slice()
    .sort((a, b) => scoreVoice(b, language) - scoreVoice(a, language));
}

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  language: 'vi' | 'en' = 'vi',
  preferredVoiceUri?: string | null,
): SpeechSynthesisVoice | null {
  const langVoices = getVoicesForLanguage(voices, language);
  if (preferredVoiceUri) {
    const matched = langVoices.find((v) => v.voiceURI === preferredVoiceUri);
    if (matched) return matched;
  }
  return langVoices[0] ?? null;
}

export function formatVoiceDisplayName(voice: SpeechSynthesisVoice): string {
  return voice.name
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s*-\s*(Vietnamese|English).*$/i, '')
    .replace(/\s+Online\s*\(Natural\)/i, ' (Natural)')
    .trim();
}

export function isHighQualityBrowserVoice(voice: SpeechSynthesisVoice | null): boolean {
  if (!voice) return false;
  return /(natural|hoaimy|namminh|online|neural|google|linh|siri|samantha|ava|allison)/i.test(
    voice.name,
  );
}

export const GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';

export interface EdgeTtsVoiceOption {
  id: string;
  voiceName: string;
  lang: 'vi' | 'en';
  label: string;
}

export const EDGE_TTS_VOICES: EdgeTtsVoiceOption[] = [
  {
    id: 'edge:vi-VN-HoaiMyNeural',
    voiceName: 'vi-VN-HoaiMyNeural',
    lang: 'vi',
    label: '🎙️ AI Hoài My (Nữ - Miễn phí)',
  },
  {
    id: 'edge:vi-VN-NamMinhNeural',
    voiceName: 'vi-VN-NamMinhNeural',
    lang: 'vi',
    label: '🎙️ AI Nam Minh (Nam - Miễn phí)',
  },
  {
    id: 'edge:en-US-JennyNeural',
    voiceName: 'en-US-JennyNeural',
    lang: 'en',
    label: '🎙️ AI Jenny (Female - Free)',
  },
  {
    id: 'edge:en-US-GuyNeural',
    voiceName: 'en-US-GuyNeural',
    lang: 'en',
    label: '🎙️ AI Guy (Male - Free)',
  },
];

export function isEdgeVoiceId(id?: string | null): boolean {
  return Boolean(id && id.startsWith('edge:'));
}

export function getEdgeVoicesForLanguage(language: 'vi' | 'en' = 'vi'): EdgeTtsVoiceOption[] {
  return EDGE_TTS_VOICES.filter((v) => v.lang === language);
}

export function extractEdgeVoiceName(
  id?: string | null,
  language: 'vi' | 'en' = 'vi',
): string {
  const fallback = language === 'en' ? 'en-US-JennyNeural' : 'vi-VN-HoaiMyNeural';
  if (!id || !id.startsWith('edge:')) return fallback;
  return id.slice('edge:'.length) || fallback;
}

export interface GeminiTtsVoiceOption {
  id: string;
  voiceName: string;
  label: string;
}

export const GEMINI_TTS_VOICES: GeminiTtsVoiceOption[] = [
  { id: 'gemini:Kore', voiceName: 'Kore', label: '✨ AI Gemini (Nữ - Kore)' },
  { id: 'gemini:Aoede', voiceName: 'Aoede', label: '✨ AI Gemini (Nữ - Aoede)' },
  { id: 'gemini:Puck', voiceName: 'Puck', label: '✨ AI Gemini (Nam - Puck)' },
  { id: 'gemini:Charon', voiceName: 'Charon', label: '✨ AI Gemini (Nam - Charon)' },
];

export function isGeminiVoiceId(id?: string | null): boolean {
  return Boolean(id && id.startsWith('gemini:'));
}

export function extractGeminiVoiceName(id?: string | null): string {
  if (!id || !id.startsWith('gemini:')) return 'Kore';
  return id.slice('gemini:'.length) || 'Kore';
}

export function isGeminiQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /(429|quota|resource_exhausted|rate[\s_-]*limit|exceeded your current quota)/i.test(msg);
}

export const EDGE_TTS_MAX_CHUNK_CHARS = 750;
export const GEMINI_TTS_MAX_CHUNK_CHARS = 3500;
export const BROWSER_TTS_MAX_CHUNK_CHARS = 220;

export async function fetchEdgeTtsAudioUrl(params: {
  text: string;
  voiceName: string;
  rate?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const url = `${PUBLIC_CACHE_URL}/tts`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      text: params.text,
      voice: params.voiceName,
      ...(params.rate ? { rate: params.rate } : {}),
    }),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok) {
    let detail = '';
    try {
      const rawText = await res.text();
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as { error?: string; message?: string };
          detail = (parsed?.error || parsed?.message || rawText).trim();
        } catch {
          detail = rawText.trim();
        }
      }
    } catch {
      // ignore body read failure
    }
    const err = new Error(
      detail ? detail.slice(0, 180) : `Edge TTS lỗi (HTTP ${res.status}).`,
    );
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }

  if (contentType && !contentType.startsWith('audio/')) {
    let detail = '';
    try {
      const rawText = await res.text();
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as { error?: string; message?: string };
          detail = (parsed?.error || parsed?.message || '').trim();
        } catch {
          detail = rawText.slice(0, 120).trim();
        }
      }
    } catch {
      // ignore
    }
    throw new Error(
      detail || `Edge TTS trả về định dạng không hợp lệ (${contentType}).`,
    );
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Giọng AI miễn phí không trả về dữ liệu âm thanh.');
  }
  const typedBlob =
    blob.type && blob.type.startsWith('audio/')
      ? blob
      : new Blob([blob], { type: 'audio/mpeg' });
  return URL.createObjectURL(typedBlob);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function pcmToWavBlobUrl(pcmBytes: Uint8Array, sampleRate = 24000, numChannels = 1): string {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(pcmBytes);
  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

/**
 * Generates spoken audio via Gemini 2.5 Flash Preview TTS and returns an Object URL
 * ready for HTMLAudioElement playback (supports playbackRate, pause, resume).
 */
export async function fetchGeminiTtsAudioUrl(params: {
  apiKey: string;
  text: string;
  voiceName: string;
  signal?: AbortSignal;
}): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      contents: [{ parts: [{ text: params.text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName,
            },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    let errMsg = `Gemini TTS lỗi (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        errMsg = errJson.error.message;
      }
    } catch {
      // ignore parse error
    }
    const err = new Error(errMsg);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
        }>;
      };
    }>;
  };

  const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!inline?.data) {
    throw new Error('Gemini TTS không trả về dữ liệu âm thanh.');
  }

  const bytes = base64ToUint8Array(inline.data);
  const mime = (inline.mimeType || '').toLowerCase();

  if (mime.includes('wav') || mime.includes('mpeg') || mime.includes('mp3') || mime.includes('ogg')) {
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: inline.mimeType });
    return URL.createObjectURL(blob);
  }

  const rateMatch = mime.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
  return pcmToWavBlobUrl(bytes, sampleRate, 1);
}

const NOTE_AUDIO_PROGRESS_KEY = 'hnue-note-audio-progress';
const MAX_SAVED_AUDIO_PROGRESS = 50;

export interface NoteAudioProgress {
  chunkIndex: number;
  totalChunks: number;
  updatedAt: number;
}

function readAudioProgressMap(): Record<string, NoteAudioProgress> {
  try {
    const raw = localStorage.getItem(NOTE_AUDIO_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, NoteAudioProgress>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAudioProgressMap(map: Record<string, NoteAudioProgress>): void {
  try {
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
      .slice(0, MAX_SAVED_AUDIO_PROGRESS);
    localStorage.setItem(NOTE_AUDIO_PROGRESS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadNoteAudioProgress(noteId: string, totalChunks: number): number {
  if (!noteId || totalChunks <= 1) return 0;
  const entry = readAudioProgressMap()[noteId];
  if (!entry || typeof entry.chunkIndex !== 'number') return 0;
  if (entry.chunkIndex > 0 && entry.chunkIndex < totalChunks - 1) {
    return entry.chunkIndex;
  }
  return 0;
}

export function saveNoteAudioProgress(
  noteId: string,
  chunkIndex: number,
  totalChunks: number,
): void {
  if (!noteId || totalChunks <= 1) return;
  const map = readAudioProgressMap();
  if (chunkIndex <= 0 || chunkIndex >= totalChunks) {
    delete map[noteId];
  } else {
    map[noteId] = {
      chunkIndex,
      totalChunks,
      updatedAt: Date.now(),
    };
  }
  writeAudioProgressMap(map);
}

export function clearNoteAudioProgress(noteId: string): void {
  if (!noteId) return;
  const map = readAudioProgressMap();
  if (noteId in map) {
    delete map[noteId];
    writeAudioProgressMap(map);
  }
}
