import type { StudyNote, VideoStudyNoteMeta } from '../types/database';

const VIDEO_MARKER_RE = /^\s*<!--\s*HNUE_VIDEO:(\{[\s\S]*?\})\s*-->\s*/i;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

export const STUDY_NOTES_CACHE_KEY = 'notes:list';

export interface ParsedVideoStudyNote {
  isVideo: boolean;
  youtubeId: string;
  youtubeUrl: string;
  channelName: string;
  cleanMarkdown: string;
}

/**
 * Extracts a YouTube video ID from standard watch, youtu.be, shorts, embed, or live URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  const input = rawUrl.trim();
  if (!input) return null;

  if (VIDEO_ID_RE.test(input) && !input.includes('.') && !input.includes('/')) {
    return input;
  }

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  let candidate = '';

  if (host === 'youtu.be') {
    candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch' || parsed.pathname === '/') {
      candidate = parsed.searchParams.get('v') ?? '';
    } else if (
      parts[0] === 'shorts' ||
      parts[0] === 'embed' ||
      parts[0] === 'live' ||
      parts[0] === 'v'
    ) {
      candidate = parts[1] ?? '';
    }
  } else {
    return null;
  }

  const clean = candidate.trim();
  return VIDEO_ID_RE.test(clean) ? clean : null;
}

export function getYouTubeThumbnailUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;
}

export function getYouTubeEmbedUrl(youtubeId: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?rel=0`;
}

export function parseVideoStudyNote(
  noteOrContent?: string | Partial<StudyNote> | null,
): ParsedVideoStudyNote {
  if (!noteOrContent) {
    return {
      isVideo: false,
      youtubeId: '',
      youtubeUrl: '',
      channelName: '',
      cleanMarkdown: '',
    };
  }

  const contentStr =
    typeof noteOrContent === 'string' ? noteOrContent : noteOrContent.content ?? '';
  const catalogMeta =
    typeof noteOrContent === 'string' ? null : noteOrContent.video_meta ?? null;
  const catalogIsVideo =
    typeof noteOrContent === 'string' ? undefined : noteOrContent.is_video;

  if (contentStr) {
    const match = contentStr.match(VIDEO_MARKER_RE);
    if (match) {
      try {
        const parsed = JSON.parse(match[1]) as Partial<VideoStudyNoteMeta>;
        const rawId = String(parsed.youtubeId ?? '').trim();
        const resolvedId =
          (VIDEO_ID_RE.test(rawId) ? rawId : null) ||
          (parsed.url ? extractYouTubeVideoId(String(parsed.url)) : null);
        if (resolvedId) {
          const cleanMarkdown = contentStr.slice(match[0].length).replace(/^\n+/, '').trim();
          const url = String(parsed.url ?? '').trim() || `https://www.youtube.com/watch?v=${resolvedId}`;
          const channelName = String(parsed.channel ?? '').trim();
          return {
            isVideo: true,
            youtubeId: resolvedId,
            youtubeUrl: url,
            channelName,
            cleanMarkdown,
          };
        }
      } catch {
        // fall through to catalogMeta check
      }
    }
  }

  if (catalogMeta?.youtubeId && VIDEO_ID_RE.test(catalogMeta.youtubeId)) {
    const cleanId = catalogMeta.youtubeId.trim();
    return {
      isVideo: true,
      youtubeId: cleanId,
      youtubeUrl:
        String(catalogMeta.url ?? '').trim() || `https://www.youtube.com/watch?v=${cleanId}`,
      channelName: String(catalogMeta.channel ?? '').trim(),
      cleanMarkdown: contentStr.replace(VIDEO_MARKER_RE, '').trim(),
    };
  }

  if (catalogIsVideo === true) {
    return {
      isVideo: true,
      youtubeId: '',
      youtubeUrl: '',
      channelName: '',
      cleanMarkdown: contentStr.replace(VIDEO_MARKER_RE, '').trim(),
    };
  }

  return {
    isVideo: false,
    youtubeId: '',
    youtubeUrl: '',
    channelName: '',
    cleanMarkdown: contentStr,
  };
}

export function composeVideoStudyNoteContent(params: {
  youtubeId: string;
  url?: string;
  channelName?: string;
  notesMarkdown?: string;
}): string {
  const cleanId = params.youtubeId.trim();
  const cleanUrl = (params.url || '').trim() || `https://www.youtube.com/watch?v=${cleanId}`;
  const cleanChannel = (params.channelName || '').trim();
  const cleanNotes = (params.notesMarkdown || '').trim();

  const meta: VideoStudyNoteMeta = {
    youtubeId: cleanId,
    url: cleanUrl,
    ...(cleanChannel ? { channel: cleanChannel } : {}),
  };

  const marker = `<!--HNUE_VIDEO:${JSON.stringify(meta)}-->`;
  return cleanNotes ? `${marker}\n\n${cleanNotes}` : marker;
}
