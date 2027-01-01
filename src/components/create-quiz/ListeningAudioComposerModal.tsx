import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Headphones,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  composeAudioFenceBlock,
  extractFirstAudioBlockFromPassage,
  generateListeningAudioWithAzure,
  insertOrReplaceAudioBlockInPassage,
  removeAudioBlockFromPassage,
  transcribeListeningAudioWithAI,
  uploadListeningAudioFile,
} from '../../lib/listeningAudio';

interface ListeningAudioComposerModalProps {
  open: boolean;
  questionIndex: number;
  totalQuestions: number;
  groupStartIndex: number;
  groupEndIndex: number;
  initialPassage: string;
  userId?: string;
  onClose: () => void;
  onApply: (nextPassage: string, applyStartIdx: number, applyEndIdx: number) => void;
}

const SAMPLE_DIALOGUE_SCRIPT = `Man: Excuse me, could you tell me when the library closes today?
Woman: It usually stays open until nine, but today is Friday so we close at six.
Man: Oh, I see. Thank you for letting me know!`;

export const ListeningAudioComposerModal: React.FC<ListeningAudioComposerModalProps> = ({
  open,
  questionIndex,
  totalQuestions,
  groupStartIndex,
  groupEndIndex,
  initialPassage,
  userId,
  onClose,
  onApply,
}) => {
  const [sourceTab, setSourceTab] = useState<'azure' | 'upload'>('azure');
  const [title, setTitle] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [transcript, setTranscript] = useState('');
  const [maxPlays, setMaxPlays] = useState<number>(2);
  const [accent, setAccent] = useState<'en-US' | 'en-GB' | 'vi-VN'>('en-GB');
  const [rate, setRate] = useState<'-15%' | '+0%' | '+15%'>('+0%');
  const [rangeStart, setRangeStart] = useState<number>(questionIndex + 1);
  const [rangeEnd, setRangeEnd] = useState<number>(questionIndex + 1);
  const [generating, setGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [selectedAudioFile, setSelectedAudioFile] = useState<File | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasExistingAudioBlock, setHasExistingAudioBlock] = useState(false);

  useEffect(() => {
    if (!open) return;
    const parsed = extractFirstAudioBlockFromPassage(initialPassage);
    setHasExistingAudioBlock(Boolean(parsed));
    setTitle(parsed?.title || '');
    setAudioUrl(parsed?.url || '');
    setTranscript(parsed?.transcript || '');
    setMaxPlays(parsed?.maxPlays ?? 2);
    setSourceTab(parsed?.url && !parsed?.transcript ? 'upload' : 'azure');
    setRangeStart((groupEndIndex > groupStartIndex ? groupStartIndex : questionIndex) + 1);
    setRangeEnd((groupEndIndex > groupStartIndex ? groupEndIndex : questionIndex) + 1);
    setSelectedAudioFile(null);
    setStatusMsg(null);
    setErrorMsg(null);
  }, [open, initialPassage, questionIndex, groupStartIndex, groupEndIndex]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  if (!open) return null;

  const handleGenerateAzureAudio = async () => {
    const cleanScript = transcript.trim();
    if (!cleanScript) {
      setErrorMsg('Hãy nhập hoặc dán kịch bản hội thoại / bài nghe trước khi tạo Audio.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setGenerating(true);
    try {
      const res = await generateListeningAudioWithAzure({
        script: cleanScript,
        accent,
        rate,
      });
      setAudioUrl(res.publicUrl);
      const providerLabel =
        res.provider === 'azure'
          ? 'Azure Neural TTS'
          : res.provider === 'r2'
            ? 'R2 Cache (trùng khớp)'
            : res.provider.toUpperCase();
      setStatusMsg(
        `Đã tạo audio (${providerLabel} • ${res.turnCount} lượt nói${res.multiSpeaker ? ' • đa giọng' : ''}) — sẵn sàng chèn vào Passage.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tạo Audio bằng Azure AI lúc này.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedAudioFile(file);
    setErrorMsg(null);
    setStatusMsg(null);
    setUploading(true);
    try {
      const publicUrl = await uploadListeningAudioFile(file, userId);
      setAudioUrl(publicUrl);
      setStatusMsg(`Đã tải lên "${file.name}" lên R2 CDN (0-egress).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải file âm thanh lên.');
    } finally {
      setUploading(false);
    }
  };

  const handleTranscribeUploadedAudio = async () => {
    if (!selectedAudioFile && !audioUrl.trim()) {
      setErrorMsg('Hãy tải file âm thanh từ máy hoặc dán URL .mp3 trước khi chép Transcript.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setTranscribing(true);
    try {
      const res = await transcribeListeningAudioWithAI({
        file: selectedAudioFile,
        audioUrl: audioUrl.trim(),
      });
      setTranscript(res.transcript);
      setStatusMsg(
        `Đã chép xong Transcript tự động (${res.model}). Hãy kiểm tra nhanh tên người nói trước khi chèn!`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tự động chép Transcript từ audio.',
      );
    } finally {
      setTranscribing(false);
    }
  };

  const handleConfirmApply = () => {
    if (!audioUrl.trim() && !transcript.trim()) {
      setErrorMsg('Vui lòng tạo/tải file .mp3 hoặc nhập Transcript trước khi lưu.');
      return;
    }
    const startIdx = Math.max(
      0,
      Math.min(totalQuestions - 1, Math.min(rangeStart, rangeEnd) - 1),
    );
    const endIdx = Math.max(
      startIdx,
      Math.min(totalQuestions - 1, Math.max(rangeStart, rangeEnd) - 1),
    );
    const block = composeAudioFenceBlock({
      url: audioUrl.trim(),
      transcript: transcript.trim(),
      maxPlays,
      title: title.trim() || undefined,
    });
    const nextPassage = insertOrReplaceAudioBlockInPassage(initialPassage, block);
    onApply(nextPassage, startIdx, endIdx);
    onClose();
  };

  const handleRemoveAudio = () => {
    const startIdx = Math.max(
      0,
      Math.min(totalQuestions - 1, Math.min(rangeStart, rangeEnd) - 1),
    );
    const endIdx = Math.max(
      startIdx,
      Math.min(totalQuestions - 1, Math.max(rangeStart, rangeEnd) - 1),
    );
    const nextPassage = removeAudioBlockFromPassage(initialPassage);
    onApply(nextPassage, startIdx, endIdx);
    onClose();
  };

  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="listening-composer-title"
        className="hnue-liquid-modal flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-600 text-white shadow-xs">
              <Headphones className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2
                id="listening-composer-title"
                className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white"
              >
                Thêm / Sửa Audio Listening (Câu {questionIndex + 1})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Lưu thẳng vào Passage dưới dạng block <code>```audio</code> (0-egress R2 CDN)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Source tabs */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-1 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setSourceTab('azure')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                sourceTab === 'azure'
                  ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              Tạo Audio bằng Azure AI
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('upload')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                sourceTab === 'upload'
                  ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload file .mp3 có sẵn
            </button>
          </div>

          {sourceTab === 'azure' ? (
            <div className="space-y-3 rounded-2xl border border-teal-200/80 bg-teal-50/45 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/20">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Giọng đọc (Accent)
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'en-US', label: '🇺🇸 Anh-Mỹ' },
                        { id: 'en-GB', label: '🇬🇧 Anh-Anh' },
                        { id: 'vi-VN', label: '🇻🇳 Việt' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setAccent(item.id)}
                        className={`rounded-xl border px-2 py-1.5 text-[11px] font-bold transition ${
                          accent === item.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Tốc độ tạo audio
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: '-15%', label: '0.85x Chậm' },
                        { id: '+0%', label: '1.0x Chuẩn' },
                        { id: '+15%', label: '1.15x Nhanh' },
                      ] as const
                    ).map((spd) => (
                      <button
                        key={spd.id}
                        type="button"
                        onClick={() => setRate(spd.id)}
                        className={`rounded-xl border px-2 py-1.5 text-[11px] font-bold transition ${
                          rate === spd.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {spd.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Script hội thoại / bài nghe (dùng <code>Man:</code> / <code>Woman:</code> /{' '}
                    <code>Speaker A:</code> / <code>Speaker B:</code> để tách giọng)
                  </label>
                  <button
                    type="button"
                    onClick={() => setTranscript(SAMPLE_DIALOGUE_SCRIPT)}
                    className="rounded-lg border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-bold text-teal-700 hover:bg-teal-50 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-300"
                  >
                    + Chèn mẫu hội thoại
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={SAMPLE_DIALOGUE_SCRIPT}
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tự chèn khoảng nghỉ 500ms giữa các lượt nói &amp; lưu trùng lặp R2 CDN.
                </span>
                <button
                  type="button"
                  disabled={generating || !transcript.trim()}
                  onClick={() => void handleGenerateAzureAudio()}
                  className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:from-teal-700 hover:to-emerald-700 disabled:opacity-55"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generating ? 'Đang tổng hợp giọng...' : '🎙️ Tạo Audio bằng Azure AI'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    Tải file âm thanh có sẵn (.mp3, .wav, .m4a, .ogg, .webm • tối đa 25MB)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    File được lưu trực tiếp lên R2 CDN tốc độ cao. Hỗ trợ AI tự chép Transcript bằng Gemini Key.
                  </p>
                </div>
                <label className="hnue-spring-btn inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-700">
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {uploading ? 'Đang tải lên...' : 'Chọn file audio'}
                  <input
                    type="file"
                    accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/m4a,audio/webm,.mp3,.wav,.m4a,.ogg,.webm"
                    disabled={uploading}
                    onChange={(e) => void handleUploadAudioFile(e)}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  Hoặc dán link Audio trực tiếp (URL .mp3)
                </label>
                <input
                  type="url"
                  value={audioUrl}
                  onChange={(e) => {
                    setAudioUrl(e.target.value);
                    setSelectedAudioFile(null);
                  }}
                  placeholder="https://cdn.iamjulies.id.vn/audio/listening/..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    Transcript đối chiếu (tùy chọn — mở sau khi nộp bài / chế độ Ôn tập)
                  </label>
                  <button
                    type="button"
                    disabled={transcribing || uploading || (!selectedAudioFile && !audioUrl.trim())}
                    onClick={() => void handleTranscribeUploadedAudio()}
                    className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-teal-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-xs transition hover:from-indigo-700 hover:to-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {transcribing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {transcribing ? 'Đang nghe & chép...' : '✨ AI chép Transcript tự động'}
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="Nhập transcript bài nghe hoặc bấm '✨ AI chép Transcript tự động'..."
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {/* Audio Preview */}
          {audioUrl.trim() && (
            <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                <span>🎧 Nghe thử file Audio đã gắn</span>
                <span className="max-w-[320px] truncate font-mono opacity-75">{audioUrl}</span>
              </div>
              <audio controls src={audioUrl} className="h-10 w-full" />
            </div>
          )}

          {/* Settings: Title, Max Plays, Apply Range */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white/80 p-3.5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/70">
            <div>
              <label className="mb-1 block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                Nhãn bài nghe (tùy chọn)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Part 3 • Conversation 1"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                Số lần bấm nghe ở chế độ Thi thử (<code>maxPlays</code>)
              </label>
              <div className="grid grid-cols-4 gap-1">
                {[1, 2, 3, 0].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setMaxPlays(num)}
                    className={`rounded-xl border px-2 py-1.5 text-[11px] font-bold transition ${
                      maxPlays === num
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                    }`}
                  >
                    {num === 0 ? '∞' : `${num} lần`}
                  </button>
                ))}
              </div>
            </div>

            {totalQuestions > 1 && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                  Chèn block Audio này vào Passage của nhóm câu:
                </label>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>Từ Câu</span>
                  <input
                    type="number"
                    min={1}
                    max={totalQuestions}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(Number(e.target.value) || 1)}
                    className="w-16 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1 text-center font-bold dark:border-slate-700 dark:bg-slate-950"
                  />
                  <span>đến Câu</span>
                  <input
                    type="number"
                    min={1}
                    max={totalQuestions}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(Number(e.target.value) || 1)}
                    className="w-16 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1 text-center font-bold dark:border-slate-700 dark:bg-slate-950"
                  />
                  {groupEndIndex > groupStartIndex && (
                    <button
                      type="button"
                      onClick={() => {
                        setRangeStart(groupStartIndex + 1);
                        setRangeEnd(groupEndIndex + 1);
                      }}
                      className="rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                    >
                      Nhóm cùng đoạn ({groupStartIndex + 1}–{groupEndIndex + 1})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {statusMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div>
            {hasExistingAudioBlock && (
              <button
                type="button"
                onClick={handleRemoveAudio}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Gỡ Audio
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleConfirmApply}
              className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-teal-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Chèn vào Passage
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
