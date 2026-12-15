import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { syncGuestAttemptsToSupabase } from './guestStorage';
import type { Profile } from '../types/database';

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
      metadata?: { school?: string; faculty?: string; student_class?: string },
    ) => {
      void syncGuestAttemptsToSupabase(uid);
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();

      if (!error && data) {
        setProfile(data as Profile);
        return;
      }

      if (!data) {
        const defaultName = fallbackName || 'Thành viên';
        const { data: created } = await supabase
          .from('profiles')
          .upsert(
            {
              id: uid,
              full_name: defaultName,
              student_class: metadata?.student_class?.trim() || '',
              faculty: metadata?.faculty?.trim() || '',
              school: metadata?.school?.trim() || '',
              bio: '',
            },
            { onConflict: 'id' },
          )
          .select('*')
          .maybeSingle();
        if (created) {
          setProfile(created as Profile);
        }
      }
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    if (user) {
      await loadProfile(user.id, user.email?.split('@')[0]);
    }
  }, [user, loadProfile]);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        const meta = data.session.user.user_metadata as
          | { full_name?: string; school?: string; faculty?: string; student_class?: string }
          | undefined;
        loadProfile(
          data.session.user.id,
          meta?.full_name || data.session.user.email?.split('@')[0],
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
      }
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        const meta = nextSession.user.user_metadata as
          | { full_name?: string; school?: string; faculty?: string; student_class?: string }
          | undefined;
        loadProfile(
          nextSession.user.id,
          meta?.full_name || nextSession.user.email?.split('@')[0],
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
