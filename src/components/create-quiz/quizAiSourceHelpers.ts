import {
  fileToBase64,
  formatBytes,
  MAX_AUDIO_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES,
  MAX_TOTAL_SIZE_BYTES,
  type UploadedFileItem,
} from './quizDraftHelpers';

const AUDIO_EXT_TO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
};

function resolveAudioMimeType(file: File): string | null {
  const cleanMime = String(file.type || '').split(';')[0].trim().toLowerCase();
  if (cleanMime.startsWith('audio/')) return cleanMime;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return AUDIO_EXT_TO_MIME[ext] ?? null;
}

export async function parseUploadedSourceFiles(params: {
  selectedFiles: File[];
  existingFilesCount: number;
  existingTotalSize: number;
}): Promise<{
  nextItems: UploadedFileItem[];
  finalCount: number;
  errorMessage: string | null;
}> {
  const { selectedFiles, existingFilesCount, existingTotalSize } = params;
  const nextItems: UploadedFileItem[] = [];
  let runningCount = existingFilesCount;
  let runningBytes = existingTotalSize;

  try {
    for (const file of selectedFiles) {
      const audioMime = resolveAudioMimeType(file);
      const isAudio = Boolean(audioMime);
      const perFileLimit = isAudio ? MAX_AUDIO_FILE_SIZE_BYTES : MAX_FILE_SIZE_BYTES;

      if (runningCount >= MAX_FILES) {
        throw new Error(`Tối đa chỉ được tải lên ${MAX_FILES} tệp cho mỗi lần tạo đề.`);
      }
      if (file.size > perFileLimit) {
        throw new Error(
          `Tệp "${file.name}" (${formatBytes(file.size)}) vượt quá giới hạn tối đa ${isAudio ? '25MB/file audio' : '8MB/tệp'}.`,
        );
      }
      if (runningBytes + file.size > MAX_TOTAL_SIZE_BYTES) {
        throw new Error(
          `Tổng dung lượng tệp đính kèm vượt quá giới hạn tối đa 25MB. Hãy xóa bớt tệp cũ trước khi thêm.`,
        );
      }

      const lower = file.name.toLowerCase();
      const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        const text = await file.text();
        nextItems.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: 'text/plain',
          kind: 'text',
          extractedText: text,
        });
      } else if (lower.endsWith('.docx')) {
        const arrayBuf = await file.arrayBuffer();
        const mammoth = (await import('mammoth')).default;
        const res = await mammoth.extractRawText({ arrayBuffer: arrayBuf });
        nextItems.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          kind: 'text',
          extractedText: res.value,
        });
      } else if (
        isAudio ||
        file.type === 'application/pdf' ||
        file.type.startsWith('image/') ||
        lower.endsWith('.pdf')
      ) {
        const base64 = await fileToBase64(file);
        nextItems.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: audioMime || file.type || 'application/pdf',
          kind: 'binary',
          base64,
        });
      } else {
        throw new Error(
          `Tệp "${file.name}" chưa hỗ trợ. Hãy chọn PDF, DOCX, TXT, MD, ảnh hoặc audio (.mp3, .wav, .m4a, .ogg, .webm).`,
        );
      }

      runningCount += 1;
      runningBytes += file.size;
    }

    return { nextItems, finalCount: runningCount, errorMessage: null };
  } catch (err) {
    return {
      nextItems,
      finalCount: runningCount,
      errorMessage: err instanceof Error ? err.message : 'Không đọc được tệp.',
    };
  }
}
