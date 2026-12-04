import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Save,
  User,
  X,
  CheckCircle2,
  ExternalLink,
  AlertTriangle,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  getPersonalGeminiKey,
  isLikelyValidGeminiKey,
  sanitizeApiKey,
  setPersonalGeminiKey,
} from '../lib/ai';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { resizeImageToDataUrl, UserAvatar } from './UserAvatar';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { user, profile, refreshProfile } = useAuth();
  const [apiKey, setApiKey] = useState('');
  const [fullName, setFullName] = useState('');
  const [school, setSchool] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setApiKey(getPersonalGeminiKey());
      setFullName(profile?.full_name || '');
      setSchool(profile?.school || '');
      setStudentClass(profile?.student_class || '');
      setBio(profile?.bio || '');
      setAvatarUrl(profile?.avatar_url || '');
      setAvatarError(null);
      setMessage(null);
    }
  }, [open, profile]);

  if (!open) return null;

  const cleanedKey = sanitizeApiKey(apiKey);
  const keyFormatWarning =
    cleanedKey.length > 0 && !cleanedKey.startsWith('AIza')
      ? 'Gemini API Key chuẩn từ Google AI Studio luôn bắt đầu bằng "AIza...". Hãy kiểm tra lại xem bạn có dán nhầm chuỗi khác không.'
      : cleanedKey.length > 0 && !isLikelyValidGeminiKey(cleanedKey)
        ? 'API Key có vẻ hơi ngắn hoặc chứa ký tự lạ. Hãy kiểm tra lại trước khi tạo đề.'
        : '';

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const compressed = await resizeImageToDataUrl(file);
      setAvatarUrl(compressed);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Không thể xử lý ảnh đại diện.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      setPersonalGeminiKey(cleanedKey);
      setApiKey(cleanedKey);
      if (user) {
        const { error } = await supabase
          .from('profiles')
          .upsert(
            {
              id: user.id,
              full_name: fullName.trim() || user.email?.split('@')[0] || 'Thành viên',
              school: school.trim(),
              student_class: studentClass.trim(),
              bio: bio.trim(),
              avatar_url: avatarUrl.trim(),
            },
            { onConflict: 'id' },
          );
        if (error) throw error;
        await refreshProfile();
      }
      setMessage('Đã lưu cài đặt thành công!');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Có lỗi khi lưu cài đặt.');
    } finally {
      setSaving(false);
    }
  };

  const previewName = fullName.trim() || user?.email?.split('@')[0] || 'Thành viên';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Hồ sơ cá nhân & Gemini API Key
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          {user && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <User className="h-4 w-4 text-indigo-500" />
                Hồ sơ cá nhân & Ảnh đại diện
              </div>

              {/* Avatar Controls */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
                <UserAvatar src={avatarUrl} name={previewName} size="lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950">
                      <Upload className="h-3.5 w-3.5" />
                      {avatarBusy ? 'Đang nén ảnh...' : 'Tải ảnh từ máy'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </label>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarUrl('');
                          setAvatarError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa avatar
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={avatarUrl.startsWith('data:image/') ? '' : avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder={
                      avatarUrl.startsWith('data:image/')
                        ? 'Đã nạp ảnh nén từ máy (dán URL mới để thay thế)'
                        : 'Hoặc dán link ảnh URL (https://...)'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                  {avatarError && (
                    <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      {avatarError}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Họ và tên hiển thị
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="VD: Nguyễn Minh Anh"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Trường / Đơn vị (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={school}
                    onChange={(e) => setSchool(e.target.value)}
                    placeholder="VD: ĐH Sư phạm Hà Nội"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Lớp / Ngành học (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="VD: K73A - Sư phạm Hóa"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Giới thiệu ngắn (tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Mục tiêu ôn thi hoặc sở thích học tập..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          <div className="space-y-2.5 rounded-xl border border-indigo-200/70 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Gemini API Key cá nhân (Tùy chọn)
              </div>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Lấy key miễn phí <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Web hỗ trợ cả <strong>API Key chung</strong> (trên Supabase) lẫn{' '}
              <strong>Key cá nhân</strong> (chỉ lưu trong trình duyệt của bạn). Hệ thống tự động loại
              bỏ khoảng trắng và dấu ngoặc kép thừa khi dán key.
            </p>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIzaSy... (để trống nếu dùng key chung)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {keyFormatWarning && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{keyFormatWarning}</span>
              </div>
            )}
          </div>

          {message && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving || avatarBusy}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
