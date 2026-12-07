import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

function Shell({ title, text, error, children }: { title: string; text: string; error?: string | null; children?: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center dot-grid p-4">
      <div className="w-full max-w-md rounded-lg bg-card p-6 space-y-4 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.18)]">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground mt-1">{text}</p>
        </div>
        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>
        )}
        {children}
        <div className="text-center">
          <Link to="/login" className="text-sm text-primary hover:underline">
            Back to login
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Asks the server to email a reset link. The address is fixed on the server, never typed here. */
export function ForgotPassword() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/auth/forgot', { method: 'POST' });
      if (res.ok) setSent(true);
      else setError((await res.json().catch(() => null))?.error ?? 'The email could not be sent. Try again later.');
    } catch {
      setError('No connection to the server. Try again.');
    }
    setBusy(false);
  };

  if (sent) return <Shell title="Check your email" text="We sent a reset link to the admin email. It works for 30 minutes. Look in Spam if you don't see it." />;
  return (
    <Shell title="Forgot password" text="We'll send a reset link to the admin email address." error={error}>
      <Button className="w-full h-11 font-semibold" onClick={send} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send reset link
      </Button>
    </Shell>
  );
}

/** Opened from the emailed link: /reset-password#<code> (after the #, so it never reaches server logs). */
export function ResetPassword() {
  const { signOut } = useAuth();
  const [token] = useState(() => window.location.hash.slice(1));
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) return setError('The two passwords are not the same');
    setBusy(true);
    setError(null);
    await signOut();
    const { error: err } = await supabase.rpc('reset_password', { token, new_password: next });
    setBusy(false);
    if (err) setError(err.message);
    else setDone(true);
  };

  if (done) return <Shell title="Password changed" text="You can now log in with your new password." />;
  return (
    <Shell title="Choose a new password" text="Use at least 8 characters." error={error}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="next">New password</Label>
          <Input id="next" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="again">New password again</Label>
          <Input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        </div>
        <Button type="submit" className="w-full h-11 font-semibold" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save new password
        </Button>
      </form>
    </Shell>
  );
}
