import { createClient } from '@supabase/supabase-js';

// 'same-origin': the API is on whichever address the site was opened with (our server has several).
const configuredUrl = import.meta.env.VITE_SUPABASE_URL as string;
const url = configuredUrl === 'same-origin' ? window.location.origin : configuredUrl;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !key) {
  throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set in .env');
}

/**
 * Our own server (PostgREST in front of PostgreSQL) has no login service and no
 * Supabase realtime. Set VITE_SELF_HOSTED=1 there: sign-in then goes through the
 * database's login function and live updates come from /events/ (see lib/live.ts).
 */
export const selfHosted = import.meta.env.VITE_SELF_HOSTED === '1';

const TOKEN_KEY = 'crunchnum.session';

export type AdminSession = { access_token: string; expires_at: number; user: { email: string } };

export function readSession(): AdminSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as AdminSession | null;
    return s && s.expires_at * 1000 > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export function writeSession(s: AdminSession | null) {
  if (s) localStorage.setItem(TOKEN_KEY, JSON.stringify(s));
  else localStorage.removeItem(TOKEN_KEY);
}

/** Sent when the server no longer accepts this session (the password was changed elsewhere). */
export const SESSION_ENDED = 'shalom:session-ended';

const fetchWatchingSession: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const token = readSession()?.access_token;
  // Ignore late answers to requests that were sent with an older token.
  if (res.status === 401 && token && new Headers(init?.headers).get('Authorization') === `Bearer ${token}`) {
    writeSession(null);
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  return res;
};

export const supabase = selfHosted
  ? createClient(url, key, {
      accessToken: async () => readSession()?.access_token ?? key,
      global: { fetch: fetchWatchingSession },
    })
  : createClient(url, key);

/** Reads every row of a query in pages of 1000 (Supabase caps one read at 1000 rows). */
export async function fetchAll<T = any>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  max = 50000,
  firstPages = 1, // pages to ask for at once at the start; 2 for tables known to pass 1000 rows
): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  // First page alone (often all there is), then three at a time.
  for (let from = 0, n = firstPages; from < max; from += n * page, n = 3) {
    const results = await Promise.all(Array.from({ length: n }, (_, i) => build(from + i * page, from + (i + 1) * page - 1)));
    for (const { data, error } of results) {
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < page) return out;
    }
  }
  return out;
}
