import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase, selfHosted, readSession, writeSession, SESSION_ENDED, type AdminSession } from './supabase';

type Session = { user: { email?: string } };

type AuthState = {
  session: Session | null;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<string | null>;
  changePassword: (current: string, next: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (selfHosted) {
      setSession(readSession());
      setLoading(false);
      // Sign out when the session runs out.
      const t = setInterval(() => {
        if (!readSession()) setSession(null);
      }, 60_000);
      const ended = () => setSession(null);
      window.addEventListener(SESSION_ENDED, ended);
      return () => {
        clearInterval(t);
        window.removeEventListener(SESSION_ENDED, ended);
      };
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = async (username: string, password: string) => {
    if (selfHosted) {
      writeSession(null);
      // The database calls this field "email", but it holds the username.
      const { data, error } = await supabase.rpc('login', { email: username.trim(), password });
      if (error) return error.message.includes('Invalid') ? 'Invalid login credentials' : error.message;
      const s = data as AdminSession;
      writeSession(s);
      setSession(s);
      return null;
    }
    const { error } = await supabase.auth.signInWithPassword({ email: username.trim(), password });
    return error ? error.message : null;
  };

  // Every other device is signed out; this one gets a fresh session.
  const changePassword = async (current: string, next: string) => {
    const { data, error } = await supabase.rpc('change_password', { current_password: current, new_password: next });
    if (error) return error.message;
    const s = data as AdminSession;
    writeSession(s);
    setSession(s);
    return null;
  };

  const signOut = async () => {
    if (selfHosted) {
      writeSession(null);
      setSession(null);
      return;
    }
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, loading, signIn, changePassword, signOut }}>{children}</AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
