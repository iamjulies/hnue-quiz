import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ExternalLink,
  Flame,
  Flower2,
  Heart,
  Keyboard,
  KeyRound,
  Leaf,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Move,
  Palette,
  RotateCcw,
  RotateCw,
  Save,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User,
  Volume2,
  Waves,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  isNotifySoundEnabled,
  playNotificationChime,
  setNotifySoundEnabled,
} from '../lib/notifyAlert';
import { TetLanternIcon } from './TetOverlay';
import { playTap, useSfxEnabled } from '../lib/sfx';
import {
  disableWebPush,
  enableWebPush,
  getWebPushStatus,
  type WebPushStatus,
} from '../lib/webPush';
import {
  getPersonalGeminiKey,
  isLikelyValidGeminiKey,
  sanitizeApiKey,
  savePersonalGeminiKeyToCloud,
  setPersonalGeminiKey,
  verifyGeminiApiKey,
} from '../lib/ai';
import { useAuth } from '../lib/auth';
import { invalidateCache } from '../lib/cache';
import { ENGLISH_SCHOOL_NAME, THPT_SCHOOL_NAME } from '../lib/courses';
import { validateDisplayName } from '../lib/profile';
import { useStudyTrack, type StudyTrack } from '../lib/studyTrack';
import { supabase, syncRecordToD1 } from '../lib/supabase';
import { cfProfile, isCfPrimaryActive } from '../lib/cfDataApi';
import {
  SOCIAL_PLATFORMS,
  normalizeSocialLinksMap,
  type SocialPlatform,
} from '../lib/socialLinks';
import { getThemePreviewDots, THEME_DEFINITIONS, useTheme } from '../lib/theme';
import { FacultySelect } from './FacultySelect';
import { LiquidSegmentedTabs } from './LiquidSegmentedTabs';
import { SchoolSelect } from './SchoolSelect';
import {
  AVATAR_PREVIEW_PX,
  clampAvatarOffset,
  exportCroppedAvatarDataUrl,
  loadImageFile,
  renderTransformedAvatarCanvas,
  UserAvatar,
} from './UserAvatar';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

interface AvatarCropSession {
  img: HTMLImageElement;
  objectUrl: string;
  zoom: number;
  rotationDeg: number;
  offsetX: number;
  offsetY: number;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { theme, setTheme, reduceGlass, setReduceGlass } = useTheme();
  const { studyTrack, setStudyTrack } = useStudyTrack();
  const [apiKey, setApiKey] = useState('');
  const [checkingKey, setCheckingKey] = useState(false);
  const [keyVerifyError, setKeyVerifyError] = useState<string | null>(null);
  const [keyVerifySuccess, setKeyVerifySuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fullNameInputRef = useRef<HTMLInputElement | null>(null);
  const apiKeySectionRef = useRef<HTMLDivElement | null>(null);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState<string | null>(null);
  const [school, setSchool] = useState('');
  const [faculty, setFaculty] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [bio, setBio] = useState('');
  const [socialInputs, setSocialInputs] = useState<Partial<Record<SocialPlatform, string>>>({});
  const [socialLinksError, setSocialLinksError] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [cropSession, setCropSession] = useState<AvatarCropSession | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loveLockHint, setLoveLockHint] = useState(false);
  const [notifySound, setNotifySound] = useState<boolean>(() => isNotifySoundEnabled());
  const [sfxEnabled, setSfxEnabled] = useSfxEnabled();
  const [webPushStatus, setWebPushStatus] = useState<WebPushStatus>('disabled');
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [webPushError, setWebPushError] = useState('');
  const [showActiveStatus, setShowActiveStatus] = useState<boolean>(
    () => profile?.show_active_status !== false,
  );

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const closeCropper = () => {
    setCropSession((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  };

  useEffect(() => {
    if (open) {
      setApiKey(getPersonalGeminiKey());
      setCheckingKey(false);
      setKeyVerifyError(null);
      setKeyVerifySuccess(null);
      setSaveError(null);
      setFullName(profile?.full_name || '');
      setFullNameError(null);
      setSchool(profile?.school || '');
      setFaculty(profile?.faculty || '');
      setStudentClass(profile?.student_class || '');
      setBio(profile?.bio || '');
      setSocialInputs({
        facebook: profile?.social_links?.facebook || '',
        instagram: profile?.social_links?.instagram || '',
        tiktok: profile?.social_links?.tiktok || '',
        threads: profile?.social_links?.threads || '',
        github: profile?.social_links?.github || '',
        website: profile?.social_links?.website || '',
      });
      setSocialLinksError(null);
      setAvatarUrl(profile?.avatar_url || '');
      setAvatarError(null);
      setMessage(null);
      setNotifySound(isNotifySoundEnabled());
      setWebPushError('');
      void getWebPushStatus().then(setWebPushStatus);
      setShowActiveStatus(profile?.show_active_status !== false);
    } else {
      closeCropper();
    }
  }, [open, profile]);

  useEffect(() => {
    if (!cropSession || !previewCanvasRef.current) return;
    const ctx = previewCanvasRef.current.getContext('2d');
    if (!ctx) return;
    renderTransformedAvatarCanvas(ctx, AVATAR_PREVIEW_PX, cropSession.img, {
      zoom: cropSession.zoom,
      rotationDeg: cropSession.rotationDeg,
      offsetX: cropSession.offsetX,
      offsetY: cropSession.offsetY,
      previewSize: AVATAR_PREVIEW_PX,
    });
  }, [cropSession]);

  if (!open) return null;

  const cleanedKey = sanitizeApiKey(apiKey);
  const keyFormatWarning =
    cleanedKey.length > 0 && !isLikelyValidGeminiKey(cleanedKey)
      ? 'API Key có vẻ hơi ngắn (< 20 ký tự) hoặc chứa khoảng trắng. Hãy kiểm tra lại trước khi lưu.'
      : '';

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const { img, objectUrl } = await loadImageFile(file);
      setCropSession((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return {
          img,
          objectUrl,
          zoom: 1,
          rotationDeg: 0,
          offsetX: 0,
          offsetY: 0,
        };
      });
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Không thể đọc tệp ảnh đại diện.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const updateCropTransform = (patch: Partial<Pick<AvatarCropSession, 'zoom' | 'rotationDeg' | 'offsetX' | 'offsetY'>>) => {
    setCropSession((prev) => {
      if (!prev) return null;
      const nextZoom = patch.zoom ?? prev.zoom;
      const nextRot = patch.rotationDeg ?? prev.rotationDeg;
      const clamped = clampAvatarOffset(prev.img, {
        zoom: nextZoom,
        rotationDeg: nextRot,
        offsetX: patch.offsetX ?? prev.offsetX,
        offsetY: patch.offsetY ?? prev.offsetY,
        previewSize: AVATAR_PREVIEW_PX,
      });
      return {
        ...prev,
        zoom: nextZoom,
        rotationDeg: nextRot,
        offsetX: clamped.offsetX,
        offsetY: clamped.offsetY,
      };
    });
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cropSession) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      originX: cropSession.offsetX,
      originY: cropSession.offsetY,
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.clientX;
    const dy = e.clientY - drag.clientY;
    updateCropTransform({
      offsetX: drag.originX + dx,
      offsetY: drag.originY + dy,
    });
  };

  const handleCropPointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragOriginRef.current?.pointerId === e.pointerId) {
      dragOriginRef.current = null;
    }
  };

  const handleApplyCrop = () => {
    if (!cropSession) return;
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const dataUrl = exportCroppedAvatarDataUrl(cropSession.img, {
        zoom: cropSession.zoom,
        rotationDeg: cropSession.rotationDeg,
        offsetX: cropSession.offsetX,
        offsetY: cropSession.offsetY,
        previewSize: AVATAR_PREVIEW_PX,
      });
      setAvatarUrl(dataUrl);
      closeCropper();
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Không thể cắt và nén ảnh đại diện.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleVerifyKey = async () => {
    setKeyVerifyError(null);
    setKeyVerifySuccess(null);
    setSaveError(null);
    if (!cleanedKey) {
      setKeyVerifyError('Vui lòng nhập API Key trước khi kiểm tra.');
      return;
    }

    setCheckingKey(true);
    try {
      const verifyRes = await verifyGeminiApiKey(cleanedKey);
      if (verifyRes.valid) {
        setKeyVerifySuccess('✓ API Key hợp lệ và sẵn sàng sử dụng!');
      } else {
        setKeyVerifyError(
          verifyRes.error || 'API Key không hợp lệ, đã hết hạn hoặc chưa được cấp quyền.',
        );
      }
    } finally {
      setCheckingKey(false);
    }
  };

  const handleSave = async (e: React.FormEvent, shouldCloseAfter = false) => {
    e.preventDefault();
    setMessage(null);
    setSaveError(null);
    setFullNameError(null);
    setSocialLinksError(null);
    setKeyVerifyError(null);
    setKeyVerifySuccess(null);

    let normalizedSocialLinks: Record<string, string> = {};
    if (user) {
      const nameErr = validateDisplayName(fullName);
      if (nameErr) {
        setFullNameError(nameErr);
        setSaveError(nameErr);
        fullNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        fullNameInputRef.current?.focus();
        return;
      }

      const socialResult = normalizeSocialLinksMap(socialInputs);
      if (socialResult.error) {
        setSocialLinksError(socialResult.error);
        setSaveError(socialResult.error);
        return;
      }
      normalizedSocialLinks = socialResult.links as Record<string, string>;
    }

    setSaving(true);

    try {
      if (cleanedKey.length > 0) {
        const verifyRes = await verifyGeminiApiKey(cleanedKey);
        if (!verifyRes.valid) {
          const errText =
            verifyRes.error || 'API Key không hợp lệ, đã hết hạn hoặc chưa được cấp quyền.';
          setKeyVerifyError(errText);
          setSaveError(errText);
          apiKeySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }

      setPersonalGeminiKey(cleanedKey);
      setApiKey(cleanedKey);
      if (user) {
        await savePersonalGeminiKeyToCloud(user.id, cleanedKey);
        const profilePayload = {
          full_name: fullName.trim() || user.email?.split('@')[0] || 'Thành viên',
          school: school.trim(),
          faculty: faculty.trim(),
          student_class: studentClass.trim(),
          bio: bio.trim(),
          avatar_url: avatarUrl.trim(),
          show_active_status: showActiveStatus,
          social_links: normalizedSocialLinks,
        };
        if (isCfPrimaryActive()) {
          await cfProfile.update(profilePayload);
        } else {
          const { error } = await supabase
            .from('profiles')
            .upsert(
              {
                id: user.id,
                ...profilePayload,
              },
              { onConflict: 'id' },
            );
          if (error) throw error;
          syncRecordToD1('profiles_public', user.id);
        }
        invalidateCache('leaderboard:');
        invalidateCache('quizzes:');
        invalidateCache('notes:');
        await refreshProfile();
      }
      setMessage('Đã lưu cài đặt thành công!');
      if (shouldCloseAfter) {
        onClose();
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Có lỗi khi lưu cài đặt.');
    } finally {
      setSaving(false);
    }
  };

  const previewName = fullName.trim() || user?.email?.split('@')[0] || 'Thành viên';

  return (
    <div className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4">
      <div
        className={`hnue-liquid-modal flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border shadow-2xl ${
          user ? 'max-w-5xl' : 'max-w-2xl'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-5 py-4 sm:px-6 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Hồ sơ cá nhân &amp; Gemini API Key
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e, false)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
            <div
              className={`grid grid-cols-1 gap-5 ${
                user ? 'lg:grid-cols-2 lg:items-start' : ''
              }`}
            >
              {user && (
                <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <User className="h-4 w-4 text-indigo-500" />
                Hồ sơ cá nhân & Ảnh đại diện
              </div>

              {/* Avatar Controls or Interactive Canvas Cropper */}
              {cropSession ? (
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-white p-4 dark:border-indigo-900/60 dark:bg-slate-900">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300">
                      <Move className="h-3.5 w-3.5" /> Kéo ảnh để căn giữa vòng tròn
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCropSession((prev) =>
                          prev
                            ? { ...prev, zoom: 1, rotationDeg: 0, offsetX: 0, offsetY: 0 }
                            : null,
                        )
                      }
                      className="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400"
                    >
                      Đặt lại
                    </button>
                  </div>

                  <div className="flex justify-center">
                    <div
                      className="relative overflow-hidden rounded-2xl bg-slate-950 shadow-inner select-none"
                      style={{ width: AVATAR_PREVIEW_PX, height: AVATAR_PREVIEW_PX }}
                    >
                      <canvas
                        ref={previewCanvasRef}
                        width={AVATAR_PREVIEW_PX}
                        height={AVATAR_PREVIEW_PX}
                        onPointerDown={handleCropPointerDown}
                        onPointerMove={handleCropPointerMove}
                        onPointerUp={handleCropPointerEnd}
                        onPointerCancel={handleCropPointerEnd}
                        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
                      />
                      {/* Circular Mask Overlay */}
                      <div className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/95 shadow-[0_0_0_999px_rgba(2,6,23,0.62)]" />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <ZoomIn className="h-3.5 w-3.5 text-indigo-500" />
                        Zoom
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={3}
                        step={0.05}
                        value={cropSession.zoom}
                        onChange={(e) => updateCropTransform({ zoom: Number(e.target.value) })}
                        className="h-1.5 flex-1 cursor-pointer accent-indigo-600"
                      />
                      <span className="w-9 text-right font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
                        {cropSession.zoom.toFixed(1)}x
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCropTransform({ rotationDeg: cropSession.rotationDeg - 90 })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Xoay trái 90°
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateCropTransform({ rotationDeg: cropSession.rotationDeg + 90 })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <RotateCw className="h-3.5 w-3.5" /> Xoay phải 90°
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={closeCropper}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={handleApplyCrop}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" /> Áp dụng ảnh
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
                  <UserAvatar src={avatarUrl} name={previewName} size="lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950">
                        <Upload className="h-3.5 w-3.5" />
                        {avatarBusy ? 'Đang nạp ảnh...' : 'Tải ảnh từ máy'}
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
                          ? 'Đã áp dụng ảnh 192×192 nén từ máy (dán URL mới để thay thế)'
                          : 'Hoặc dán link ảnh URL (https://...)'
                      }
                      className="w-full min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                    />
                    {avatarError && (
                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        {avatarError}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Họ và tên hiển thị
                </label>
                <input
                  ref={fullNameInputRef}
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (fullNameError) setFullNameError(null);
                    if (saveError) setSaveError(null);
                  }}
                  placeholder="VD: Nguyễn Minh Anh"
                  className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100 ${
                    fullNameError
                      ? 'border-rose-400 focus:border-rose-500 dark:border-rose-500'
                      : 'border-slate-300 focus:border-indigo-500 dark:border-slate-700'
                  }`}
                />
                {fullNameError && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {fullNameError}
                  </p>
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Hệ học &amp; Không gian ôn tập
                </label>
                <LiquidSegmentedTabs<StudyTrack>
                  variant="compact"
                  wrap
                  ariaLabel="Chọn hệ học và không gian ôn tập"
                  value={studyTrack}
                  onChange={(next) => {
                    playTap();
                    setStudyTrack(next);
                  }}
                  items={[
                    {
                      id: 'university',
                      label: '🎓 Sinh viên Đại học (HNUE & Ngành)',
                    },
                    {
                      id: 'thpt',
                      label: '🎒 Học sinh THPTQG (2025+)',
                      capsuleClassName:
                        'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-emerald-500/20',
                    },
                    {
                      id: 'english',
                      label: '🌐 Tiếng Anh QT (PET / TOEIC / IELTS)',
                      capsuleClassName:
                        'bg-gradient-to-r from-teal-600 to-sky-500 shadow-teal-500/20',
                    },
                  ]}
                />
                {studyTrack === 'thpt' && school !== THPT_SCHOOL_NAME && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Bạn có thể giữ tên trường THPT riêng hoặc</span>
                    <button
                      type="button"
                      onClick={() => setSchool(THPT_SCHOOL_NAME)}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      Điền nhanh: {THPT_SCHOOL_NAME}
                    </button>
                  </div>
                )}
                {studyTrack === 'english' && school !== ENGLISH_SCHOOL_NAME && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Bạn có thể giữ tên đơn vị riêng hoặc</span>
                    <button
                      type="button"
                      onClick={() => setSchool(ENGLISH_SCHOOL_NAME)}
                      className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 font-bold text-teal-700 hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300"
                    >
                      Điền nhanh: {ENGLISH_SCHOOL_NAME}
                    </button>
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Trường / Đơn vị (tùy chọn)
                </label>
                <SchoolSelect
                  value={school}
                  onChange={setSchool}
                  triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white py-2 pr-8 pl-3 text-left text-sm outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="min-w-0 sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Khoa / Ngành (tùy chọn)
                  </label>
                  <FacultySelect
                    value={faculty}
                    onChange={setFaculty}
                    school={school}
                    triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white py-2 pr-8 pl-3 text-left text-sm outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Lớp / Khóa (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="VD: K76K"
                    className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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

              <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Liên kết mạng xã hội (Tùy chọn)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Hỗ trợ @username hoặc https://...
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {SOCIAL_PLATFORMS.map((item) => (
                    <div key={item.key}>
                      <label className="mb-0.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {item.label}
                      </label>
                      <input
                        type="text"
                        value={socialInputs[item.key] ?? ''}
                        onChange={(e) => {
                          setSocialInputs((prev) => ({ ...prev, [item.key]: e.target.value }));
                          if (socialLinksError) setSocialLinksError(null);
                        }}
                        placeholder={item.placeholder}
                        className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  ))}
                </div>
                {socialLinksError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {socialLinksError}
                  </p>
                )}
              </div>
            </div>
          )}

              <div className="min-w-0 space-y-5">
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Palette className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Giao diện hiển thị
            </div>
            <div className="space-y-3">
              {(
                [
                  { key: 'standard' as const, heading: 'Cơ bản', cols: 'grid-cols-2' },
                  { key: 'olivia' as const, heading: 'Olivia Eras', cols: 'grid-cols-1 sm:grid-cols-3' },
                  { key: 'sza' as const, heading: 'SZA Eras', cols: 'grid-cols-1 sm:grid-cols-3' },
                  { key: 'ariana' as const, heading: 'Ariana Era', cols: 'grid-cols-1 sm:grid-cols-2' },
                  { key: 'festive' as const, heading: 'Lễ hội / Đặc biệt', cols: 'grid-cols-1 sm:grid-cols-2' },
                ]
              ).map((section) => (
                <div key={section.key} className="space-y-1.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    {section.heading}
                  </div>
                  <div className={`grid gap-2 ${section.cols}`}>
                    {THEME_DEFINITIONS.filter((opt) => opt.group === section.key).map((opt) => {
                      const active = theme === opt.id;
                      const locked = opt.membersOnly && !user;
                      const Icon =
                        opt.id === 'light'
                          ? Sun
                          : opt.id === 'dark'
                            ? Moon
                            : opt.id === 'sour'
                              ? Sparkles
                              : opt.id === 'guts'
                                ? Flame
                                : opt.id === 'girl_in_love'
                                  ? Heart
                                  : opt.id === 'z'
                                    ? Leaf
                                    : opt.id === 'ctrl'
                                      ? Keyboard
                                      : opt.id === 'petal'
                                        ? Flower2
                                        : opt.id === 'christmas'
                                          ? Snowflake
                                          : opt.id === 'tet'
                                            ? TetLanternIcon
                                            : Waves;
                      const iconCls =
                        opt.id === 'light'
                          ? 'text-amber-500'
                          : opt.id === 'dark'
                            ? 'text-indigo-400'
                            : opt.id === 'sour'
                              ? 'text-violet-600 dark:text-violet-400'
                              : opt.id === 'guts'
                                ? 'text-rose-500'
                                : opt.id === 'girl_in_love'
                                  ? 'fill-pink-500 text-pink-500'
                                  : opt.id === 'z'
                                    ? 'text-[#9d4e63]'
                                    : opt.id === 'ctrl'
                                      ? 'text-[#16a34a]'
                                      : opt.id === 'petal'
                                        ? 'text-[#c4637c]'
                                        : opt.id === 'christmas'
                                          ? 'text-emerald-400'
                                          : opt.id === 'tet'
                                            ? 'text-amber-400'
                                            : 'text-sky-400';
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const ok = setTheme(opt.id);
                            setLoveLockHint(!ok);
                          }}
                          className={`flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500 dark:bg-indigo-950/50'
                              : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <Icon className={`h-4 w-4 shrink-0 ${iconCls}`} />
                            <span className="flex items-center gap-1">
                              {locked && <Lock className="h-3 w-3 text-pink-500" />}
                              {(() => {
                                const [dot0, dot1] = getThemePreviewDots(
                                  opt,
                                  studyTrack,
                                );
                                return (
                                  <>
                                    <span
                                      className="h-2.5 w-2.5 rounded-full border border-slate-300 dark:border-slate-600"
                                      style={{ backgroundColor: dot0 }}
                                    />
                                    <span
                                      className="h-2.5 w-2.5 rounded-full border border-slate-300 dark:border-slate-600"
                                      style={{ backgroundColor: dot1 }}
                                    />
                                  </>
                                );
                              })()}
                            </span>
                          </div>
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="text-[11px] leading-tight font-bold text-slate-800 dark:text-slate-100">
                              {opt.label}
                            </span>
                            {locked && (
                              <span className="rounded bg-pink-50 px-1 py-0.5 text-[9px] font-bold text-pink-600 dark:bg-pink-950/60 dark:text-pink-300">
                                Thành viên
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {loveLockHint && !user && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-200 bg-pink-50/80 px-3 py-2 text-xs text-pink-900 dark:border-pink-900/60 dark:bg-pink-950/40 dark:text-pink-200">
                <span>Đăng nhập để mở khóa bộ sưu tập giao diện <strong>Olivia &amp; SZA Eras</strong> ✨</span>
                <Link
                  to="/login"
                  onClick={onClose}
                  className="rounded-lg bg-pink-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-pink-600"
                >
                  Đăng nhập ngay
                </Link>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-3 dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Giảm hiệu ứng kính (Chế độ siêu mượt)</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Tắt làm mờ nền (backdrop blur) &amp; ánh lướt cho máy cấu hình yếu hoặc tiết kiệm pin.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reduceGlass}
                onClick={() => setReduceGlass(!reduceGlass)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  reduceGlass ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    reduceGlass ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Bell className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Thông báo &amp; Âm thanh
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Volume2 className="h-4 w-4 text-slate-400" />
                <span>Âm thanh thông báo (“ting!”)</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifySound}
                onClick={() => {
                  const next = !notifySound;
                  setNotifySound(next);
                  setNotifySoundEnabled(next);
                  if (next) playNotificationChime();
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  notifySound ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    notifySound ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Volume2 className="h-4 w-4 text-slate-400" />
                <span>Âm thanh làm bài (SFX)</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sfxEnabled}
                onClick={() => {
                  const next = !sfxEnabled;
                  setSfxEnabled(next);
                  if (next) playTap();
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  sfxEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    sfxEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <Bell className="h-4 w-4 text-slate-400" />
                  <span>Thông báo đẩy trên thiết bị này</span>
                </div>
                {webPushStatus === 'enabled' && (
                  <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                    Đã bật — nhận thông báo ngay cả khi đã đóng trình duyệt.
                  </p>
                )}
                {webPushStatus === 'denied' && (
                  <p className="mt-0.5 text-[11px] text-rose-500">
                    Trình duyệt đang chặn quyền thông báo. Hãy bật lại trong cài đặt trang web.
                  </p>
                )}
                {webPushStatus === 'ios_install_required' && (
                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                    Trên iPhone, bấm Chia sẻ → Thêm vào Màn hình chính rồi mở app để bật thông báo.
                  </p>
                )}
                {webPushStatus === 'missing_vapid' && (
                  <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                    Chưa cấu hình VITE_VAPID_PUBLIC_KEY trên bản build này.
                  </p>
                )}
                {webPushStatus === 'unsupported' && (
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Trình duyệt hiện tại không hỗ trợ Web Push.
                  </p>
                )}
                {webPushError && (
                  <p className="mt-0.5 text-[11px] text-rose-500">{webPushError}</p>
                )}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={webPushStatus === 'enabled'}
                disabled={
                  !user ||
                  webPushBusy ||
                  webPushStatus === 'denied' ||
                  webPushStatus === 'ios_install_required' ||
                  webPushStatus === 'unsupported' ||
                  webPushStatus === 'missing_vapid'
                }
                onClick={async () => {
                  if (!user?.id) return;
                  setWebPushBusy(true);
                  setWebPushError('');
                  try {
                    const next =
                      webPushStatus === 'enabled'
                        ? await disableWebPush(user.id)
                        : await enableWebPush(user.id);
                    setWebPushStatus(next);
                  } catch (err) {
                    setWebPushError(
                      err instanceof Error ? err.message : 'Không thể bật thông báo đẩy.',
                    );
                  } finally {
                    setWebPushBusy(false);
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  webPushStatus === 'enabled' ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    webPushStatus === 'enabled' ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {user && (
              <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    <span>Hiển thị trạng thái hoạt động</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Nếu tắt, bạn cũng sẽ không thấy trạng thái hoạt động của người khác.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showActiveStatus}
                  onClick={async () => {
                    const next = !showActiveStatus;
                    setShowActiveStatus(next);
                    if (isCfPrimaryActive()) {
                      await cfProfile.update({ show_active_status: next }).catch(() => {});
                    } else {
                      await supabase
                        .from('profiles')
                        .update({ show_active_status: next })
                        .eq('id', user.id);
                    }
                    await refreshProfile();
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    showActiveStatus ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      showActiveStatus ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}
          </div>

          <div
            ref={apiKeySectionRef}
            className="space-y-2.5 rounded-xl border border-indigo-200/70 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20"
          >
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
              <strong>Key cá nhân</strong> (được đồng bộ riêng tư theo tài khoản của bạn trên mọi thiết bị).
              Hệ thống tự động loại bỏ khoảng trắng và dấu ngoặc kép thừa khi dán key.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  if (keyVerifyError) setKeyVerifyError(null);
                  if (keyVerifySuccess) setKeyVerifySuccess(null);
                  if (saveError) setSaveError(null);
                }}
                placeholder="Dán Gemini / Vertex API Key (để trống nếu dùng key chung)"
                className={`min-w-0 flex-1 rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100 ${
                  keyVerifyError
                    ? 'border-rose-400 focus:border-rose-500 dark:border-rose-500'
                    : keyVerifySuccess
                      ? 'border-emerald-400 focus:border-emerald-500 dark:border-emerald-500'
                      : 'border-slate-300 focus:border-indigo-500 dark:border-slate-700'
                }`}
              />
              <button
                type="button"
                onClick={handleVerifyKey}
                disabled={checkingKey || saving || !cleanedKey}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950 love:border-pink-200 love:bg-pink-50 love:text-pink-700 love:hover:bg-pink-100"
              >
                {checkingKey ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang kiểm tra...</span>
                  </>
                ) : (
                  <span>Kiểm tra</span>
                )}
              </button>
            </div>
            {keyVerifySuccess ? (
              <div className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{keyVerifySuccess}</span>
              </div>
            ) : keyVerifyError ? (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{keyVerifyError}</span>
              </div>
            ) : keyFormatWarning ? (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{keyFormatWarning}</span>
              </div>
            ) : null}
              </div>
            </div>
            </div>

            {saveError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {message && (
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/80 px-5 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-950/70">
            {user ? (
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await signOut();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-600 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
              >
                <LogOut className="h-4 w-4" />
                Đăng xuất
              </button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={saving || avatarBusy || Boolean(cropSession)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
              </button>
              <button
                type="button"
                disabled={saving || avatarBusy || Boolean(cropSession)}
                onClick={(e) => void handleSave(e, true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Đang lưu...' : 'Lưu & Thoát'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
