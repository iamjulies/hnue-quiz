import {
  fileToBase64,
  formatBytes,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES,
  MAX_TOTAL_SIZE_BYTES,
  type UploadedFileItem,
} from './quizDraftHelpers';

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
      if (runningCount >= MAX_FILES) {
        throw new Error(`Tối đa chỉ được tải lên ${MAX_FILES} tệp cho mỗi lần tạo đề.`);
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        throw new Error(
          `Tệp "${file.name}" (${formatBytes(file.size)}) vượt quá giới hạn tối đa 8MB/tệp.`,
        );
      }
      if (runningBytes + file.size > MAX_TOTAL_SIZE_BYTES) {
        throw new Error(
          `Tổng dung lượng tệp đính kèm vượt quá giới hạn tối đa 15MB. Hãy xóa bớt tệp cũ trước khi thêm.`,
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
        file.type === 'application/pdf' ||
        file.type.startsWith('image/') ||
        lower.endsWith('.pdf')
      ) {
        const base64 = await fileToBase64(file);
        nextItems.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/pdf',
          kind: 'binary',
          base64,
        });
      } else {
        throw new Error(
          `Tệp "${file.name}" chưa hỗ trợ. Hãy chọn PDF, DOCX, TXT, MD hoặc ảnh chụp đề.`,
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
