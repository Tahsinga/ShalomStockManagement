import { useCallback, useEffect, useRef, useState } from 'react';
import { format, formatDistanceToNow } from 'date-fns';
import {
  Activity,
  CircleCheck,
  DollarSign,
  TrendingUp,
  Package,
  Percent,
  History,
  ShoppingCart,
  CircleAlert,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { supabase, selfHosted } from '@/lib/supabase';
import { useLiveRefresh } from '@/lib/live';
import { loadShops } from '@/lib/data';
import { cn } from '@/lib/utils';
import { periodRange, PERIOD_OPTIONS, r2, formatCurrency, type Period } from '@/lib/periods';
import { downloadCsv } from '@/lib/format';
import { PageHeader, ExportButton, FilterBar, FilterSelect, StatCard } from '@/components/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/misc';

const HOURS = ['6am', '7am', '8am', '9am', '10am', '11am', '12pm', '1pm', '2pm', '3pm', '4pm', '5pm', '6pm', '7pm', '8pm', '9pm'];
const hourKey = (d: Date) => format(d, 'ha').toLowerCase();

/** Pages through a table 1000 rows at a time between two timestamps. */
async function pagedRange(table: string, select: string, col: string, from: Date, to: Date, shopId: string | null) {
  let out: any[] = [];
  for (let page = 0; ; page++) {
    let q = supabase
      .from(table)
      .select(select)
      .gte(col, from.toISOString())
      .lte(col, to.toISOString())
      .order('id', { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (shopId) q = q.eq('shop_id', shopId);
    const { data, error } = await q;
    if (error) {
      console.error(`${table} fetch error`, error);
      break;
    }
    if (!data || data.length === 0) break;
    out = out.concat(data);
    if (data.length < 1000) break;
  }
  return out;
}

type Stats = {
  grossSales: number;
  costOfSales: number;
  grossProfit: number;
  syncedTotal: number;
  todaySales: number;
  discount: number;
  refunds: number;
  deductions: number;
};

export default function Dashboard() {
  const [shops, setShops] = useState<any[]>([]);
  const [shop, setShop] = useState('all');
  const [period, setPeriod] = useState<Period>('today');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats>({
    grossSales: 0,
    costOfSales: 0,
    grossProfit: 0,
    syncedTotal: 0,
    todaySales: 0,
    discount: 0,
    refunds: 0,
    deductions: 0,
  });
  const [trend, setTrend] = useState<{ name: string; sales: number }[]>([]);
  const [byHour, setByHour] = useState<{ hour: string; sales: number }[]>([]);
  const [top, setTop] = useState<{ item: string; total: number }[]>([]);

  useEffect(() => {
    loadShops().then(setShops).catch(console.error);
  }, []);

  // quiet = background refresh from a live update: keep the current numbers on screen
  const loadSeq = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const seq = ++loadSeq.current; // a slower, older answer must not replace a newer one
    if (!quiet) setLoading(true);
    try {
      const range = periodRange(period);
      const today = periodRange('today');
      const shopId = shop !== 'all' ? shop : null;
      const from = range.from < today.from ? range.from : today.from;
      const to = range.to > today.to ? range.to : today.to;

      // Our server adds the sales up (one small answer); Supabase sends every row to add up here.
      let summary: { sales: any[]; cost: number; top: { item: string; total: number }[] } | null = null;
      if (selfHosted) {
        const { data, error } = await supabase.rpc('dashboard_stats', {
          p_from: range.from.toISOString(),
          p_to: range.to.toISOString(),
          s_from: from.toISOString(),
          s_to: to.toISOString(),
          p_shop: shopId,
        });
        if (error) throw error;
        summary = data;
      }
      if (loadSeq.current !== seq) return;

      const [receipts, items] = summary ? [summary.sales, []] : await Promise.all([
        pagedRange('transaction_receipts', 'id, amount, date_time, shop_id, sale_id', 'date_time', from, to, shopId),
        pagedRange(
          'sale_items_with_costs',
          'id, product_id, product_name, quantity, unit_price, cost',
          'sale_date',
          range.from,
          range.to,
          shopId,
        ),
      ]);

      let gross = 0;
      let todayTotal = 0;
      const hours: Record<string, number> = {};
      for (const r of receipts) {
        const amt = Number(r.amount || 0);
        const d = new Date(r.date_time);
        if (d >= range.from && d <= range.to) gross = r2(gross + amt);
        if (d >= today.from && d <= today.to) {
          hours[hourKey(d)] = r2((hours[hourKey(d)] || 0) + amt);
          todayTotal = r2(todayTotal + amt);
        }
      }

      let cost = Number(summary?.cost ?? 0);
      const prod: Record<string, number> = {};
      for (const it of items) {
        const line = r2(Number(it.unit_price) * Number(it.quantity));
        cost = r2(cost + r2(Number(it.cost || 0) * Number(it.quantity)));
        const name = it.product_name || 'Unknown Product';
        prod[name] = r2((prod[name] || 0) + line);
      }

      // Trend: by hour for one day, by weekday for weeks, Sun–Sat totals for months.
      const inRange = receipts.filter((r) => {
        const d = new Date(r.date_time);
        return d >= range.from && d <= range.to;
      });
      let points: { name: string; sales: number }[] = [];
      if (period === 'today' || period === 'yesterday') {
        const h: Record<string, number> = {};
        for (const r of inRange) {
          const k = hourKey(new Date(r.date_time));
          h[k] = r2((h[k] || 0) + Number(r.amount || 0));
        }
        points = HOURS.map((name) => ({ name, sales: h[name] || 0 }));
      } else if (period === 'this-week' || period === 'last-week') {
        const d: Record<string, number> = {};
        for (const r of inRange) {
          const k = format(new Date(r.date_time), 'yyyy-MM-dd');
          d[k] = r2((d[k] || 0) + Number(r.amount || 0));
        }
        points = [];
        for (let x = new Date(range.from); x <= range.to; x.setDate(x.getDate() + 1)) {
          points.push({ name: format(x, 'EEE'), sales: d[format(x, 'yyyy-MM-dd')] || 0 });
        }
      } else {
        const w: Record<string, number> = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 };
        for (const r of inRange) {
          const k = format(new Date(r.date_time), 'EEE');
          w[k] = r2(w[k] + Number(r.amount || 0));
        }
        points = Object.entries(w).map(([name, sales]) => ({ name, sales }));
      }

      setTrend(points);
      setByHour(HOURS.map((hour) => ({ hour, sales: hours[hour] || 0 })));
      setStats({
        grossSales: gross,
        costOfSales: cost,
        grossProfit: r2(gross - cost),
        syncedTotal: gross,
        todaySales: todayTotal,
        discount: 0,
        refunds: 0,
        deductions: 0,
      });
      setTop(
        summary?.top ?? Object.entries(prod)
          .map(([item, total]) => ({ item, total }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 5),
      );
    } catch (e) {
      console.error('Dashboard calculation error', e);
    } finally {
      if (loadSeq.current === seq) setLoading(false);
    }
  }, [shop, period]);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh as soon as a till syncs a sale or products/costs change.
  useLiveRefresh(['transaction_receipts', 'sale_items', 'sales', 'products'], () => load(true));

  const margin = stats.grossSales > 0 ? Math.round((stats.grossProfit / stats.grossSales) * 100) : 0;
  const tooltipStyle = { backgroundColor: 'hsl(var(--background))', borderColor: 'hsl(var(--border))', borderRadius: '8px' };

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Overview of your business performance"
        actions={
          <div className="flex gap-2">
            <ExportButton
              onClick={() => downloadCsv('dashboard_top_selling.csv', top.map((t) => ({ Product: t.item, Sales: formatCurrency(t.total) })))}
            />
          </div>
        }
      />
      <FilterBar>
        <FilterSelect
          label="Shop:"
          value={shop === 'all' ? '' : shop}
          onChange={(v) => setShop(v || 'all')}
          options={[{ value: '', label: 'All Shops' }, ...shops.map((s) => ({ value: s.id, label: s.name }))]}
        />
        <FilterSelect label="Time:" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIOD_OPTIONS} />
      </FilterBar>

      <div className="mb-6">
        <SyncHealth shops={shops} />
      </div>

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <div className="grid gap-4 max-md:grid-cols-2 max-md:gap-3 md:grid-cols-2 lg:grid-cols-4 mb-6">
            <StatCard title="Gross Sales" value={formatCurrency(stats.grossSales)} icon={DollarSign} note="By transaction date" />
            <StatCard title="Money Received" value={formatCurrency(stats.syncedTotal)} icon={TrendingUp} note="By sync date (Cashier Balance)" />
            <StatCard title="Cost of Sales" value={formatCurrency(stats.costOfSales)} icon={Package} />
            <StatCard
              title="Gross Profit"
              value={formatCurrency(stats.grossProfit)}
              icon={Percent}
              note={`${stats.grossProfit > 0 ? '+' : '-'}${Math.abs(margin)}% from last period`}
              noteClass={stats.grossProfit > 0 ? 'text-success' : 'text-destructive'}
            />
          </div>
          <div className="grid gap-4 max-md:grid-cols-2 max-md:gap-3 md:grid-cols-2 lg:grid-cols-4 mb-6">
            <StatCard title="Today's Sales Summary" value={formatCurrency(stats.todaySales)} className="bg-primary/5 border-primary/20" />
            <StatCard title="Discount" value={formatCurrency(stats.discount)} />
            <StatCard title="Cash Refund" value={formatCurrency(stats.refunds)} />
            <StatCard title="Today Sales Deduction" value={formatCurrency(stats.deductions)} />
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 mb-6">
            <Card className="lg:col-span-2 shadow-sm">
              <CardHeader>
                <CardTitle className="text-sm font-semibold flex items-center justify-between">
                  Gross Sales Trend
                  <Badge variant="outline" className="font-normal">
                    {period.replace('-', ' ')}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                      <XAxis dataKey="name" className="text-[10px]" axisLine={false} tickLine={false} />
                      <YAxis className="text-[10px]" axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        itemStyle={{ color: 'hsl(var(--primary))', fontWeight: 'bold' }}
                        formatter={(v: any) => [formatCurrency(v), 'Sales']}
                      />
                      <Line
                        type="monotone"
                        dataKey="sales"
                        stroke="hsl(var(--primary))"
                        strokeWidth={4}
                        dot={{ fill: 'hsl(var(--primary))', r: 4 }}
                        activeDot={{ r: 6, stroke: 'hsl(var(--background))', strokeWidth: 2 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Sales by Hour</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byHour}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
                      <XAxis dataKey="hour" className="text-[10px]" axisLine={false} tickLine={false} />
                      <YAxis className="text-[10px]" axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [formatCurrency(v), 'Sales']} />
                      <Bar dataKey="sales" fill="hsl(var(--accent))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-sm">
            <CardHeader className="bg-muted/30 border-b">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" />
                Top Selling Items
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="font-medium">Item</TableHead>
                      <TableHead className="text-right font-bold text-primary">Total Revenue</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {top.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={2} className="h-24 text-center text-muted-foreground">
                          No sales in this period.
                        </TableCell>
                      </TableRow>
                    ) : (
                      top.map((t) => (
                        <TableRow key={t.item}>
                          <TableCell className="font-medium">{t.item}</TableCell>
                          <TableCell className="text-right font-bold text-primary">{formatCurrency(t.total)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <div className="mt-6">
        <RecentActivity />
      </div>
    </>
  );
}

function DashboardSkeleton() {
  const card = (k: number) => (
    <Card key={k}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-5 w-5 rounded-md" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-7 w-28 mb-2" />
        <Skeleton className="h-3 w-36" />
      </CardContent>
    </Card>
  );
  return (
    <>
      <div className="grid gap-4 max-md:grid-cols-2 max-md:gap-3 md:grid-cols-2 lg:grid-cols-4 mb-6">{[0, 1, 2, 3].map(card)}</div>
      <div className="grid gap-4 max-md:grid-cols-2 max-md:gap-3 md:grid-cols-2 lg:grid-cols-4 mb-6">{[4, 5, 6, 7].map(card)}</div>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 mb-6">
        {[0, 1].map((i) => (
          <Card key={i} className={cn('shadow-sm', i === 0 && 'lg:col-span-2')}>
            <CardHeader>
              <Skeleton className="h-4 w-40" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-[300px] w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

const parseMeta = (m: any) => {
  if (typeof m !== 'string') return m || {};
  try {
    return JSON.parse(m);
  } catch {
    return {};
  }
};

/** Shops whose tills reported failed syncs (from activity_logs). */
function SyncHealth({ shops }: { shops: any[] }) {
  const [rows, setRows] = useState<{ shopId: string; shopName: string; pendingCount: number; latestError: string | null }[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('action_type', 'sync_failure')
        .order('created_at', { ascending: false });
      if (error) throw error;
      const map = new Map<string, { shopId: string; shopName: string; pendingCount: number; latestError: string | null }>();
      shops.forEach((s) => map.set(s.id, { shopId: s.id, shopName: s.name, pendingCount: 0, latestError: null }));
      for (const row of data ?? []) {
        const meta = parseMeta(row.metadata);
        const id = meta?.shop_id || row.shop_id;
        const entry = id && map.get(id);
        if (entry) {
          entry.pendingCount += 1;
          if (!entry.latestError) entry.latestError = meta?.error || 'Unknown sync error';
        }
      }
      setRows(Array.from(map.values()));
    } catch (e) {
      console.error('Error fetching sync health', e);
    } finally {
      setLoading(false);
    }
  }, [shops]);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(['activity_logs'], () => load(true));

  const affected = rows.filter((r) => r.pendingCount > 0);

  return (
    <Card className="shadow-sm border-muted/50">
      <CardHeader className="py-4 border-b bg-muted/10 flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm font-semibold flex items-center gap-2 uppercase tracking-wider text-muted-foreground">
          <Activity className="h-4 w-4" />
          Sync Health Status
        </CardTitle>
        {affected.length > 0 ? (
          <Badge variant="destructive" className="animate-pulse flex gap-1 items-center">
            <CircleAlert className="h-3 w-3" />
            {affected.length} {affected.length === 1 ? 'Shop' : 'Shops'} Affected
          </Badge>
        ) : (
          !loading && (
            <Badge className="bg-green-100 text-green-700 border-green-200 hover:bg-green-100 flex gap-1 items-center">
              <CircleCheck className="h-3 w-3" />
              All Systems Operational
            </Badge>
          )
        )}
      </CardHeader>
      <CardContent className="p-4">
        {loading ? (
          <div className="flex items-center justify-center py-4 text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-sm italic">Monitoring sync queues...</span>
          </div>
        ) : affected.length === 0 ? (
          <div className="flex flex-col items-center py-4 text-center">
            <div className="bg-green-50 p-3 rounded-full mb-3">
              <Activity className="h-6 w-6 text-green-500" />
            </div>
            <p className="text-sm font-medium">All shop terminals are successfully synchronized.</p>
            <p className="text-xs text-muted-foreground mt-1">No pending transactions detected in the sync queue.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {affected.map((u) => (
              <div key={u.shopId} className="flex items-start gap-3 p-3 border rounded-lg bg-red-50/30 border-red-100 transition-all hover:shadow-md">
                <div className="mt-1">
                  <CircleAlert className="h-4 w-4 text-destructive" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-foreground truncate">{u.shopName}</p>
                    <Badge variant="outline" className="text-[10px] text-destructive border-destructive/20 bg-destructive/5 shrink-0">
                      {u.pendingCount} Pending
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 truncate">
                    Last issue: <span className="text-foreground font-medium">{u.latestError}</span>
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Live feed of the 20 latest till events. */
function RecentActivity() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const { data, error } = await supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      setRows((data ?? []).map((r) => ({ ...r, metadata: parseMeta(r.metadata) })));
    } catch (e) {
      console.error('Error fetching activity logs', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);
  useLiveRefresh(['activity_logs'], load);

  const icon = (t: string) => {
    switch (t.toLowerCase()) {
      case 'sync_failure':
        return <CircleAlert className="h-4 w-4 text-destructive" />;
      case 'sale_complete':
        return <ShoppingCart className="h-4 w-4 text-green-600" />;
      case 'pending':
        return <RefreshCw className="h-4 w-4 text-amber-500 animate-spin" />;
      default:
        return <History className="h-4 w-4 text-muted-foreground" />;
    }
  };
  const label = (t: string) => {
    switch (t.toLowerCase()) {
      case 'sync_failure':
        return 'Sync Failure';
      case 'sale_complete':
        return 'Sale Completed';
      case 'pending':
        return 'Sync Pending';
      default:
        return t.replace(/_/g, ' ');
    }
  };

  return (
    <Card className="h-full flex flex-col shadow-sm border-muted/50 overflow-hidden">
      <CardHeader className="py-4 border-b bg-muted/10">
        <CardTitle className="text-sm font-semibold flex items-center gap-2 uppercase tracking-wider text-muted-foreground">
          <History className="h-4 w-4" />
          Recent Activity
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 flex-1">
        <div className="h-[400px] overflow-y-auto [scrollbar-width:none]">
          {loading ? (
            <div className="flex items-center justify-center p-8 text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading feed...</span>
            </div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground italic text-sm">No recent activity found.</div>
          ) : (
            <div className="divide-y divide-muted/30">
              {rows.map((l) => (
                <div key={l.id} className="p-4 hover:bg-muted/10 transition-colors">
                  <div className="flex items-start gap-4">
                    <div
                      className={cn(
                        'p-2 rounded-full mt-0.5',
                        l.action_type === 'sync_failure' ? 'bg-destructive/10' : l.action_type === 'sale_complete' ? 'bg-green-100' : 'bg-muted',
                      )}
                    >
                      {icon(l.action_type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-bold truncate">{label(l.action_type)}</h4>
                        <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                          {formatDistanceToNow(new Date(l.created_at), { addSuffix: true })}
                        </span>
                      </div>
                      {l.action_type === 'sync_failure' && (
                        <div className="mt-1 space-y-1">
                          {l.metadata?.error && <p className="text-xs text-destructive font-medium line-clamp-2">{l.metadata.error}</p>}
                          {l.metadata?.order_id && (
                            <div className="flex items-center gap-1 text-[10px] text-muted-foreground bg-muted/30 p-1 rounded w-fit">
                              <span className="font-semibold uppercase text-xs">Order ID:</span>
                              <span className="font-mono">{l.metadata.order_id}</span>
                            </div>
                          )}
                        </div>
                      )}
                      {l.action_type !== 'sync_failure' && l.action_type !== 'sale_complete' && l.metadata?.description && (
                        <p className="text-xs text-muted-foreground mt-1">{l.metadata.description}</p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
