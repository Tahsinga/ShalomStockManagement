import {
  startOfDay,
  endOfDay,
  subDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
} from 'date-fns';

export type Period = 'today' | 'yesterday' | 'this-week' | 'this-month' | 'last-week' | 'last-month';

export const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this-week', label: 'This Week' },
  { value: 'this-month', label: 'This Month' },
  { value: 'last-week', label: 'Last Week' },
  { value: 'last-month', label: 'Last Month' },
];

/** Same date ranges as the live dashboard (weeks start on Monday). */
export function periodRange(p: Period): { from: Date; to: Date } {
  const now = new Date();
  switch (p) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'yesterday': {
      const d = subDays(now, 1);
      return { from: startOfDay(d), to: endOfDay(d) };
    }
    case 'this-week':
      return { from: startOfWeek(now, { weekStartsOn: 1 }), to: endOfWeek(now, { weekStartsOn: 1 }) };
    case 'this-month':
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case 'last-week': {
      const d = subDays(now, 7);
      return { from: startOfWeek(d, { weekStartsOn: 1 }), to: endOfWeek(d, { weekStartsOn: 1 }) };
    }
    case 'last-month': {
      const d = subDays(startOfMonth(now), 1);
      return { from: startOfMonth(d), to: endOfMonth(d) };
    }
  }
}

export const r2 = (n: number) => Math.round(n * 100) / 100;

export const formatCurrency = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Number(n || 0),
  );
