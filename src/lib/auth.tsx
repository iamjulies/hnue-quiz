import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { cfProfile, isCfPrimaryActive } from './cfDataApi';
import { getCached, invalidateCache, setCached } from './cache';
import { setPersonalGeminiKey, syncPersonalGeminiKeyFromCloud } from './ai/client';
import { sanitizeDisplayName } from './profile';
import { syncGuestAttemptsToSupabase } from './guestStorage';
import type { Profile } from '../types/database';

const PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;
const PROFILE_SELECT_COLS =
  'id, full_name, student_class, faculty, school, bio, avatar_url, equipped_badge_id, weekly_goal, streak_freeze_dates, study_note_code, last_seen_at, show_active_status, social_links, created_at';

type UserAuthMetadata = {
  full_name?: string;
  name?: string;
  avatar_url?: string;
  picture?: string;
  school?: string;
  faculty?: string;
  student_class?: string;
};

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isPasswordRecovery: boolean;
  clearPasswordRecovery: () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  const loadProfile = useCallback(
    async (
      uid: string,
      fallbackName?: string,
      metadata?: UserAuthMetadata,
      options?: { force?: boolean },
    ) => {
      const cacheKey = `profile:${uid}`;
      const cached = getCached<Profile>(cacheKey, PROFILE_CACHE_TTL_MS, { persist: true });
      if (cached) {
        setProfile(cached.data);
        if (!cached.isStale && !options?.force) {
          return;
        }
      }

      void syncGuestAttemptsToSupabase(uid);
      const googleAvatar = metadata?.avatar_url?.trim() || metadata?.picture?.trim() || '';
      const googleName = metadata?.full_name?.trim() || metadata?.name?.trim() || '';

      if (isCfPrimaryActive()) {
        try {
          const existingProfile = await cfProfile.get(uid);
          if (existingProfile && existingProfile.id) {
            if (!existingProfile.avatar_url?.trim() && googleAvatar) {
              const updated = await cfProfile.update({ avatar_url: googleAvatar }).catch(() => null);
              const finalProfile = updated ?? { ...existingProfile, avatar_url: googleAvatar };
              setCached(cacheKey, finalProfile, { persist: true });
              setProfile(finalProfile);
              return;
            }
            setCached(cacheKey, existingProfile, { persist: true });
            setProfile(existingProfile);
            return;
          }
          const defaultName = sanitizeDisplayName(googleName || fallbackName || '', 'Thành viên');
          const created = await cfProfile.update({
            full_name: defaultName,
            avatar_url: googleAvatar,
            student_class: metadata?.student_class?.trim() || '',
            faculty: metadata?.faculty?.trim() || '',
            school: metadata?.school?.trim() || '',
            bio: '',
          });
          setCached(cacheKey, created, { persist: true });
          setProfile(created);
          return;
        } catch {
          // Fall back to Supabase below if D1 /api/cf/profile errors
        }
      }

      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_SELECT_COLS)
        .eq('id', uid)
        .maybeSingle();

      if (!error && data) {
        const existingProfile = data as Profile;
        if (!existingProfile.avatar_url?.trim() && googleAvatar) {
          const { data: updated } = await supabase
            .from('profiles')
            .update({ avatar_url: googleAvatar })
            .eq('id', uid)
            .select(PROFILE_SELECT_COLS)
            .maybeSingle();
          const finalProfile =
            (updated as Profile | null) ?? { ...existingProfile, avatar_url: googleAvatar };
          setCached(cacheKey, finalProfile, { persist: true });
          setProfile(finalProfile);
          return;
        }
        setCached(cacheKey, existingProfile, { persist: true });
        setProfile(existingProfile);
        return;
      }

      if (!data) {
        const defaultName = sanitizeDisplayName(googleName || fallbackName || '', 'Thành viên');
        const { data: created } = await supabase
          .from('profiles')
          .upsert(
            {
              id: uid,
              full_name: defaultName,
              avatar_url: googleAvatar,
              student_class: metadata?.student_class?.trim() || '',
              faculty: metadata?.faculty?.trim() || '',
              school: metadata?.school?.trim() || '',
              bio: '',
            },
            { onConflict: 'id' },
          )
          .select(PROFILE_SELECT_COLS)
          .maybeSingle();
        if (created) {
          setCached(cacheKey, created as Profile, { persist: true });
          setProfile(created as Profile);
        }
      }
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    if (user) {
      const meta = user.user_metadata as UserAuthMetadata | undefined;
      await loadProfile(
        user.id,
        meta?.full_name || meta?.name || user.email?.split('@')[0],
        meta,
        { force: true },
      );
    }
  }, [user, loadProfile]);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        const meta = data.session.user.user_metadata as UserAuthMetadata | undefined;
        void syncPersonalGeminiKeyFromCloud(data.session.user.id);
        loadProfile(
          data.session.user.id,
          meta?.full_name || meta?.name || data.session.user.email?.split('@')[0],
          meta,
        ).finally(() => {
          if (active) setLoading(false);
        });
      } else {
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
        setPersonalGeminiKey('');
        invalidateCache('profile:');
      }
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        const meta = nextSession.user.user_metadata as UserAuthMetadata | undefined;
        void syncPersonalGeminiKeyFromCloud(nextSession.user.id);
        loadProfile(
          nextSession.user.id,
          meta?.full_name || meta?.name || nextSession.user.email?.split('@')[0],
          meta,
        );
      } else {
        setProfile(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = async () => {
    setPersonalGeminiKey('');
    await supabase.auth.signOut();
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        isPasswordRecovery,
        clearPasswordRecovery,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
