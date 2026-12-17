import { useMemo, useState } from 'react';
import { Banknote, Loader2, Package, Receipt, TrendingUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { downloadCsv, dateTime } from '@/lib/format';
import { formatCurrency as money } from '@/lib/periods';
import { toast } from '@/lib/toast';
import { PageHeader, ExportButton, FilterBar, FilterSelect, SearchInput, DataTable, Pager, usePager, ErrorNote, StatCard, StatGrid, Pill } from '@/components/page';
import { PeriodFilter, rangeOf, useShops, useEmployees, personName, shopOptions, useServerPage, Detail, Note, type PeriodValue } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const n = (v: any) => Number(v || 0);

type SalesReport = {
  days: { day: string; receipts: number; gross: number; cost: number; items: number }[];
  products: { product_id: string; product: string; category: string; qty: number; gross: number; cost: number }[];
  payments: { method: string; receipts: number; total: number }[];
  employees: { employee_id: string; receipts: number; total: number }[];
};

/** Period + shop filters, and the server's sales report for them (live). */
function useSalesReport() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-month' });
  const [shop, setShop] = useState('');
  const shops = useShops();
  const { from, to } = rangeOf(period);
  const report = useData<SalesReport>(
    async () => {
      const { data, error } = await supabase.rpc('report_sales', { p_from: from.toISOString(), p_to: to.toISOString(), p_shop: shop || null });
      if (error) throw error;
      return data as SalesReport;
    },
    [from.getTime(), to.getTime(), shop],
    ['transaction_receipts', 'sale_items'],
  );
  const filters = (
    <FilterBar>
      <PeriodFilter value={period} onChange={setPeriod} />
      <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
    </FilterBar>
  );
  return { report, filters, shops, from, to, shop };
}

const Loading = () => (
  <div className="flex justify-center p-12 text-muted-foreground">
    <Loader2 className="h-6 w-6 animate-spin" />
  </div>
);

/* ------------------------------------------------------------------ */

export function SalesSummary() {
  const { report, filters } = useSalesReport();
  const d = report.data;
  const t = useMemo(() => {
    const days = d?.days ?? [];
    const gross = days.reduce((s, x) => s + n(x.gross), 0);
    const cost = days.reduce((s, x) => s + n(x.cost), 0);
    const receipts = days.reduce((s, x) => s + n(x.receipts), 0);
    const items = days.reduce((s, x) => s + n(x.items), 0);
    return { gross, cost, profit: gross - cost, receipts, items };
  }, [d]);
  const days = [...(d?.days ?? [])].reverse();
  const pager = usePager(days);
  return (
    <>
      <PageHeader
        title="Sales Summary"
        description="Sales, cost and profit for the period"
        actions={
          <ExportButton
            onClick={() =>
              downloadCsv(
                'sales_summary.csv',
                days.map((x) => ({ Date: x.day, Receipts: x.receipts, 'Items sold': x.items, Sales: n(x.gross).toFixed(2), Cost: n(x.cost).toFixed(2), Profit: (n(x.gross) - n(x.cost)).toFixed(2) })),
              )
            }
          />
        }
      />
      {filters}
      <ErrorNote error={report.error} />
      {report.loading ? (
        <Loading />
      ) : (
        <>
          <StatGrid className="max-md:grid-cols-2 max-md:gap-3">
            <StatCard title="Gross Sales" value={money(t.gross)} icon={Banknote} />
            <StatCard title="Cost of Sales" value={money(t.cost)} icon={Package} />
            <StatCard title="Gross Profit" value={money(t.profit)} note={`Margin ${pct(t.profit, t.gross)}`} noteClass="text-green-600" icon={TrendingUp} />
            <StatCard title="Receipts" value={t.receipts.toLocaleString()} note={`Average sale ${money(t.receipts ? t.gross / t.receipts : 0)}`} icon={Receipt} />
          </StatGrid>
          <DataTable
            rows={pager.pageRows}
            rowKey={(x) => x.day}
            empty="No sales in this period."
            columns={[
              { key: 'day', header: 'Date', cell: (x) => new Date(x.day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) },
              { key: 'receipts', header: 'Receipts', align: 'right', cell: (x) => n(x.receipts).toLocaleString() },
              { key: 'items', header: 'Items sold', align: 'right', cell: (x) => n(x.items).toLocaleString() },
              { key: 'gross', header: 'Sales', align: 'right', cell: (x) => money(x.gross) },
              { key: 'cost', header: 'Cost', align: 'right', cell: (x) => money(x.cost) },
              { key: 'profit', header: 'Profit', align: 'right', cell: (x) => <span className="font-medium text-green-700">{money(n(x.gross) - n(x.cost))}</span> },
            ]}
          />
          {days.length > 0 && <Pager {...pager} />}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

export function Receipts() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'today' });
  const [shop, setShop] = useState('');
  const [payType, setPayType] = useState('');
  const [open, setOpen] = useState<any | null>(null);
  const shops = useShops();
  const { from, to } = rangeOf(period);
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';
  const list = useServerPage(
    (a, b) => {
      let q = supabase
        .from('transaction_receipts')
        .select('id, receipt_id, date_time, amount, payment_type, shop_id, sale_id', { count: 'exact' })
        .gte('date_time', from.toISOString())
        .lte('date_time', to.toISOString())
        .order('date_time', { ascending: false })
        .range(a, b);
      if (shop) q = q.eq('shop_id', shop);
      if (payType) q = q.eq('payment_type', payType);
      return q;
    },
    [from.getTime(), to.getTime(), shop, payType],
    ['transaction_receipts'],
  );
  return (
    <>
      <PageHeader title="Receipts" description={`${list.count.toLocaleString()} receipts in this period`} />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
        <FilterSelect label="Payment:" value={payType} onChange={setPayType} options={[{ value: '', label: 'All' }, ...['Cash', 'EcoCash', 'Swipe', 'Other'].map((v) => ({ value: v, label: v }))]} />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => String(r.id)}
        onRowClick={setOpen}
        empty="No receipts in this period."
        columns={[
          { key: 'date', header: 'Date & time', cell: (r: any) => dateTime(r.date_time) },
          { key: 'receipt', header: 'Receipt', cell: (r: any) => <span className="font-mono text-xs">{String(r.receipt_id ?? r.id).slice(-12)}</span> },
          { key: 'shop', header: 'Shop', cell: (r: any) => shopName(r.shop_id) },
          { key: 'pay', header: 'Payment', cell: (r: any) => r.payment_type },
          { key: 'amount', header: 'Amount', align: 'right', cell: (r: any) => <span className="font-medium">{money(r.amount)}</span> },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}
      <ReceiptDialog receipt={open} shopName={open ? shopName(open.shop_id) : ''} onClose={() => setOpen(null)} />
    </>
  );
}

function ReceiptDialog({ receipt, shopName, onClose }: { receipt: any; shopName: string; onClose: () => void }) {
  const employees = useEmployees();
  const detail = useData(
    async () => {
      if (!receipt?.sale_id) return { items: [], sale: null };
      const [items, sale] = await Promise.all([
        supabase.from('sale_items_with_costs').select('id, product_name, quantity, unit_price').eq('sale_id', receipt.sale_id).limit(1000),
        supabase.from('sales').select('payment_method, employee_id, offline_created_at, synced_at').eq('id', receipt.sale_id).maybeSingle(),
      ]);
      if (items.error) throw items.error;
      // A sale paid in two parts has two receipts but one set of items: show each item once.
      const seen = new Set<string>();
      return { items: (items.data ?? []).filter((i: any) => !seen.has(i.id) && seen.add(i.id)), sale: sale.data };
    },
    [receipt?.id],
  );
  const emp = employees.data?.find((e: any) => e.employee_id === detail.data?.sale?.employee_id);
  return (
    <Dialog open={!!receipt} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Receipt {receipt && String(receipt.receipt_id ?? receipt.id).slice(-12)}</DialogTitle>
          <DialogDescription>{receipt && dateTime(receipt.date_time)}</DialogDescription>
        </DialogHeader>
        {receipt && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Detail label="Shop">{shopName}</Detail>
              <Detail label="Cashier">{detail.loading ? '...' : personName(emp)}</Detail>
              <Detail label="Payment">{detail.data?.sale?.payment_method ?? receipt.payment_type}</Detail>
              <Detail label="Amount">{money(receipt.amount)}</Detail>
              {detail.data?.sale?.synced_at && <Detail label="Reached the server">{dateTime(detail.data.sale.synced_at)}</Detail>}
            </div>
            <div className="rounded-md border">
              <Table className="m-cards">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.loading ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground">
                        Loading...
                      </TableCell>
                    </TableRow>
                  ) : (
                    (detail.data?.items ?? []).map((i: any) => (
                      <TableRow key={i.id}>
                        <TableCell className="m-title">{i.product_name ?? 'Unknown product'}</TableCell>
                        <TableCell data-label="Qty" className="text-right">
                          {i.quantity}
                        </TableCell>
                        <TableCell data-label="Price" className="text-right">
                          {money(i.unit_price)}
                        </TableCell>
                        <TableCell data-label="Total" className="text-right">
                          {money(n(i.unit_price) * n(i.quantity))}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */

export function SalesByProducts() {
  const { report, filters } = useSalesReport();
  const [q, setQ] = useState('');
  const rows = (report.data?.products ?? []).filter((p) => !q || p.product.toLowerCase().includes(q.toLowerCase()));
  const pager = usePager(rows, 20);
  const total = rows.reduce((s, p) => s + n(p.gross), 0);
  return (
    <>
      <PageHeader
        title="Sales by Products"
        description="What sold, how many, and the profit on each product"
        actions={
          <ExportButton
            onClick={() =>
              downloadCsv('sales_by_products.csv', rows.map((p) => ({ Product: p.product, Category: p.category, Quantity: p.qty, Sales: n(p.gross).toFixed(2), Cost: n(p.cost).toFixed(2), Profit: (n(p.gross) - n(p.cost)).toFixed(2) })))
            }
          />
        }
      />
      {filters}
      <ErrorNote error={report.error} />
      <div className="mb-4">
        <SearchInput className="max-w-sm max-md:max-w-none" value={q} onChange={setQ} placeholder="Search products..." />
      </div>
      <DataTable
        loading={report.loading}
        rows={pager.pageRows}
        rowKey={(p) => p.product_id ?? p.product}
        empty="No sales in this period."
        columns={[
          { key: 'product', header: 'Product', cell: (p) => p.product },
          { key: 'category', header: 'Category', cell: (p) => p.category },
          { key: 'qty', header: 'Quantity', align: 'right', cell: (p) => n(p.qty).toLocaleString() },
          { key: 'gross', header: 'Sales', align: 'right', cell: (p) => money(p.gross) },
          { key: 'share', header: 'Share', align: 'right', cell: (p) => pct(n(p.gross), total) },
          { key: 'profit', header: 'Profit', align: 'right', cell: (p) => <span className="text-green-700">{money(n(p.gross) - n(p.cost))}</span> },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
    </>
  );
}

export function SalesByCategory() {
  const { report, filters } = useSalesReport();
  const rows = useMemo(() => {
    const m = new Map<string, { category: string; qty: number; gross: number; cost: number; products: number }>();
    for (const p of report.data?.products ?? []) {
      const e = m.get(p.category) ?? { category: p.category, qty: 0, gross: 0, cost: 0, products: 0 };
      e.qty += n(p.qty);
      e.gross += n(p.gross);
      e.cost += n(p.cost);
      e.products += 1;
      m.set(p.category, e);
    }
    return [...m.values()].sort((a, b) => b.gross - a.gross);
  }, [report.data]);
  const total = rows.reduce((s, r) => s + r.gross, 0);
  return (
    <>
      <PageHeader
        title="Sales by Category"
        actions={<ExportButton onClick={() => downloadCsv('sales_by_category.csv', rows.map((r) => ({ Category: r.category, Products: r.products, Quantity: r.qty, Sales: r.gross.toFixed(2), Profit: (r.gross - r.cost).toFixed(2) })))} />}
      />
      {filters}
      <ErrorNote error={report.error} />
      <DataTable
        loading={report.loading}
        rows={rows}
        rowKey={(r) => r.category}
        empty="No sales in this period."
        columns={[
          { key: 'category', header: 'Category', cell: (r) => r.category },
          { key: 'products', header: 'Products sold', align: 'right', cell: (r) => r.products },
          { key: 'qty', header: 'Quantity', align: 'right', cell: (r) => r.qty.toLocaleString() },
          { key: 'gross', header: 'Sales', align: 'right', cell: (r) => money(r.gross) },
          {
            key: 'share',
            header: 'Share',
            cell: (r) => (
              <div className="flex items-center gap-2 min-w-[120px]">
                <div className="h-2 flex-1 rounded bg-muted overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${total ? (r.gross / total) * 100 : 0}%` }} />
                </div>
                <span className="text-xs w-12 text-right">{pct(r.gross, total)}</span>
              </div>
            ),
          },
          { key: 'profit', header: 'Profit', align: 'right', cell: (r) => <span className="text-green-700">{money(r.gross - r.cost)}</span> },
        ]}
      />
    </>
  );
}

export function SalesByPayment() {
  const { report, filters } = useSalesReport();
  const rows = report.data?.payments ?? [];
  const total = rows.reduce((s, r) => s + n(r.total), 0);
  return (
    <>
      <PageHeader title="Sales by Payment Types" actions={<ExportButton onClick={() => downloadCsv('sales_by_payment.csv', rows.map((r) => ({ Payment: r.method, Receipts: r.receipts, Amount: n(r.total).toFixed(2) })))} />} />
      {filters}
      <ErrorNote error={report.error} />
      <DataTable
        loading={report.loading}
        rows={rows}
        rowKey={(r) => r.method}
        empty="No sales in this period."
        columns={[
          { key: 'method', header: 'Payment type', cell: (r) => r.method },
          { key: 'receipts', header: 'Receipts', align: 'right', cell: (r) => n(r.receipts).toLocaleString() },
          { key: 'total', header: 'Amount', align: 'right', cell: (r) => <span className="font-medium">{money(r.total)}</span> },
          { key: 'share', header: 'Share', align: 'right', cell: (r) => pct(n(r.total), total) },
        ]}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */

export function SalesByDiscounts() {
  const plans = useData(async () => {
    const { data, error } = await supabase.from('discount_plans').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }, [], ['discount_plans']);
  const today = new Date().toISOString().slice(0, 10);
  const running = (p: any) => p.status === 'active' && (!p.start_date || p.start_date.slice(0, 10) <= today) && (!p.end_date || p.end_date.slice(0, 10) >= today);
  return (
    <>
      <PageHeader title="Sales by Discounts" description="Discount plans and whether the tills are applying them today" />
      <Card className="p-4 mb-6 text-sm text-muted-foreground">
        The tills take discounts off the price before the sale is recorded, so each sale stores only the price paid. This page lists the discount plans
        and which ones are running. Manage them under Promotions → Discount Plans.
      </Card>
      <ErrorNote error={plans.error} />
      <DataTable
        loading={plans.loading}
        rows={plans.data ?? []}
        rowKey={(p: any) => p.id}
        empty="No discount plans yet."
        columns={[
          { key: 'name', header: 'Plan', cell: (p: any) => p.name },
          { key: 'value', header: 'Discount', cell: (p: any) => (p.discount_type === 'percentage' ? `${n(p.discount_value)}%` : money(p.discount_value)) },
          { key: 'to', header: 'Applies to', cell: (p: any) => (p.applicable_to === 'all' ? 'All products' : `${p.applicable_to}: ${p.target_name ?? '—'}`) },
          { key: 'dates', header: 'Dates', cell: (p: any) => `${p.start_date?.slice(0, 10) ?? '—'} to ${p.end_date?.slice(0, 10) ?? '—'}` },
          { key: 'state', header: 'Today', cell: (p: any) => (running(p) ? <Pill tone="green">Running</Pill> : <Pill tone="gray">Not running</Pill>) },
        ]}
      />
    </>
  );
}

function ConfiguredRates({ table, title, kind }: { table: 'taxes' | 'charges'; title: string; kind: 'tax' | 'charge' }) {
  const { report, filters } = useSalesReport();
  const rates = useData(async () => {
    const { data, error } = await supabase.from(table).select('*').order('name');
    if (error) throw error;
    return data ?? [];
  }, [], [table]);
  const gross = (report.data?.days ?? []).reduce((s, d) => s + n(d.gross), 0);
  const receipts = (report.data?.days ?? []).reduce((s, d) => s + n(d.receipts), 0);
  const amount = (r: any) => {
    if (kind === 'tax') return r.type === 'Excluded' ? (gross * n(r.rate)) / 100 : (gross * n(r.rate)) / (100 + n(r.rate));
    return r.type === 'Percentage' ? (gross * n(r.value)) / 100 : n(r.value) * receipts;
  };
  const active = (rates.data ?? []).filter((r: any) => r.status === 'active');
  return (
    <>
      <PageHeader title={title} />
      {filters}
      <Card className="p-4 mb-6 text-sm text-muted-foreground">
        {kind === 'tax'
          ? 'Tax is worked out from the sales in the period: "Included" taxes are part of the price paid, "Excluded" taxes come on top.'
          : 'The tills do not add charges to receipts, so these amounts show what each charge would come to on the sales in the period.'}{' '}
        {active.length === 0 && `No ${kind === 'tax' ? 'taxes' : 'charges'} are switched on (Settings → Taxes / Charges).`}
      </Card>
      <ErrorNote error={report.error || rates.error} />
      <DataTable
        loading={rates.loading || report.loading}
        rows={rates.data ?? []}
        rowKey={(r: any) => r.id}
        empty={`No ${kind === 'tax' ? 'taxes' : 'charges'} set up.`}
        columns={[
          { key: 'name', header: 'Name', cell: (r: any) => r.name },
          { key: 'rate', header: kind === 'tax' ? 'Rate' : 'Value', cell: (r: any) => (kind === 'tax' ? `${n(r.rate)}% (${r.type})` : r.type === 'Percentage' ? `${n(r.value)}%` : `${money(r.value)} each`) },
          { key: 'status', header: 'Status', cell: (r: any) => <Pill tone={r.status === 'active' ? 'green' : 'gray'}>{r.status === 'active' ? 'On' : 'Off'}</Pill> },
          { key: 'base', header: kind === 'tax' ? 'Sales' : 'Receipts', align: 'right', cell: () => (kind === 'tax' ? money(gross) : receipts.toLocaleString()) },
          { key: 'amount', header: kind === 'tax' ? 'Tax' : 'Charge', align: 'right', cell: (r: any) => <span className={r.status === 'active' ? 'font-medium' : 'text-muted-foreground'}>{money(amount(r))}</span> },
        ]}
      />
    </>
  );
}

export const Taxes = () => <ConfiguredRates table="taxes" title="Taxes" kind="tax" />;
export const Charges = () => <ConfiguredRates table="charges" title="Charges" kind="charge" />;

/* ------------------------------------------------------------------ */

export function Shifts() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-week' });
  const [shop, setShop] = useState('');
  const shops = useShops();
  const employees = useEmployees();
  const { from, to } = rangeOf(period);
  const shifts = useData(
    async () => {
      const { data, error } = await supabase.rpc('report_shifts', { p_from: from.toISOString(), p_to: to.toISOString(), p_shop: shop || null });
      if (error) throw error;
      return (data ?? []) as any[];
    },
    [from.getTime(), to.getTime(), shop],
    ['access_logs', 'transaction_receipts'],
  );
  const rows = shifts.data ?? [];
  const pager = usePager(rows, 20);
  const emp = (id: string) => personName(employees.data?.find((e: any) => e.employee_id === id));
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';
  const hours = (r: any) => {
    if (!r.logout_time) return null;
    const h = (new Date(r.logout_time).getTime() - new Date(r.login_time).getTime()) / 3600000;
    return `${Math.floor(h)}h ${Math.round((h % 1) * 60)}m`;
  };
  return (
    <>
      <PageHeader
        title="Shifts"
        description="Each time a cashier signed in at a till, and what they sold until they signed out"
        actions={
          <ExportButton
            onClick={() =>
              downloadCsv('shifts.csv', rows.map((r) => ({ Cashier: emp(r.employee_id), Shop: shopName(r.shop_id), Start: dateTime(r.login_time), End: r.logout_time ? dateTime(r.logout_time) : 'Still signed in', Receipts: r.receipts, Sales: n(r.total).toFixed(2) })))
            }
          />
        }
      />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
      </FilterBar>
      <ErrorNote error={shifts.error} />
      <DataTable
        loading={shifts.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.id}
        empty="No shifts in this period."
        columns={[
          { key: 'emp', header: 'Cashier', cell: (r: any) => emp(r.employee_id) },
          { key: 'shop', header: 'Shop', cell: (r: any) => shopName(r.shop_id) },
          { key: 'start', header: 'Signed in', cell: (r: any) => dateTime(r.login_time) },
          { key: 'end', header: 'Signed out', cell: (r: any) => (r.logout_time ? `${dateTime(r.logout_time)} (${hours(r)})` : <Pill tone="green">Still signed in</Pill>) },
          { key: 'receipts', header: 'Receipts', align: 'right', cell: (r: any) => r.receipts },
          { key: 'total', header: 'Sales', align: 'right', cell: (r: any) => <span className="font-medium">{money(r.total)}</span> },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */

export function SelfHealed() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-month' });
  const employees = useEmployees();
  const { from, to } = rangeOf(period);
  const log = useData(
    async () => {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('id, created_at, employee_id, metadata')
        .eq('action_type', 'sync_failure')
        .gte('created_at', from.toISOString())
        .lte('created_at', to.toISOString())
        .order('created_at', { ascending: false })
        .limit(1000);
      if (error) throw error;
      const rows = data ?? [];
      const ids = [...new Set(rows.map((r: any) => r.metadata?.order_id).filter(Boolean))] as string[];
      const synced = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: rec } = await supabase.from('transaction_receipts').select('receipt_id, created_at').in('receipt_id', ids.slice(i, i + 100));
        for (const r of rec ?? []) synced.set(r.receipt_id, r.created_at);
      }
      return rows.map((r: any) => ({ ...r, healedAt: synced.get(r.metadata?.order_id) ?? null }));
    },
    [from.getTime(), to.getTime()],
    ['activity_logs', 'transaction_receipts'],
  );
  const rows = log.data ?? [];
  const healed = rows.filter((r) => r.healedAt).length;
  const pager = usePager(rows, 20);
  return (
    <>
      <PageHeader title="Self-Healed Log" description="Sales a till could not send at first, and whether it sent them later by itself" />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
      </FilterBar>
      <ErrorNote error={log.error} />
      {!log.loading && (
        <StatGrid className="lg:grid-cols-3 max-md:grid-cols-2 max-md:gap-3">
          <StatCard title="Failed sends" value={rows.length} />
          <StatCard title="Recovered" value={healed} noteClass="text-green-600" note={pct(healed, rows.length)} />
          <StatCard title="Still missing" value={rows.length - healed} noteClass={rows.length - healed ? 'text-destructive' : ''} note={rows.length - healed ? 'Check these tills' : 'None'} />
        </StatGrid>
      )}
      <DataTable
        loading={log.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.id}
        empty="No failed sends in this period."
        columns={[
          { key: 'when', header: 'Failed at', cell: (r: any) => dateTime(r.created_at) },
          { key: 'emp', header: 'Cashier', cell: (r: any) => personName(employees.data?.find((e: any) => e.employee_id === r.employee_id)) },
          { key: 'err', header: 'Reason', cell: (r: any) => <span className="text-sm text-muted-foreground line-clamp-2">{r.metadata?.error ?? '—'}</span> },
          { key: 'tries', header: 'Attempts', align: 'right', cell: (r: any) => r.metadata?.attempts ?? '—' },
          { key: 'state', header: 'Result', cell: (r: any) => (r.healedAt ? <Pill tone="green">Recovered {dateTime(r.healedAt)}</Pill> : <Pill tone="red">Not received</Pill>) },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */

export function Suspicious() {
  const [status, setStatus] = useState('pending');
  const [severity, setSeverity] = useState('');
  const [type, setType] = useState('');
  const employees = useEmployees();
  const list = useServerPage(
    (a, b) => {
      let q = supabase.from('suspicious_reports').select('*', { count: 'exact' }).order('event_timestamp', { ascending: false }).range(a, b);
      if (status) q = q.eq('status', status);
      if (severity) q = q.eq('severity', severity);
      if (type) q = q.eq('type', type);
      return q;
    },
    [status, severity, type],
    ['suspicious_reports'],
  );
  const setRowStatus = async (r: any, s: string) => {
    const { error } = await supabase.from('suspicious_reports').update({ status: s }).eq('id', r.id);
    if (error) return toast.error(error.message);
    toast.success(`Marked as ${s}`);
    list.reload();
  };
  const tone = (s: string) => (s === 'high' ? 'red' : s === 'medium' ? 'orange' : 'yellow') as 'red' | 'orange' | 'yellow';
  return (
    <>
      <PageHeader title="Suspicious Reports" description={`${list.count.toLocaleString()} reports`} />
      <FilterBar>
        <FilterSelect label="Status:" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Pending' }, { value: 'investigated', label: 'Investigated' }, { value: 'dismissed', label: 'Dismissed' }]} />
        <FilterSelect label="Severity:" value={severity} onChange={setSeverity} options={[{ value: '', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
        <FilterSelect
          label="Type:"
          value={type}
          onChange={setType}
          width="w-[200px]"
          options={[{ value: '', label: 'All' }, ...['After Hours Access', 'High Value Void', 'Multiple Cancellations', 'Large Discount'].map((v) => ({ value: v, label: v }))]}
        />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => r.id}
        empty="Nothing to show."
        columns={[
          { key: 'when', header: 'When', cell: (r: any) => dateTime(r.event_timestamp) },
          { key: 'type', header: 'Type', cell: (r: any) => r.type },
          { key: 'sev', header: 'Severity', cell: (r: any) => <Pill tone={tone(r.severity)}>{r.severity}</Pill> },
          { key: 'emp', header: 'Cashier', cell: (r: any) => personName(employees.data?.find((e: any) => e.employee_id === r.employee_id)) },
          { key: 'desc', header: 'What happened', cell: (r: any) => <span className="text-sm">{r.description}{n(r.amount) > 0 && ` (${money(r.amount)})`}</span> },
          {
            key: 'actions',
            header: 'Status',
            cell: (r: any) => (
              <div className="flex flex-wrap items-center gap-1">
                <Pill tone={r.status === 'pending' ? 'orange' : r.status === 'investigated' ? 'blue' : 'gray'}>{r.status}</Pill>
                {r.status !== 'investigated' && (
                  <Button size="sm" variant="outline" className="h-7 max-md:h-9" onClick={() => setRowStatus(r, 'investigated')}>
                    Investigated
                  </Button>
                )}
                {r.status !== 'dismissed' && (
                  <Button size="sm" variant="ghost" className="h-7 max-md:h-9" onClick={() => setRowStatus(r, 'dismissed')}>
                    Dismiss
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}
    </>
  );
}

