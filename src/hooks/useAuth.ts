import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { hasStoredSession, supabase } from '../lib/supabase';
import { generateSlug } from '../lib/slugUtils';
import { cleanName } from '../lib/validation';

/** How long to wait for the network at startup before saying so. */
const PATIENCE = 8_000;

function withinPatience<T>(work: PromiseLike<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out')), PATIENCE);
    Promise.resolve(work).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Makes sure the account has a users row. Returns whether the welcome screens are still due. */
async function loadProfile(user: User): Promise<boolean> {
  const { data, error } = await supabase.from('users').select('id, onboarded_at').eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (!data) {
    const displayName = cleanName(user.user_metadata?.full_name || user.user_metadata?.name || '') || 'Crafter';
    const { error: insertError } = await supabase.from('users').insert({
      id: user.id, email: user.email ?? '', display_name: displayName, portfolio_slug: generateSlug(displayName),
    });
    if (insertError) throw insertError;
    return true;
  }
  if (data.onboarded_at) return false;

  // Signed up on v1.0.0, which doesn't record onboarding, and has been using the app since.
  const { data: projects, error: projectsError } = await supabase.from('projects').select('id').eq('user_id', user.id).limit(1);
  if (projectsError) throw projectsError;
  if (!projects.length) return true;
  await supabase.from('users').update({ onboarded_at: new Date().toISOString() }).eq('id', user.id);
  return false;
}

/** How a password reset is going: 'code' typed in the app, or 'link' opened from an email. */
type Recovery = 'code' | 'link' | null;

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  /** There is a session on this phone, but no connection to refresh it. */
  offline: boolean;
  retry: () => Promise<void>;
  isNewUser: boolean;
  /** Saves the chosen name and finishes onboarding. Throws if it could not be saved. */
  completeOnboarding: (displayName: string) => Promise<void>;
  recovery: Recovery;
  /** Signs in from a reset link, to choose a new password. Throws if the link no longer works. */
  openRecoveryLink: (tokens: { access_token: string; refresh_token: string }) => Promise<void>;
  /** Continues into the app once the new password is saved. */
  finishRecovery: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  user: null, session: null, loading: true, offline: false, retry: async () => {}, isNewUser: false,
  completeOnboarding: async () => {}, recovery: null, openRecoveryLink: async () => {}, finishRecovery: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [isNewUser, setIsNewUser] = useState(false);
  const [recovery, setRecoveryState] = useState<Recovery>(null);
  const recoveryRef = useRef<Recovery>(null);
  const currentId = useRef<string | null>(null);

  const setRecovery = useCallback((value: Recovery) => { recoveryRef.current = value; setRecoveryState(value); }, []);

  const applySession = useCallback((s: Session | null) => {
    setSession(s);
    setOffline(false);
    if (!s) {
      currentId.current = null;
      setUser(null);
      setIsNewUser(false);
      setLoading(false);
      return;
    }
    // A refreshed token for the same person changes nothing on screen.
    if (currentId.current === s.user.id) return;
    const id = s.user.id;
    currentId.current = id;
    setUser(s.user);
    setLoading(true);
    // If this can't be read, go to the journal: nearly everyone has been welcomed already.
    withinPatience(loadProfile(s.user)).catch(() => false).then((isNew) => {
      if (currentId.current !== id) return;
      setIsNewUser(isNew);
      setLoading(false);
    });
  }, []);

  /** No session could be had. Either nobody is signed in, or we can't reach the server to refresh it. */
  const applyNoSession = useCallback(async () => {
    const stored = await hasStoredSession();
    if (currentId.current || recoveryRef.current) return;
    if (stored) {
      setOffline(true);
      setLoading(false);
    } else applySession(null);
  }, [applySession]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') {
        setRecovery(null);
        applySession(null);
        return;
      }
      if (event === 'PASSWORD_RECOVERY' && !recoveryRef.current) setRecovery('code');
      // Until the new password is saved, stay on the reset screen.
      if (recoveryRef.current) {
        setLoading(false);
        return;
      }
      if (s) applySession(s);
      else applyNoSession();
    });
    // With an expired session and no connection, supabase-js keeps trying for 30 seconds before it answers.
    const timer = setTimeout(applyNoSession, PATIENCE);
    return () => { clearTimeout(timer); subscription.unsubscribe(); };
  }, [applySession, applyNoSession, setRecovery]);

  const retry = useCallback(async () => {
    const s = await withinPatience(supabase.auth.getSession()).then((r) => r.data.session, () => null);
    if (s) applySession(s);
    else await applyNoSession();
  }, [applySession, applyNoSession]);

  const completeOnboarding = useCallback(async (displayName: string) => {
    if (!user) return;
    await loadProfile(user);
    const { data: before, error } = await supabase.from('users').select('display_name').eq('id', user.id).single();
    if (error) throw error;
    const onboarded_at = new Date().toISOString();
    // Nothing has been shared yet, so the portfolio address can still follow the name.
    const changes = () => displayName === before.display_name
      ? { onboarded_at }
      : { onboarded_at, display_name: displayName, portfolio_slug: generateSlug(displayName) };
    const save = () => supabase.from('users').update(changes()).eq('id', user.id).select('id');
    let result = await save();
    if (result.error?.code === '23505') result = await save(); // someone has that address: pick another
    if (result.error) throw result.error;
    if (!result.data.length) throw new Error('No profile to update');
    setIsNewUser(false);
  }, [user]);

  const openRecoveryLink = useCallback(async (tokens: { access_token: string; refresh_token: string }) => {
    // Someone already signed in doesn't need it, and a stranger's link must not switch their account.
    if (currentId.current || recoveryRef.current || (await hasStoredSession())) return;
    setRecovery('link');
    const { error } = await supabase.auth.setSession(tokens);
    setLoading(false);
    if (error) {
      setRecovery(null);
      throw error;
    }
  }, [setRecovery]);

  const finishRecovery = useCallback(async () => {
    setLoading(true);
    setRecovery(null);
    await retry();
  }, [retry, setRecovery]);

  const value = useMemo(
    () => ({ user, session, loading, offline, retry, isNewUser, completeOnboarding, recovery, openRecoveryLink, finishRecovery }),
    [user, session, loading, offline, retry, isNewUser, completeOnboarding, recovery, openRecoveryLink, finishRecovery],
  );
  return React.createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  return useContext(AuthContext);
}
