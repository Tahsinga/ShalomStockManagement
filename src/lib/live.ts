import { useEffect, useRef } from 'react';
import { supabase, selfHosted } from './supabase';

/**
 * Live updates: call `refresh` whenever one of `tables` changes in the database, so pages
 * stay current without reloading the browser.
 *
 * - Our own server: one shared EventSource on /events/ (the shalom-events service relays
 *   PostgreSQL change notices; only table names travel, never data).
 * - Supabase: its realtime channels.
 * Also refreshes when the tab becomes visible again, and every `fallbackMs` as a safety net.
 */
type Listener = (table: string) => void;

const listeners = new Set<Listener>();
let source: EventSource | null = null;
let lostConnection = false;

function ensureSource() {
  if (source || typeof EventSource === 'undefined') return;
  source = new EventSource('/events/');
  source.addEventListener('change', (e) => {
    try {
      const { table } = JSON.parse((e as MessageEvent).data);
      listeners.forEach((l) => l(table));
    } catch {
      /* ignore malformed message */
    }
  });
  source.onerror = () => {
    lostConnection = true; // the browser reconnects by itself
  };
  source.onopen = () => {
    if (lostConnection) {
      lostConnection = false;
      listeners.forEach((l) => l('*')); // catch up on anything missed while offline
    }
  };
}

let channelSeq = 0;

export function onTableChange(tables: string[], refresh: () => void, fallbackMs = 120_000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, 400);
  };

  const listener: Listener = (table) => {
    if (table === '*' || tables.includes(table)) schedule();
  };

  let stopLive: () => void;
  if (selfHosted) {
    ensureSource();
    listeners.add(listener);
    stopLive = () => listeners.delete(listener);
  } else {
    let ch = supabase.channel(`live_${tables.join('_')}_${++channelSeq}`);
    for (const table of tables) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
    }
    ch.subscribe();
    stopLive = () => {
      supabase.removeChannel(ch);
    };
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') schedule();
  };
  document.addEventListener('visibilitychange', onVisible);
  const poll = setInterval(schedule, fallbackMs);

  return () => {
    stopLive();
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(poll);
    if (timer) clearTimeout(timer);
  };
}

/** Hook form: keeps `refresh` up to date without re-subscribing on every render. No tables = off. */
export function useLiveRefresh(tables: string[], refresh: () => void) {
  const ref = useRef(refresh);
  ref.current = refresh;
  const key = tables.join(',');
  useEffect(() => (key ? onTableChange(key.split(','), () => ref.current()) : undefined), [key]);
}
