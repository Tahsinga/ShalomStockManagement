/**
 * Profit & Loss statement: sales − cost of goods = gross profit; − running expenses − stock losses = net profit.
 * Compared with the previous period, broken down by period, shop, category and product. Printable.
 * Also the Expenses page, where running costs are entered.
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfDay,
  endOfMonth,
  format,
  startOfDay,
  startOfMonth,
  startOfYear,
  subMonths,
  subYears,
} from 'date-fns';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  Copy,
  Lightbulb,
  Loader2,
  Minus,
  Package,
  PiggyBank,
  Printer,
  Receipt,
  RefreshCw,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { downloadCsv, dateOnly } from '@/lib/format';
import { formatCurrency as money } from '@/lib/periods';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { PageHeader, ExportButton, FilterBar, FilterSelect, DataTable, ErrorNote, Pill } from '@/components/page';
import { CrudPage, useShops, shopOptions, friendly } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { DateRangePicker, type DateRange } from '@/components/ui/calendar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const n = (v: any) => Number(v || 0);
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const pctText = (a: number, b: number) => (b ? `${pct(a, b).toFixed(1)}%` : '—');
const short = (v: number) => (Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `$${Math.round(v)}`);

export const EXPENSE_CATEGORIES = [
  'Rent',
  'Salaries & wages',
  'Electricity & water',
  'Transport & fuel',
  'Airtime & internet',
  'Repairs & maintenance',
  'Security',
  'Cleaning & supplies',
  'Licences & levies',
  'Taxes (ZIMRA)',
  'Bank charges',
  'Marketing',
  'Other',
];

/* ------------------------------------------------------------------ */
/* Periods and the period before                                      */
/* ------------------------------------------------------------------ */

type Preset = 'this-month' | 'last-month' | 'last-3' | 'this-year' | 'last-12' | 'custom';
const PRESETS: { value: Preset; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-3', label: 'Last 3 months' },
  { value: 'this-year', label: 'This year' },
  { value: 'last-12', label: 'Last 12 months' },
  { value: 'custom', label: 'Pick dates...' },
];

type Range = { from: Date; to: Date; prevFrom: Date; prevTo: Date };

function rangeFor(p: Preset, custom: DateRange | undefined, now: Date): Range {
  switch (p) {
    case 'last-month': {
      const m = subMonths(now, 1);
      return { from: startOfMonth(m), to: endOfMonth(m), prevFrom: startOfMonth(subMonths(now, 2)), prevTo: endOfMonth(subMonths(now, 2)) };
    }
    case 'last-3':
      return { from: startOfMonth(subMonths(now, 2)), to: now, prevFrom: startOfMonth(subMonths(now, 5)), prevTo: subMonths(now, 3) };
    case 'this-year':
      return { from: startOfYear(now), to: now, prevFrom: startOfYear(subYears(now, 1)), prevTo: subYears(now, 1) };
    case 'last-12':
      return { from: startOfMonth(subMonths(now, 11)), to: now, prevFrom: startOfMonth(subMonths(now, 23)), prevTo: subMonths(now, 12) };
    case 'custom':
      if (custom?.from) {
        const from = startOfDay(custom.from);
        const to = endOfDay(custom.to ?? custom.from);
        const prevTo = new Date(from.getTime() - 1);
        return { from, to, prevFrom: new Date(prevTo.getTime() - (to.getTime() - from.getTime())), prevTo };
      }
    // falls through to this month until dates are picked
    default:
      return { from: startOfMonth(now), to: now, prevFrom: startOfMonth(subMonths(now, 1)), prevTo: subMonths(now, 1) };
  }
}

const spanLabel = (a: Date, b: Date) =>
  format(a, 'yyyy') === format(b, 'yyyy') ? `${format(a, 'd MMM')} – ${format(b, 'd MMM yyyy')}` : `${format(a, 'd MMM yyyy')} – ${format(b, 'd MMM yyyy')}`;

/* ------------------------------------------------------------------ */
/* Server data and totals                                              */
/* ------------------------------------------------------------------ */

type Pnl = {
  sales_days: { day: string; receipts: number; sales: number }[];
  cost_days: { day: string; cogs: number; items: number }[];
  loss_days: { day: string; value: number }[];
  losses: { type: string; lost: number | null; found: number | null; value: number; lines: number }[];
  expenses: { day: string; shop_id: string | null; category: string; amount: number }[];
  shops: { shop_id: string; receipts: number; sales: number; cogs: number; items: number; losses: number }[];
  categories: { category: string; products: number; qty: number; sales: number; cogs: number }[];
  products: { product_id: string; product: string; category: string; qty: number; sales: number; cogs: number }[];
  no_cost: { lines: number; sales: number };
  stock_value: number;
};

async function loadPnl(from: Date, to: Date, shop: string): Promise<Pnl> {
  const { data, error } = await supabase.rpc('report_pnl', { p_from: from.toISOString(), p_to: to.toISOString(), p_shop: shop || null });
  if (error) throw error;
  return data as Pnl;
}

type Totals = {
  sales: number;
  receipts: number;
  cogs: number;
  items: number;
  gross: number;
  expenses: number;
  byCategory: Map<string, number>;
  shared: number;
  losses: number;
  net: number;
};

/** With a shop chosen, shared expenses (no shop) count only when includeShared is on. */
function totalsOf(d: Pnl | null, shop: string, includeShared: boolean): Totals {
  const t: Totals = { sales: 0, receipts: 0, cogs: 0, items: 0, gross: 0, expenses: 0, byCategory: new Map(), shared: 0, losses: 0, net: 0 };
  if (!d) return t;
  for (const s of d.sales_days) {
    t.sales += n(s.sales);
    t.receipts += n(s.receipts);
  }
  for (const c of d.cost_days) {
    t.cogs += n(c.cogs);
    t.items += n(c.items);
  }
  for (const l of d.loss_days) t.losses += n(l.value);
  for (const e of d.expenses) {
    if (shop && !e.shop_id) {
      t.shared += n(e.amount);
      if (!includeShared) continue;
    }
    t.expenses += n(e.amount);
    t.byCategory.set(e.category, (t.byCategory.get(e.category) ?? 0) + n(e.amount));
  }
  t.gross = t.sales - t.cogs;
  t.net = t.gross - t.expenses - t.losses;
  return t;
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

/** Change against the previous period; for costs, going up is bad. */
function Change({ now, before, costLike, plain }: { now: number; before: number; costLike?: boolean; plain?: boolean }) {
  if (!before) return <span className="text-muted-foreground text-xs">—</span>;
  const c = ((now - before) / Math.abs(before)) * 100;
  if (Math.abs(c) < 0.05) return <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Minus className="h-3 w-3" /> 0%</span>;
  const good = costLike ? c < 0 : c > 0;
  const Icon = c > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-semibold',
        plain ? (good ? 'text-emerald-600' : 'text-red-600') : cn('rounded-full px-2 py-0.5', good ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'),
      )}
    >
      <Icon className="h-3 w-3" />
      {Math.abs(c) >= 1000 ? '>999' : Math.abs(c).toFixed(1)}%
    </span>
  );
}

function Kpi({
  title,
  value,
  sub,
  icon: Icon,
  tone,
  change,
}: {
  title: string;
  value: string;
  sub?: ReactNode;
  icon: typeof TrendingUp;
  tone: 'blue' | 'emerald' | 'orange' | 'purple' | 'red' | 'slate';
  change?: ReactNode;
}) {
  const tones = {
    blue: 'from-blue-500/10 to-blue-600/5 border-blue-500/20 text-blue-600',
    emerald: 'from-emerald-500/10 to-emerald-600/5 border-emerald-500/20 text-emerald-600',
    orange: 'from-orange-500/10 to-orange-600/5 border-orange-500/20 text-orange-600',
    purple: 'from-purple-500/10 to-purple-600/5 border-purple-500/20 text-purple-600',
    red: 'from-red-500/10 to-red-600/5 border-red-500/20 text-red-600',
    slate: 'from-slate-500/10 to-slate-600/5 border-slate-500/20 text-slate-600',
  };
  return (
    <div className={cn('relative overflow-hidden rounded-lg border bg-card bg-gradient-to-br p-5 shadow-sm max-md:p-4 print:shadow-none', tones[tone])}>
      <Icon className="absolute -right-3 -top-3 h-20 w-20 opacity-10" />
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-2 text-2xl font-bold text-foreground max-md:text-xl">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {change}
        {sub}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Profit & Loss page                                                  */
/* ------------------------------------------------------------------ */

export function ProfitLoss() {
  const [preset, setPreset] = useState<Preset>('this-month');
  const [custom, setCustom] = useState<DateRange | undefined>();
  const [shop, setShop] = useState('');
  const [includeShared, setIncludeShared] = useState(false);
  const shops = useShops();
  // "Now" is fixed when the page opens (and on Refresh), so the period does not move on every redraw.
  const [now, setNow] = useState(() => new Date());
  const range = useMemo(() => rangeFor(preset, custom, now), [preset, custom, now]);
  const key = [range.from.getTime(), range.to.getTime(), shop];

  // Only expenses refresh by themselves: the sales figures are big sums, refreshed with the button.
  const cur = useData(() => loadPnl(range.from, range.to, shop), key, ['expenses']);
  const prev = useData(() => loadPnl(range.prevFrom, range.prevTo, shop), [range.prevFrom.getTime(), range.prevTo.getTime(), shop], ['expenses']);

  const t = useMemo(() => totalsOf(cur.data, shop, includeShared), [cur.data, shop, includeShared]);
  const p = useMemo(() => totalsOf(prev.data, shop, includeShared), [prev.data, shop, includeShared]);
  const shopName = (id: string | null) => (id ? shops.data?.find((s: any) => s.id === id)?.name ?? 'Unknown shop' : 'Shared (all shops)');
  const shopLabel = shop ? shopName(shop) : 'All shops';
  const days = Math.max(1, Math.ceil((Math.min(range.to.getTime(), Date.now()) - range.from.getTime()) / 86400000));

  // Chart and breakdown: by day for short periods, by month for long ones.
  const byMonth = range.to.getTime() - range.from.getTime() > 62 * 86400000;
  const buckets = useMemo(() => {
    const d = cur.data;
    const keys = byMonth
      ? eachMonthOfInterval({ start: range.from, end: range.to }).map((m) => format(m, 'yyyy-MM'))
      : eachDayOfInterval({ start: range.from, end: range.to }).map((x) => format(x, 'yyyy-MM-dd'));
    const m = new Map(keys.map((k) => [k, { key: k, sales: 0, receipts: 0, cogs: 0, expenses: 0, losses: 0 }]));
    const at = (day: string) => m.get(byMonth ? day.slice(0, 7) : day);
    for (const s of d?.sales_days ?? []) {
      const b = at(s.day);
      if (b) (b.sales += n(s.sales)), (b.receipts += n(s.receipts));
    }
    for (const c of d?.cost_days ?? []) {
      const b = at(c.day);
      if (b) b.cogs += n(c.cogs);
    }
    for (const l of d?.loss_days ?? []) {
      const b = at(l.day);
      if (b) b.losses += n(l.value);
    }
    for (const e of d?.expenses ?? []) {
      if (shop && !e.shop_id && !includeShared) continue;
      const b = at(e.day);
      if (b) b.expenses += n(e.amount);
    }
    return [...m.values()].map((b) => {
      const gross = b.sales - b.cogs;
      const net = gross - b.expenses - b.losses;
      const date = new Date((byMonth ? b.key + '-01' : b.key) + 'T00:00:00');
      return { ...b, gross, net, label: byMonth ? format(date, 'MMM yyyy') : format(date, 'EEE d MMM'), tick: byMonth ? format(date, 'MMM yy') : format(date, 'd MMM') };
    });
  }, [cur.data, byMonth, range.from.getTime(), range.to.getTime(), shop, includeShared]); // eslint-disable-line react-hooks/exhaustive-deps

  const products = useMemo(
    () => (cur.data?.products ?? []).map((x) => ({ ...x, profit: n(x.sales) - n(x.cogs), margin: pct(n(x.sales) - n(x.cogs), n(x.sales)) })),
    [cur.data],
  );
  const topProfit = [...products].sort((a, b) => b.profit - a.profit).slice(0, 10);
  const belowCost = products.filter((x) => x.profit < -0.005).sort((a, b) => a.profit - b.profit);
  const lowMargin = products.filter((x) => x.sales >= 5 && x.profit >= 0).sort((a, b) => a.margin - b.margin).slice(0, 10);

  const expenseRows = [...t.byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const prevExpense = (c: string) => p.byCategory.get(c) ?? 0;
  const loading = cur.loading || shops.loading;

  const shopRows = useMemo(() => {
    const own = new Map<string, number>();
    let shared = 0;
    for (const e of cur.data?.expenses ?? []) {
      if (e.shop_id) own.set(e.shop_id, (own.get(e.shop_id) ?? 0) + n(e.amount));
      else shared += n(e.amount);
    }
    const rows = (cur.data?.shops ?? []).map((s) => {
      const gross = n(s.sales) - n(s.cogs);
      const exp = own.get(s.shop_id) ?? 0;
      return { ...s, name: shopName(s.shop_id), gross, margin: pct(gross, n(s.sales)), expenses: exp, net: gross - exp - n(s.losses), share: pct(n(s.sales), t.sales) };
    });
    for (const [id, amount] of own) if (!rows.some((r) => r.shop_id === id)) rows.push({ shop_id: id, receipts: 0, sales: 0, cogs: 0, items: 0, losses: 0, name: shopName(id), gross: 0, margin: 0, expenses: amount, net: -amount, share: 0 });
    return { rows: rows.sort((a, b) => b.net - a.net), shared };
  }, [cur.data, shops.data, t.sales]); // eslint-disable-line react-hooks/exhaustive-deps

  // Plain-language highlights for the owner.
  const highlights = useMemo(() => {
    const h: { tone: 'good' | 'bad' | 'info'; text: ReactNode }[] = [];
    if (!cur.data || !t.sales) return h;
    if (p.sales) {
      const c = ((t.net - p.net) / Math.abs(p.net || 1)) * 100;
      h.push({
        tone: t.net >= p.net ? 'good' : 'bad',
        text: (
          <>
            Net profit is <b>{money(t.net)}</b>, {t.net >= p.net ? 'up' : 'down'} <b>{money(Math.abs(t.net - p.net))}</b>
            {p.net ? ` (${Math.abs(c).toFixed(0)}%)` : ''} on the previous period.
          </>
        ),
      });
    }
    h.push({
      tone: 'info',
      text: (
        <>
          Out of every <b>$1</b> of sales, <b>{Math.round(pct(t.cogs, t.sales))}c</b> paid for the goods
          {t.expenses ? (
            <>
              , <b>{Math.round(pct(t.expenses, t.sales))}c</b> went on running costs
            </>
          ) : null}{' '}
          and <b>{Math.max(0, Math.round(pct(t.net, t.sales)))}c</b> is profit.
        </>
      ),
    });
    const best = topProfit[0];
    if (best) h.push({ tone: 'good', text: <>The most profitable product is <b>{best.product}</b>: {money(best.profit)} from {n(best.qty).toLocaleString()} sold.</> });
    if (!shop && shopRows.rows.length > 1) {
      const top = shopRows.rows[0];
      h.push({ tone: 'good', text: <>The best shop is <b>{top.name}</b>, with {money(top.net)} profit at a {top.margin.toFixed(1)}% margin.</> });
    }
    const cats = (cur.data.categories ?? []).filter((c) => n(c.sales) > 0);
    if (cats.length) {
      const bestCat = [...cats].sort((a, b) => pct(n(b.sales) - n(b.cogs), n(b.sales)) - pct(n(a.sales) - n(a.cogs), n(a.sales)))[0];
      h.push({ tone: 'info', text: <>The category with the best margin is <b>{bestCat.category}</b> ({pctText(n(bestCat.sales) - n(bestCat.cogs), n(bestCat.sales))}).</> });
    }
    if (belowCost.length)
      h.push({
        tone: 'bad',
        text: (
          <>
            <b>{belowCost.length}</b> products sold for less than they cost, losing {money(-belowCost.reduce((s, x) => s + x.profit, 0))}. Check their prices on the Products tab.
          </>
        ),
      });
    if (expenseRows.length) h.push({ tone: 'info', text: <>The biggest running cost is <b>{expenseRows[0][0]}</b>: {money(expenseRows[0][1])} ({pctText(expenseRows[0][1], t.expenses)} of expenses).</> });
    if (t.losses > 0.005) h.push({ tone: 'bad', text: <>Stock worth <b>{money(t.losses)}</b> (at cost) was written off through adjustments and counts.</> });
    return h;
  }, [cur.data, t, p, shop, shopRows]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportCsv = () => {
    const rows: Record<string, any>[] = [
      { Line: 'Sales', 'This period': t.sales.toFixed(2), 'Previous period': p.sales.toFixed(2) },
      { Line: 'Cost of goods sold', 'This period': t.cogs.toFixed(2), 'Previous period': p.cogs.toFixed(2) },
      { Line: 'Gross profit', 'This period': t.gross.toFixed(2), 'Previous period': p.gross.toFixed(2) },
      ...expenseRows.map(([c, v]) => ({ Line: `Expense: ${c}`, 'This period': v.toFixed(2), 'Previous period': prevExpense(c).toFixed(2) })),
      { Line: 'Total expenses', 'This period': t.expenses.toFixed(2), 'Previous period': p.expenses.toFixed(2) },
      { Line: 'Stock losses', 'This period': t.losses.toFixed(2), 'Previous period': p.losses.toFixed(2) },
      { Line: 'Net profit', 'This period': t.net.toFixed(2), 'Previous period': p.net.toFixed(2) },
      {},
      ...buckets.map((b) => ({
        Line: b.label,
        Sales: b.sales.toFixed(2),
        'Cost of goods': b.cogs.toFixed(2),
        'Gross profit': b.gross.toFixed(2),
        Expenses: b.expenses.toFixed(2),
        'Stock losses': b.losses.toFixed(2),
        'Net profit': b.net.toFixed(2),
      })),
    ];
    downloadCsv(`profit_and_loss_${format(range.from, 'yyyy-MM-dd')}_${format(range.to, 'yyyy-MM-dd')}.csv`, rows);
  };

  /* ---------- statement lines ---------- */
  const Row = ({ label, now, before, costLike, strong, indent, total, note }: { label: ReactNode; now: number; before: number; costLike?: boolean; strong?: boolean; indent?: boolean; total?: 'gross' | 'net'; note?: ReactNode }) => (
    <TableRow className={cn(total && 'bg-muted/40 hover:bg-muted/40', total === 'net' && 'border-t-2 border-foreground/20')}>
      <TableCell className={cn('py-3', indent && 'pl-8 max-md:pl-5', (strong || total) && 'font-semibold', total === 'net' && 'text-base')}>
        {label}
        {note && <div className="text-xs font-normal text-muted-foreground">{note}</div>}
      </TableCell>
      <TableCell className={cn('py-3 text-right tabular-nums', (strong || total) && 'font-semibold', total === 'net' && 'text-base', total && (now >= 0 ? 'text-emerald-700' : 'text-red-600'))}>
        {costLike && now ? `(${money(now)})` : money(now)}
      </TableCell>
      <TableCell className="py-3 text-right tabular-nums text-muted-foreground max-md:hidden">{t.sales ? pctText(now, t.sales) : '—'}</TableCell>
      <TableCell className="py-3 text-right tabular-nums text-muted-foreground max-lg:hidden">{costLike && before ? `(${money(before)})` : money(before)}</TableCell>
      <TableCell className="py-3 text-right">
        <Change now={now} before={before} costLike={costLike} plain />
      </TableCell>
    </TableRow>
  );
  const Section = ({ children }: { children: ReactNode }) => (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={5} className="pt-5 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  );

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Profit & Loss"
          description="What the business earned, what it spent, and what is left: compared with the period before"
          actions={
            <>
              <Button variant="outline" onClick={() => setNow(new Date())} disabled={cur.loading}>
                <RefreshCw className={cn('h-4 w-4', cur.loading && 'animate-spin')} /> Refresh
              </Button>
              <Button variant="outline" onClick={() => window.print()} disabled={loading}>
                <Printer className="h-4 w-4" /> Print / PDF
              </Button>
              <ExportButton onClick={exportCsv} />
            </>
          }
        />
        <FilterBar>
          <FilterSelect label="Period:" value={preset} onChange={(v) => setPreset((v || 'this-month') as Preset)} options={PRESETS} />
          {preset === 'custom' && <DateRangePicker value={custom} onChange={setCustom} className="max-md:col-span-2 max-md:w-full" />}
          <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
          {shop && (
            <label className="flex items-center gap-2 text-sm max-md:col-span-2">
              <Switch checked={includeShared} onCheckedChange={setIncludeShared} /> Include shared expenses
            </label>
          )}
          <span className="ml-auto flex items-center gap-2 text-sm text-muted-foreground max-md:col-span-2 max-md:ml-0">
            <CalendarRange className="h-4 w-4" />
            {spanLabel(range.from, range.to)} <span className="opacity-60">vs {spanLabel(range.prevFrom, range.prevTo)}</span>
          </span>
        </FilterBar>
      </div>

      {/* Heading on paper only */}
      <div className="hidden print:block mb-6">
        <h1 className="text-2xl font-bold">Shalom — Profit &amp; Loss Statement</h1>
        <p className="text-sm">
          {shopLabel} · {spanLabel(range.from, range.to)} · compared with {spanLabel(range.prevFrom, range.prevTo)}
        </p>
        <p className="text-xs text-muted-foreground">Printed {format(new Date(), 'd MMM yyyy, HH:mm')}</p>
      </div>

      <ErrorNote error={cur.error || prev.error} />

      {loading && !cur.data ? (
        <Card className="flex h-72 flex-col items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="text-sm">Adding up {preset === 'this-year' || preset === 'last-12' ? 'a year of' : 'the'} sales…</p>
        </Card>
      ) : (
        <div className={cn('space-y-6 transition-opacity', cur.loading && 'opacity-60')}>
          {!t.expenses && !(shop && t.shared) && (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 max-md:flex-col max-md:items-stretch print:hidden">
              <p>
                <b>No expenses entered for this period.</b> Rent, wages, electricity and other running costs are not taken off yet, so net profit shows only
                goods and stock losses. Enter them to see the true profit.
              </p>
              <Button asChild size="sm" className="shrink-0">
                <Link to="/reports/expenses">Enter expenses</Link>
              </Button>
            </div>
          )}

          {/* KPI cards */}
          <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-6 max-md:grid-cols-2 max-md:gap-3 print:grid-cols-3">
            <Kpi title="Sales" value={money(t.sales)} icon={Banknote} tone="blue" change={<Change now={t.sales} before={p.sales} />} sub={`${t.receipts.toLocaleString()} receipts`} />
            <Kpi title="Cost of goods" value={money(t.cogs)} icon={Package} tone="slate" change={<Change now={t.cogs} before={p.cogs} costLike />} sub={`${t.items.toLocaleString()} items`} />
            <Kpi title="Gross profit" value={money(t.gross)} icon={TrendingUp} tone="emerald" change={<Change now={t.gross} before={p.gross} />} sub={`${pctText(t.gross, t.sales)} margin`} />
            <Kpi title="Expenses" value={money(t.expenses)} icon={Wallet} tone="orange" change={<Change now={t.expenses} before={p.expenses} costLike />} sub={t.expenses ? `${pctText(t.expenses, t.sales)} of sales` : 'none entered'} />
            <Kpi title="Net profit" value={money(t.net)} icon={PiggyBank} tone={t.net >= 0 ? 'purple' : 'red'} change={<Change now={t.net} before={p.net} />} sub={`${pctText(t.net, t.sales)} net margin`} />
            <Kpi title="Average day" value={money(t.sales / days)} icon={Receipt} tone="blue" sub={<>profit {money(t.net / days)} · avg sale {money(t.receipts ? t.sales / t.receipts : 0)}</>} />
          </div>

          {/* Where each dollar goes */}
          {t.sales > 0 && (
            <Card className="p-5 print:break-inside-avoid">
              <div className="mb-3 flex items-center justify-between max-md:flex-col max-md:items-start max-md:gap-1">
                <h3 className="font-semibold">Where each dollar of sales goes</h3>
                <span className="text-xs text-muted-foreground">{money(t.sales)} in sales</span>
              </div>
              <div className="flex h-9 w-full overflow-hidden rounded-md text-xs font-semibold text-white">
                {[
                  { v: t.cogs, c: 'bg-slate-500', l: 'Goods' },
                  { v: t.expenses, c: 'bg-orange-500', l: 'Expenses' },
                  { v: Math.max(0, t.losses), c: 'bg-red-500', l: 'Losses' },
                  { v: Math.max(0, t.net), c: 'bg-emerald-500', l: 'Profit' },
                ]
                  .filter((s) => s.v > 0)
                  .map((s) => (
                    <div key={s.l} className={cn('flex items-center justify-center overflow-hidden whitespace-nowrap px-1', s.c)} style={{ width: `${pct(s.v, Math.max(t.sales, t.cogs + t.expenses + Math.max(0, t.losses)))}%` }} title={`${s.l}: ${money(s.v)}`}>
                      {pct(s.v, t.sales) >= 7 ? `${s.l} ${Math.round(pct(s.v, t.sales))}%` : ''}
                    </div>
                  ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-500" />Goods {money(t.cogs)}</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-orange-500" />Expenses {money(t.expenses)}</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />Stock losses {money(t.losses)}</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />Net profit {money(t.net)}</span>
              </div>
            </Card>
          )}

          <div className="grid gap-6 xl:grid-cols-5">
            {/* The statement */}
            <Card className="overflow-hidden xl:col-span-3 print:break-inside-avoid">
              <div className="flex items-center justify-between border-b p-5 max-md:p-4">
                <div>
                  <h3 className="font-semibold">Statement</h3>
                  <p className="text-xs text-muted-foreground">{shopLabel} · {spanLabel(range.from, range.to)}</p>
                </div>
                <Pill tone={t.net >= 0 ? 'green' : 'red'}>{t.net >= 0 ? 'Profit' : 'Loss'}</Pill>
              </div>
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead />
                    <TableHead className="text-right">This period</TableHead>
                    <TableHead className="text-right max-md:hidden">% of sales</TableHead>
                    <TableHead className="text-right max-lg:hidden">Previous</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <Section>Income</Section>
                  <Row label="Sales" indent now={t.sales} before={p.sales} note={`${t.receipts.toLocaleString()} receipts, ${t.items.toLocaleString()} items`} />
                  <Section>Cost of sales</Section>
                  <Row label="Cost of goods sold" indent costLike now={t.cogs} before={p.cogs} note="What the goods sold cost you, at the cost price when sold" />
                  <Row label="Gross profit" total="gross" now={t.gross} before={p.gross} note={`${pctText(t.gross, t.sales)} gross margin`} />
                  <Section>Running expenses</Section>
                  {expenseRows.length === 0 && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={5} className="pl-8 text-sm text-muted-foreground max-md:pl-5">
                        None entered.{' '}
                        <Link to="/reports/expenses" className="text-primary underline print:hidden">
                          Enter expenses
                        </Link>
                      </TableCell>
                    </TableRow>
                  )}
                  {expenseRows.map(([c, v]) => (
                    <Row key={c} label={c} indent costLike now={v} before={prevExpense(c)} />
                  ))}
                  {expenseRows.length > 1 && <Row label="Total expenses" strong costLike now={t.expenses} before={p.expenses} />}
                  {shop && t.shared > 0 && !includeShared && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={5} className="pl-8 text-xs text-muted-foreground max-md:pl-5">
                        Shared expenses of {money(t.shared)} are not included. Switch on "Include shared expenses" to count them.
                      </TableCell>
                    </TableRow>
                  )}
                  <Section>Stock</Section>
                  <Row label="Stock losses" indent costLike now={t.losses} before={p.losses} note="Stock removed in adjustments and counts, less stock found, at cost" />
                  <Row label="Net profit" total="net" now={t.net} before={p.net} note={`${pctText(t.net, t.sales)} net margin`} />
                </TableBody>
              </Table>
            </Card>

            {/* Highlights */}
            <Card className="p-5 xl:col-span-2 print:break-inside-avoid">
              <h3 className="mb-4 flex items-center gap-2 font-semibold">
                <Lightbulb className="h-4 w-4 text-amber-500" /> Highlights
              </h3>
              {highlights.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sales in this period.</p>
              ) : (
                <ul className="space-y-3">
                  {highlights.map((h, i) => (
                    <li key={i} className="flex gap-3 text-sm">
                      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', h.tone === 'good' ? 'bg-emerald-500' : h.tone === 'bad' ? 'bg-red-500' : 'bg-blue-500')} />
                      <span>{h.text}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-6 grid grid-cols-2 gap-3 border-t pt-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Stock on hand (at cost, today)</p>
                  <p className="font-semibold">{money(cur.data?.stock_value)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Days of sales it covers</p>
                  <p className="font-semibold">{t.cogs ? Math.round(n(cur.data?.stock_value) / (t.cogs / days)) : '—'}</p>
                </div>
              </div>
              {n(cur.data?.no_cost.lines) > 0 && (
                <p className="mt-4 rounded-md bg-amber-50 p-3 text-xs text-amber-900">
                  {cur.data!.no_cost.lines} sale lines ({money(cur.data!.no_cost.sales)}) were for products with no cost price, so their profit is overstated. Set the cost on the Products page.
                </p>
              )}
            </Card>
          </div>

          {/* Trend chart */}
          <Card className="p-5 print:break-inside-avoid">
            <div className="mb-4 flex items-center justify-between max-md:flex-col max-md:items-start">
              <h3 className="font-semibold">{byMonth ? 'Month by month' : 'Day by day'}</h3>
              <span className="text-xs text-muted-foreground">Bars: sales and all costs · Line: net profit</span>
            </div>
            <div className="h-80 max-md:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={buckets} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="tick" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} />
                  <YAxis tickFormatter={short} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={52} />
                  <Tooltip
                    formatter={(v: any, name: any) => [money(v), name]}
                    labelFormatter={(_l: any, items: any) => items?.[0]?.payload?.label ?? ''}
                    contentStyle={{ borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar isAnimationActive={false} dataKey="sales" name="Sales" fill="#3b82f6" radius={[3, 3, 0, 0]} maxBarSize={36} />
                  <Bar isAnimationActive={false} dataKey="cogs" name="Cost of goods" stackId="c" fill="#94a3b8" maxBarSize={36} />
                  <Bar isAnimationActive={false} dataKey="expenses" name="Expenses" stackId="c" fill="#f97316" radius={[3, 3, 0, 0]} maxBarSize={36} />
                  <Line isAnimationActive={false} type="monotone" dataKey="net" name="Net profit" stroke="#10b981" strokeWidth={2.5} dot={buckets.length <= 31} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Breakdowns */}
          <Tabs defaultValue="periods" className="print:hidden">
            <TabsList className="mb-4 flex-wrap h-auto max-md:grid max-md:grid-cols-2">
              <TabsTrigger value="periods">{byMonth ? 'By month' : 'By day'}</TabsTrigger>
              <TabsTrigger value="shops" disabled={!!shop}>
                By shop
              </TabsTrigger>
              <TabsTrigger value="categories">By category</TabsTrigger>
              <TabsTrigger value="products">Products</TabsTrigger>
              <TabsTrigger value="expenses">Expenses &amp; losses</TabsTrigger>
            </TabsList>

            <TabsContent value="periods">
              <DataTable
                rows={[...buckets].reverse().filter((b) => b.sales || b.expenses || b.losses)}
                rowKey={(b) => b.key}
                empty="No sales in this period."
                columns={[
                  { key: 'p', header: byMonth ? 'Month' : 'Day', cell: (b) => <span className="font-medium">{b.label}</span> },
                  { key: 'r', header: 'Receipts', align: 'right', cell: (b) => b.receipts.toLocaleString() },
                  { key: 's', header: 'Sales', align: 'right', cell: (b) => money(b.sales) },
                  { key: 'c', header: 'Cost of goods', align: 'right', cell: (b) => money(b.cogs) },
                  { key: 'g', header: 'Gross profit', align: 'right', cell: (b) => money(b.gross) },
                  { key: 'e', header: 'Expenses', align: 'right', cell: (b) => (b.expenses ? money(b.expenses) : '—') },
                  { key: 'l', header: 'Stock losses', align: 'right', cell: (b) => (b.losses ? money(b.losses) : '—') },
                  { key: 'n', header: 'Net profit', align: 'right', cell: (b) => <span className={cn('font-semibold', b.net >= 0 ? 'text-emerald-700' : 'text-red-600')}>{money(b.net)}</span> },
                  { key: 'm', header: 'Net margin', align: 'right', cell: (b) => pctText(b.net, b.sales) },
                ]}
              />
            </TabsContent>

            <TabsContent value="shops">
              <DataTable
                rows={shopRows.rows}
                rowKey={(s) => s.shop_id}
                empty="No sales in this period."
                columns={[
                  { key: 'n', header: 'Shop', cell: (s) => <span className="flex items-center gap-2 font-medium"><Store className="h-4 w-4 text-muted-foreground" />{s.name}</span> },
                  {
                    key: 'sh',
                    header: 'Share of sales',
                    cell: (s) => (
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-muted max-md:w-16">
                          <div className="h-full bg-blue-500" style={{ width: `${s.share}%` }} />
                        </div>
                        <span className="text-xs text-muted-foreground">{s.share.toFixed(1)}%</span>
                      </div>
                    ),
                  },
                  { key: 's', header: 'Sales', align: 'right', cell: (s) => money(s.sales) },
                  { key: 'g', header: 'Gross profit', align: 'right', cell: (s) => money(s.gross) },
                  { key: 'm', header: 'Margin', align: 'right', cell: (s) => `${s.margin.toFixed(1)}%` },
                  { key: 'e', header: 'Own expenses', align: 'right', cell: (s) => (s.expenses ? money(s.expenses) : '—') },
                  { key: 'l', header: 'Stock losses', align: 'right', cell: (s) => (n(s.losses) ? money(s.losses) : '—') },
                  { key: 'p', header: 'Shop profit', align: 'right', cell: (s) => <span className={cn('font-semibold', s.net >= 0 ? 'text-emerald-700' : 'text-red-600')}>{money(s.net)}</span> },
                ]}
              />
              {shopRows.shared > 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Shared expenses of <b>{money(shopRows.shared)}</b> (not linked to one shop) are taken off the business total, not off any shop.
                </p>
              )}
            </TabsContent>

            <TabsContent value="categories">
              <DataTable
                rows={(cur.data?.categories ?? []).map((c) => ({ ...c, profit: n(c.sales) - n(c.cogs) }))}
                rowKey={(c) => c.category}
                empty="No sales in this period."
                columns={[
                  { key: 'c', header: 'Category', cell: (c) => <span className="font-medium">{c.category}</span> },
                  { key: 'p', header: 'Products', align: 'right', cell: (c) => c.products },
                  { key: 'q', header: 'Items sold', align: 'right', cell: (c) => n(c.qty).toLocaleString() },
                  { key: 's', header: 'Sales', align: 'right', cell: (c) => money(c.sales) },
                  { key: 'k', header: 'Cost', align: 'right', cell: (c) => money(c.cogs) },
                  { key: 'g', header: 'Gross profit', align: 'right', cell: (c) => <span className="font-semibold text-emerald-700">{money(c.profit)}</span> },
                  {
                    key: 'm',
                    header: 'Margin',
                    cell: (c) => {
                      const m = pct(c.profit, n(c.sales));
                      return (
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-muted">
                            <div className={cn('h-full', m < 10 ? 'bg-red-500' : m < 20 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, Math.max(0, m * 2))}%` }} />
                          </div>
                          <span className="text-xs">{m.toFixed(1)}%</span>
                        </div>
                      );
                    },
                  },
                  { key: 'sh', header: 'Share of profit', align: 'right', cell: (c) => pctText(c.profit, t.gross) },
                ]}
              />
            </TabsContent>

            <TabsContent value="products">
              <div className="grid gap-6 xl:grid-cols-2">
                <ProductTable title="Most profitable" rows={topProfit} />
                <ProductTable title="Lowest margin (still profitable)" rows={lowMargin} />
              </div>
              <div className="mt-6">
                <ProductTable title={`Sold below cost (${belowCost.length})`} rows={belowCost} empty="No product sold for less than it cost. Well done." />
              </div>
            </TabsContent>

            <TabsContent value="expenses">
              <div className="grid gap-6 xl:grid-cols-2">
                <Card className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-semibold">Expenses by category</h3>
                    <Button asChild variant="outline" size="sm">
                      <Link to="/reports/expenses">Manage expenses</Link>
                    </Button>
                  </div>
                  {expenseRows.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No expenses entered for this period.</p>
                  ) : (
                    <div className="space-y-3">
                      {expenseRows.map(([c, v]) => (
                        <div key={c}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span>{c}</span>
                            <span className="font-medium">
                              {money(v)} <span className="text-xs text-muted-foreground">({pctText(v, t.expenses)})</span>
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div className="h-full bg-orange-500" style={{ width: `${pct(v, expenseRows[0][1])}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
                <Card className="p-5">
                  <h3 className="mb-3 font-semibold">Stock losses</h3>
                  {(cur.data?.losses ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No stock was written off in this period.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>From</TableHead>
                          <TableHead className="text-right">Removed</TableHead>
                          <TableHead className="text-right">Found</TableHead>
                          <TableHead className="text-right">Net loss</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {cur.data!.losses.map((l) => (
                          <TableRow key={l.type}>
                            <TableCell>
                              {l.type === 'Stock Count' ? 'Inventory counts' : 'Stock adjustments'}
                              <div className="text-xs text-muted-foreground">{l.lines} changes</div>
                            </TableCell>
                            <TableCell className="text-right">{money(l.lost)}</TableCell>
                            <TableCell className="text-right">{money(l.found)}</TableCell>
                            <TableCell className="text-right font-semibold">{money(l.value)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                  <p className="mt-3 text-xs text-muted-foreground">Valued at each product's current cost price. See the details under Inventory → Inventory History.</p>
                </Card>
              </div>
            </TabsContent>
          </Tabs>

          <p className="text-xs text-muted-foreground print:mt-4">
            Sales are the till receipts for {shopLabel.toLowerCase()} on Zimbabwe time. Cost of goods uses each product's cost price at the moment it was sold.
            Expenses are the ones entered under Reports → Expenses.
          </p>
        </div>
      )}
    </>
  );
}

function ProductTable({ title, rows, empty = 'Nothing to show.' }: { title: string; rows: { product_id: string; product: string; category: string; qty: number; sales: number; cogs: number; profit: number; margin: number }[]; empty?: string }) {
  return (
    <div>
      <h3 className="mb-3 font-semibold">{title}</h3>
      <DataTable
        rows={rows}
        rowKey={(x) => x.product_id ?? x.product}
        empty={empty}
        columns={[
          { key: 'p', header: 'Product', cell: (x) => (<span className="font-medium">{x.product}<span className="block text-xs font-normal text-muted-foreground">{x.category}</span></span>) },
          { key: 'q', header: 'Sold', align: 'right', cell: (x) => n(x.qty).toLocaleString() },
          { key: 's', header: 'Sales', align: 'right', cell: (x) => money(x.sales) },
          { key: 'g', header: 'Profit', align: 'right', cell: (x) => <span className={cn('font-semibold', x.profit >= 0 ? 'text-emerald-700' : 'text-red-600')}>{money(x.profit)}</span> },
          { key: 'm', header: 'Margin', align: 'right', cell: (x) => `${x.margin.toFixed(1)}%` },
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Expenses                                                            */
/* ------------------------------------------------------------------ */

function lastMonths(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const d = subMonths(new Date(), i);
    return { value: format(d, 'yyyy-MM'), label: format(d, 'MMMM yyyy') };
  });
}

function ExpenseSummary() {
  const month = format(new Date(), 'yyyy-MM');
  const last = format(subMonths(new Date(), 1), 'yyyy-MM');
  const list = useData(async () => {
    const { data, error } = await supabase.from('expenses').select('expense_date, amount, category, shop_id, description, payment_method, reference, recurring').gte('expense_date', last + '-01');
    if (error) throw error;
    return data ?? [];
  }, [], ['expenses']);
  const [busy, setBusy] = useState(false);
  const sum = (m: string) => (list.data ?? []).filter((e: any) => e.expense_date.startsWith(m)).reduce((s: number, e: any) => s + n(e.amount), 0);
  const recurringLast = (list.data ?? []).filter((e: any) => e.recurring && e.expense_date.startsWith(last));
  const recurringNow = (list.data ?? []).filter((e: any) => e.recurring && e.expense_date.startsWith(month));

  const copyRecurring = async () => {
    if (!recurringLast.length) return toast.error('Last month has no expenses marked as monthly');
    if (recurringNow.length && !confirm(`This month already has ${recurringNow.length} monthly expenses. Copy last month's again anyway?`)) return;
    if (!recurringNow.length && !confirm(`Copy ${recurringLast.length} monthly expenses from last month into this month, on the same days?`)) return;
    setBusy(true);
    const end = endOfMonth(new Date()).getDate();
    const rows = recurringLast.map((e: any) => ({
      ...e,
      expense_date: `${month}-${String(Math.min(Number(e.expense_date.slice(8, 10)), end)).padStart(2, '0')}`,
    }));
    const { error } = await supabase.from('expenses').insert(rows);
    setBusy(false);
    if (error) return toast.error(friendly(error));
    toast.success(`${rows.length} expenses copied into this month`);
  };

  return (
    <div className="mb-6 grid gap-4 md:grid-cols-3">
      <Card className="p-5">
        <p className="text-sm text-muted-foreground">This month</p>
        <p className="mt-1 text-2xl font-bold">{money(sum(month))}</p>
        <div className="mt-1">
          <Change now={sum(month)} before={sum(last)} costLike />
        </div>
      </Card>
      <Card className="p-5">
        <p className="text-sm text-muted-foreground">Last month</p>
        <p className="mt-1 text-2xl font-bold">{money(sum(last))}</p>
      </Card>
      <Card className="flex flex-col justify-between gap-3 p-5">
        <p className="text-sm text-muted-foreground">
          Monthly costs such as rent and wages: tick <b>Repeats every month</b>, then copy them each new month.
        </p>
        <Button variant="outline" onClick={copyRecurring} disabled={busy || list.loading}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />} Copy last month's monthly costs ({recurringLast.length})
        </Button>
      </Card>
    </div>
  );
}

export function Expenses() {
  const shops = useShops();
  const shopName = (id: string | null) => (id ? shops.data?.find((s: any) => s.id === id)?.name ?? '—' : 'All shops (shared)');
  return (
    <CrudPage
      title="Expenses"
      description={
        <>
          Rent, wages, electricity and other running costs. They are taken off on the{' '}
          <Link to="/reports/profit-loss" className="text-primary underline">
            Profit &amp; Loss
          </Link>{' '}
          statement.
        </>
      }
      table="expenses"
      noun="expense"
      order={{ column: 'expense_date', ascending: false }}
      headerExtra={<ExpenseSummary />}
      searchKeys={['description', 'category', 'reference']}
      filters={[
        { key: 'month', label: 'Month:', options: [{ value: '', label: 'All' }, ...lastMonths(12)], match: (r, v) => String(r.expense_date).startsWith(v) },
        { key: 'category', label: 'Category:', options: [{ value: '', label: 'All' }, ...EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))] },
        {
          key: 'shop_id',
          label: 'Shop:',
          options: [{ value: '', label: 'All' }, { value: 'shared', label: 'Shared only' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))],
          match: (r, v) => (v === 'shared' ? !r.shop_id : r.shop_id === v),
        },
      ]}
      defaults={{ expense_date: format(new Date(), 'yyyy-MM-dd'), category: 'Rent', shop_id: '', payment_method: 'USD Cash', recurring: false }}
      columns={[
        { key: 'd', header: 'Date', cell: (e: any) => dateOnly(e.expense_date + 'T00:00:00') },
        {
          key: 'c',
          header: 'Category',
          cell: (e: any) => (
            <span className="font-medium">
              {e.category}
              {e.recurring && <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">MONTHLY</span>}
            </span>
          ),
        },
        { key: 'desc', header: 'Description', cell: (e: any) => e.description || '—' },
        { key: 's', header: 'Shop', cell: (e: any) => shopName(e.shop_id) },
        { key: 'pm', header: 'Paid by', cell: (e: any) => [e.payment_method, e.reference].filter(Boolean).join(' · ') || '—' },
        { key: 'a', header: 'Amount', align: 'right', cell: (e: any) => <span className="font-semibold">{money(e.amount)}</span> },
      ]}
      fields={[
        { key: 'expense_date', label: 'Date', type: 'date', required: true },
        { key: 'amount', label: 'Amount ($)', type: 'number', step: '0.01', required: true },
        { key: 'category', label: 'Category', type: 'select', options: EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c })), required: true },
        { key: 'shop_id', label: 'Shop', type: 'select', options: [{ value: '', label: 'All shops (shared)' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))], help: 'Leave as "All shops" for costs shared by the business, such as the accountant.' },
        { key: 'description', label: 'Description', full: true, placeholder: 'e.g. December rent, CHINHAMO 1' },
        { key: 'payment_method', label: 'Paid by', type: 'select', options: ['USD Cash', 'ZiG Cash', 'Bank transfer', 'Ecocash', 'Swipe', 'Other'].map((v) => ({ value: v, label: v })) },
        { key: 'reference', label: 'Receipt / reference no.' },
        { key: 'recurring', label: 'Repeats every month', type: 'switch' },
      ]}
      toRow={(f) => {
        const amount = Number(f.amount);
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount above 0');
        return {
          expense_date: f.expense_date,
          amount: Math.round(amount * 100) / 100,
          category: f.category,
          shop_id: f.shop_id || null,
          description: f.description?.trim() || null,
          payment_method: f.payment_method || null,
          reference: f.reference?.trim() || null,
          recurring: !!f.recurring,
          updated_at: new Date().toISOString(),
        };
      }}
    />
  );
}
