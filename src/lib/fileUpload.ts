export const MAX_UPLOAD_FILES = 5;
export const MAX_UPLOAD_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8MB / tệp
export const MAX_UPLOAD_TOTAL_SIZE_BYTES = 15 * 1024 * 1024; // 15MB tổng dung lượng
export const EDGE_UPLOAD_BINARY_LIMIT_BYTES = 6 * 1024 * 1024; // ~6MB payload Edge Function chung

export interface UploadedSourceFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'binary' | 'text';
  base64?: string;
  extractedText?: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Validates and reads multi-file study uploads (PDF, DOCX via mammoth, TXT/MD, Images).
 * Returns parsed items along with any validation error encountered mid-batch.
 */
export async function parseUploadedSourceFiles(
  selected: File[],
  existing: UploadedSourceFile[],
): Promise<{ added: UploadedSourceFile[]; error?: string }> {
  const added: UploadedSourceFile[] = [];
  let runningCount = existing.length;
  let runningBytes = existing.reduce((sum, f) => sum + f.size, 0);

  try {
    for (const file of selected) {
      if (runningCount >= MAX_UPLOAD_FILES) {
        throw new Error(`Tối đa chỉ được tải lên ${MAX_UPLOAD_FILES} tệp cho mỗi lần xử lý.`);
      }
      if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
        throw new Error(
          `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn tối đa 8MB/tệp.`,
        );
      }
      if (runningBytes + file.size > MAX_UPLOAD_TOTAL_SIZE_BYTES) {
        throw new Error(
          'Tổng dung lượng tệp đính kèm vượt quá giới hạn tối đa 15MB. Hãy xóa bớt tệp cũ trước khi thêm.',
        );
      }

      const lower = file.name.toLowerCase();
      const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        const text = await file.text();
        added.push({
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
        added.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          kind: 'text',
          extractedText: res.value,
        });
      } else if (
        file.type === 'application/pdf' ||
        file.type.startsWith('image/') ||
        lower.endsWith('.pdf')
      ) {
        const base64 = await fileToBase64(file);
        added.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/pdf',
          kind: 'binary',
          base64,
        });
      } else {
        throw new Error(
          `Tệp "${file.name}" chưa hỗ trợ. Hãy chọn PDF, DOCX, TXT, MD hoặc ảnh chụp tài liệu.`,
        );
      }

      runningCount += 1;
      runningBytes += file.size;
    }

    return { added };
  } catch (err) {
    return {
      added,
      error: err instanceof Error ? err.message : 'Không đọc được tệp tài liệu.',
    };
  }
}
