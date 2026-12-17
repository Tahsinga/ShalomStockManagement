import { useMemo, useState, type ReactNode } from 'react';
import { format } from 'date-fns';
import { Boxes, CheckCircle2, Loader2, Plus, Wrench } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { downloadCsv, dateTime, dateOnly } from '@/lib/format';
import { formatCurrency as money } from '@/lib/periods';
import { toast } from '@/lib/toast';
import { PageHeader, ExportButton, FilterBar, FilterSelect, SearchInput, DataTable, Pager, usePager, ErrorNote, StatCard, StatGrid, Pill, ActivePill } from '@/components/page';
import {
  CrudPage,
  ItemLines,
  ProductPicker,
  PeriodFilter,
  rangeOf,
  useShops,
  useProductList,
  shopOptions,
  useServerPage,
  moveStock,
  checkLines,
  nextNumber,
  friendly,
  Detail,
  Note,
  type ItemLine,
  type PeriodValue,
} from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const n = (v: any) => Number(v || 0);
const today = () => format(new Date(), 'yyyy-MM-dd');

/** Every shop's stock row, with the product's details (about 6,000 rows, live). */
function useShopStock() {
  return useData(
    () => fetchAll((a, b) => supabase.from('product_shop_stock').select('id, product_id, shop_id, in_stock, price').order('id').range(a, b), 50000, 3),
    [],
    ['product_shop_stock'],
  );
}

function useCategories() {
  return useData(async () => {
    const { data, error } = await supabase.from('categories').select('name').order('name');
    if (error) throw error;
    return (data ?? []).map((c: any) => c.name as string);
  }, []);
}

/* ------------------------------------------------------------------ */
/* Available Inventory                                                 */
/* ------------------------------------------------------------------ */

export function AvailableInventory() {
  const products = useProductList();
  const stock = useShopStock();
  const shops = useShops();
  const cats = useCategories();
  const [shop, setShop] = useState('');
  const [cat, setCat] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const byProduct = new Map<string, number>();
    if (shop) for (const s of stock.data ?? []) if (s.shop_id === shop) byProduct.set(s.product_id, n(s.in_stock));
    return (products.data ?? [])
      .map((p: any) => ({ ...p, qty: shop ? byProduct.get(p.id) ?? 0 : n(p.in_stock) }))
      .filter(
        (p: any) =>
          (!cat || p.category === cat) &&
          (!q || `${p.name} ${p.code}`.toLowerCase().includes(q.toLowerCase())) &&
          (!level || (level === 'out' ? p.qty <= 0 : level === 'low' ? p.qty > 0 && p.qty <= n(p.reorder_level) : p.qty < 0)),
      );
  }, [products.data, stock.data, shop, cat, level, q]);
  const pager = usePager(rows, 20);
  const units = rows.reduce((s, p: any) => s + Math.max(0, p.qty), 0);
  const out = rows.filter((p: any) => p.qty <= 0).length;
  const low = rows.filter((p: any) => p.qty > 0 && p.qty <= n(p.reorder_level)).length;

  return (
    <>
      <PageHeader
        title="Available Inventory"
        description="Stock on hand, for all shops together or one shop"
        actions={<ExportButton onClick={() => downloadCsv('available_inventory.csv', rows.map((p: any) => ({ Product: p.name, Code: p.code, Category: p.category, 'In stock': p.qty, 'Reorder level': p.reorder_level })))} />}
      />
      <FilterBar>
        <SearchInput className="w-64 max-md:w-full max-md:col-span-2" value={q} onChange={setQ} placeholder="Search products..." />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
        <FilterSelect label="Category:" value={cat} onChange={setCat} options={[{ value: '', label: 'All' }, ...(cats.data ?? []).map((c) => ({ value: c, label: c }))]} />
        <FilterSelect
          label="Show:"
          value={level}
          onChange={setLevel}
          options={[
            { value: '', label: 'All products' },
            { value: 'low', label: 'Low stock' },
            { value: 'out', label: 'Out of stock' },
            { value: 'negative', label: 'Below zero' },
          ]}
        />
      </FilterBar>
      <ErrorNote error={products.error || stock.error} />
      <StatGrid className="lg:grid-cols-3 max-md:grid-cols-2 max-md:gap-3">
        <StatCard title="Units in stock" value={units.toLocaleString()} icon={Boxes} />
        <StatCard title="Low stock" value={low} note="At or under the reorder level" />
        <StatCard title="Out of stock" value={out} noteClass="text-destructive" note={out ? 'Zero or less' : undefined} />
      </StatGrid>
      <DataTable
        loading={products.loading || (!!shop && stock.loading)}
        rows={pager.pageRows}
        rowKey={(p: any) => p.id}
        empty="No products match."
        columns={[
          { key: 'name', header: 'Product', cell: (p: any) => p.name },
          { key: 'code', header: 'Code', cell: (p: any) => p.code },
          { key: 'cat', header: 'Category', cell: (p: any) => p.category ?? '—' },
          { key: 'reorder', header: 'Reorder level', align: 'right', cell: (p: any) => p.reorder_level ?? '—' },
          {
            key: 'qty',
            header: 'In stock',
            align: 'right',
            cell: (p: any) => <Pill tone={p.qty <= 0 ? 'red' : p.qty <= n(p.reorder_level) ? 'orange' : 'green'}>{p.qty}</Pill>,
          },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory Valuation                                                 */
/* ------------------------------------------------------------------ */

export function InventoryValuation() {
  const products = useProductList();
  const stock = useShopStock();
  const shops = useShops();
  const rows = useMemo(() => {
    const prod = new Map((products.data ?? []).map((p: any) => [p.id, p]));
    const m = new Map<string, { shop: string; products: number; units: number; cost: number; retail: number }>();
    for (const s of shops.data ?? []) m.set(s.id, { shop: s.name, products: 0, units: 0, cost: 0, retail: 0 });
    for (const s of stock.data ?? []) {
      const e = m.get(s.shop_id);
      const p: any = prod.get(s.product_id);
      const q = n(s.in_stock);
      if (!e || !p || q <= 0) continue;
      e.products += 1;
      e.units += q;
      e.cost += q * n(p.cost);
      e.retail += q * n(s.price ?? p.price);
    }
    return [...m.values()].sort((a, b) => b.cost - a.cost);
  }, [products.data, stock.data, shops.data]);
  const t = rows.reduce((a, r) => ({ units: a.units + r.units, cost: a.cost + r.cost, retail: a.retail + r.retail }), { units: 0, cost: 0, retail: 0 });
  const loading = products.loading || stock.loading || shops.loading;
  return (
    <>
      <PageHeader
        title="Inventory Valuation"
        description="What the stock on hand is worth, at cost and at selling price (stock below zero is not counted)"
        actions={<ExportButton onClick={() => downloadCsv('inventory_valuation.csv', rows.map((r) => ({ Shop: r.shop, Products: r.products, Units: r.units, 'Cost value': r.cost.toFixed(2), 'Retail value': r.retail.toFixed(2), 'Expected profit': (r.retail - r.cost).toFixed(2) })))} />}
      />
      <ErrorNote error={products.error || stock.error} />
      {!loading && (
        <StatGrid className="lg:grid-cols-3 max-md:grid-cols-2 max-md:gap-3">
          <StatCard title="Cost value" value={money(t.cost)} note={`${t.units.toLocaleString()} units`} />
          <StatCard title="Retail value" value={money(t.retail)} />
          <StatCard title="Expected profit" value={money(t.retail - t.cost)} noteClass="text-green-600" note={t.retail ? `${(((t.retail - t.cost) / t.retail) * 100).toFixed(1)}% margin` : undefined} />
        </StatGrid>
      )}
      <DataTable
        loading={loading}
        rows={rows}
        rowKey={(r) => r.shop}
        columns={[
          { key: 'shop', header: 'Shop', cell: (r) => r.shop },
          { key: 'products', header: 'Products in stock', align: 'right', cell: (r) => r.products },
          { key: 'units', header: 'Units', align: 'right', cell: (r) => r.units.toLocaleString() },
          { key: 'cost', header: 'Cost value', align: 'right', cell: (r) => money(r.cost) },
          { key: 'retail', header: 'Retail value', align: 'right', cell: (r) => money(r.retail) },
          { key: 'profit', header: 'Expected profit', align: 'right', cell: (r) => <span className="text-green-700">{money(r.retail - r.cost)}</span> },
        ]}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Stock Reconciliation                                                */
/* ------------------------------------------------------------------ */

export function StockReconciliation() {
  const shops = useShops();
  const products = useProductList();
  const stock = useShopStock();
  const mismatches = useData(async () => {
    const { data, error } = await supabase.rpc('report_stock_mismatches');
    if (error) throw error;
    return (data ?? []) as any[];
  }, [], ['products', 'product_shop_stock']);
  const [fixing, setFixing] = useState(false);
  const negatives = useMemo(() => {
    const prod = new Map((products.data ?? []).map((p: any) => [p.id, p]));
    const shop = new Map((shops.data ?? []).map((s: any) => [s.id, s.name]));
    return (stock.data ?? [])
      .filter((s: any) => n(s.in_stock) < 0)
      .map((s: any) => ({ ...s, product: (prod.get(s.product_id) as any)?.name ?? 'Unknown product', shop: shop.get(s.shop_id) ?? '—' }))
      .sort((a: any, b: any) => n(a.in_stock) - n(b.in_stock));
  }, [stock.data, products.data, shops.data]);
  const pager = usePager(negatives, 20);

  const fixAll = async () => {
    setFixing(true);
    try {
      for (const m of mismatches.data ?? []) {
        const { error } = await supabase.rpc('recalculate_product_stock', { p_product_id: m.id });
        if (error) throw error;
      }
      toast.success('Totals corrected');
      mismatches.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setFixing(false);
    }
  };

  return (
    <>
      <PageHeader title="Stock Reconciliation" description="Checks that stock figures agree, and lists stock that has gone below zero" />
      <Card className="p-6 mb-6">
        <h3 className="font-semibold mb-1">Product totals</h3>
        <p className="text-sm text-muted-foreground mb-4">Each product's total must equal the sum of its shops' stock.</p>
        {mismatches.loading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (mismatches.data ?? []).length === 0 ? (
          <p className="flex items-center gap-2 text-green-700">
            <CheckCircle2 className="h-5 w-5" /> All {(products.data ?? []).length.toLocaleString()} products agree.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-destructive">{mismatches.data!.length} products disagree.</p>
            <Button onClick={fixAll} disabled={fixing}>
              {fixing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />} Correct the totals
            </Button>
            <DataTable
              bare
              rows={mismatches.data!}
              rowKey={(m: any) => m.id}
              columns={[
                { key: 'name', header: 'Product', cell: (m: any) => m.name },
                { key: 'total', header: 'Total recorded', align: 'right', cell: (m: any) => m.total },
                { key: 'shops', header: 'Sum of shops', align: 'right', cell: (m: any) => m.shops },
              ]}
            />
          </div>
        )}
      </Card>
      <h3 className="font-semibold mb-1">Stock below zero ({negatives.length})</h3>
      <p className="text-sm text-muted-foreground mb-4">
        A till sold more than the system thought the shop had. Usually a delivery was not entered as a GRN, or a count is due. Fix with a Stock Adjustment
        or an Inventory Count.
      </p>
      <DataTable
        loading={stock.loading}
        rows={pager.pageRows}
        rowKey={(s: any) => s.id}
        empty="No stock below zero."
        columns={[
          { key: 'product', header: 'Product', cell: (s: any) => s.product },
          { key: 'shop', header: 'Shop', cell: (s: any) => s.shop },
          { key: 'qty', header: 'In stock', align: 'right', cell: (s: any) => <Pill tone="red">{s.in_stock}</Pill> },
        ]}
      />
      {negatives.length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory History                                                   */
/* ------------------------------------------------------------------ */

export function InventoryHistory() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-week' });
  const [shop, setShop] = useState('');
  const [type, setType] = useState('');
  const [product, setProduct] = useState('');
  const shops = useShops();
  const products = useProductList();
  const { from, to } = rangeOf(period);
  const list = useServerPage(
    (a, b) => {
      let q = supabase
        .from('inventory_history')
        .select('*', { count: 'exact' })
        .gte('transaction_date', from.toISOString())
        .lte('transaction_date', to.toISOString())
        .order('transaction_date', { ascending: false })
        .range(a, b);
      if (shop) q = q.eq('shop_id', shop);
      if (type) q = q.eq('transaction_type', type);
      if (product) q = q.eq('product_id', product);
      return q;
    },
    [from.getTime(), to.getTime(), shop, type, product],
    ['inventory_history'],
  );
  const prodName = (id: string) => (products.data ?? []).find((p: any) => p.id === id)?.name ?? '—';
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';
  return (
    <>
      <PageHeader title="Inventory History" description={`${list.count.toLocaleString()} stock movements`} />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
        <FilterSelect
          label="Type:"
          value={type}
          onChange={setType}
          options={[{ value: '', label: 'All' }, ...['GRN', 'Sale', 'Stock Adjustment', 'Transfer', 'Purchase Return', 'Stock Count', 'Production'].map((v) => ({ value: v, label: v }))]}
        />
        <div className="flex items-center gap-2 max-md:col-span-2 max-md:flex-col max-md:items-stretch">
          <ProductPicker products={products.data ?? []} value={product} onChange={(p) => setProduct(p.id)} placeholder="Any product" className="w-64 max-md:w-full" />
          {product && (
            <Button variant="ghost" size="sm" onClick={() => setProduct('')}>
              Clear
            </Button>
          )}
        </div>
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => r.id}
        empty="No stock movements in this period."
        columns={[
          { key: 'date', header: 'Date', cell: (r: any) => dateTime(r.transaction_date) },
          { key: 'product', header: 'Product', cell: (r: any) => prodName(r.product_id) },
          { key: 'shop', header: 'Shop', cell: (r: any) => shopName(r.shop_id) },
          { key: 'type', header: 'Type', cell: (r: any) => r.transaction_type },
          { key: 'ref', header: 'Reference', cell: (r: any) => <span className="text-xs">{r.transaction_ref}</span> },
          { key: 'in', header: 'In', align: 'right', cell: (r: any) => (n(r.additions) ? <span className="text-green-700">+{r.additions}</span> : '') },
          { key: 'out', header: 'Out', align: 'right', cell: (r: any) => (n(r.deductions) ? <span className="text-destructive">-{r.deductions}</span> : '') },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory Expiry                                                    */
/* ------------------------------------------------------------------ */

export function InventoryExpiry() {
  const [within, setWithin] = useState('90');
  const items = useData(async () => {
    const { data, error } = await supabase
      .from('grn_items')
      .select('id, product_name, quantity, expiry_date, grn:goods_received_notes(grn_no, shop_name, grn_date)')
      .not('expiry_date', 'is', null)
      .neq('expiry_date', '')
      .order('expiry_date')
      .limit(2000);
    if (error) throw error;
    return data ?? [];
  }, [], ['grn_items']);
  const rows = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return (items.data ?? [])
      .map((i: any) => ({ ...i, days: Math.round((new Date(String(i.expiry_date).slice(0, 10) + 'T00:00:00').getTime() - now.getTime()) / 86400000) }))
      .filter((i: any) => !isNaN(i.days) && (within === 'all' || (within === 'expired' ? i.days < 0 : i.days <= Number(within))));
  }, [items.data, within]);
  const pager = usePager(rows, 20);
  return (
    <>
      <PageHeader title="Inventory Expiry" description="Expiry dates entered on Goods Received Notes" />
      <FilterBar>
        <FilterSelect
          label="Show:"
          value={within}
          onChange={(v) => setWithin(v || '90')}
          options={[
            { value: 'expired', label: 'Already expired' },
            { value: '30', label: 'Expiring within 30 days' },
            { value: '90', label: 'Expiring within 90 days' },
            { value: 'all', label: 'All with a date' },
          ]}
        />
      </FilterBar>
      <ErrorNote error={items.error} />
      {!items.loading && (items.data ?? []).length === 0 ? (
        <Note>No expiry dates have been entered yet. Add them on the product lines of a Goods Received Note and they will show here.</Note>
      ) : (
        <>
          <DataTable
            loading={items.loading}
            rows={pager.pageRows}
            rowKey={(i: any) => i.id}
            empty="Nothing in this range."
            columns={[
              { key: 'product', header: 'Product', cell: (i: any) => i.product_name },
              { key: 'shop', header: 'Shop', cell: (i: any) => i.grn?.shop_name ?? '—' },
              { key: 'grn', header: 'GRN', cell: (i: any) => i.grn?.grn_no ?? '—' },
              { key: 'qty', header: 'Quantity received', align: 'right', cell: (i: any) => i.quantity },
              { key: 'exp', header: 'Expires', cell: (i: any) => dateOnly(String(i.expiry_date).slice(0, 10) + 'T00:00:00') },
              { key: 'left', header: 'Days left', align: 'right', cell: (i: any) => <Pill tone={i.days < 0 ? 'red' : i.days <= 30 ? 'orange' : 'green'}>{i.days < 0 ? `Expired ${-i.days}d ago` : `${i.days} days`}</Pill> },
            ]}
          />
          {rows.length > 0 && <Pager {...pager} />}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Stock Adjustments                                                   */
/* ------------------------------------------------------------------ */

export function StockAdjustments() {
  const shops = useShops();
  const products = useProductList();
  const stock = useShopStock();
  const [shop, setShop] = useState('');
  const list = useServerPage(
    (a, b) => {
      let q = supabase.from('stock_adjustments').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(a, b);
      if (shop) q = q.eq('shop_name', shops.data?.find((s: any) => s.id === shop)?.name ?? '');
      return q;
    },
    [shop, shops.data],
    ['stock_adjustments'],
  );
  const [form, setForm] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const current = form?.shop_id && form?.product_id ? (stock.data ?? []).find((s: any) => s.shop_id === form.shop_id && s.product_id === form.product_id)?.in_stock ?? 0 : null;

  const save = async () => {
    const qty = parseInt(form.quantity, 10);
    if (!form.shop_id || !form.product_id) return toast.error('Choose a shop and a product');
    if (!qty || qty <= 0) return toast.error('Enter a quantity of at least 1');
    if (!form.reason?.trim()) return toast.error('Give a reason');
    setBusy(true);
    try {
      const shopName = shops.data?.find((s: any) => s.id === form.shop_id)?.name;
      const change = form.type === 'Add Stock' ? qty : -qty;
      await moveStock([{ product_id: form.product_id, shop_id: form.shop_id, change }], 'Stock Adjustment', `${form.type}: ${form.reason.trim()}`.slice(0, 120));
      const { error } = await supabase.from('stock_adjustments').insert({
        product_name: form.product_name,
        adjustment_type: form.type,
        quantity: qty,
        reason: form.reason.trim(),
        adjustment_date: form.date || today(),
        shop_name: shopName,
      });
      if (error) toast.error(`Stock was changed, but the record was not saved: ${error.message}`);
      else toast.success('Stock adjusted');
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Stock Adjustments"
        description="Add or remove stock outside sales and deliveries: breakages, theft, mistakes"
        actions={
          <Button onClick={() => setForm({ type: 'Remove Stock', quantity: '1', date: today(), shop_id: shop })}>
            <Plus className="h-4 w-4" /> New adjustment
          </Button>
        }
      />
      <FilterBar>
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => r.id}
        empty="No adjustments yet."
        columns={[
          { key: 'date', header: 'Date', cell: (r: any) => dateOnly(r.adjustment_date + 'T00:00:00') },
          { key: 'product', header: 'Product', cell: (r: any) => r.product_name },
          { key: 'shop', header: 'Shop', cell: (r: any) => r.shop_name },
          { key: 'type', header: 'Type', cell: (r: any) => <Pill tone={r.adjustment_type === 'Add Stock' ? 'green' : 'red'}>{r.adjustment_type}</Pill> },
          { key: 'qty', header: 'Quantity', align: 'right', cell: (r: any) => r.quantity },
          { key: 'reason', header: 'Reason', cell: (r: any) => <span className="text-sm">{r.reason}</span> },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>New stock adjustment</DialogTitle>
            <DialogDescription>The shop's stock changes as soon as you save.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2">
                <Label>Shop *</Label>
                <SimpleSelect value={form.shop_id ?? ''} onChange={(v) => setForm({ ...form, shop_id: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} placeholder="Select shop" />
              </div>
              <div className="space-y-2">
                <Label>Type *</Label>
                <SimpleSelect value={form.type} onChange={(v) => setForm({ ...form, type: v || 'Remove Stock' })} options={[{ value: 'Remove Stock', label: 'Remove stock' }, { value: 'Add Stock', label: 'Add stock' }]} />
              </div>
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Product *</Label>
                <ProductPicker products={products.data ?? []} value={form.product_id ?? ''} onChange={(p) => setForm({ ...form, product_id: p.id, product_name: p.name })} />
                {current !== null && <p className="text-xs text-muted-foreground">In stock at this shop now: {current}</p>}
              </div>
              <div className="space-y-2">
                <Label>Quantity *</Label>
                <Input type="number" inputMode="numeric" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Reason *</Label>
                <Textarea value={form.reason ?? ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="For example: 3 broken in the store room" rows={2} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Documents with product lines: shared list + view                    */
/* ------------------------------------------------------------------ */

function DocDialog({ open, title, description, onClose, children, footer }: { open: boolean; title: string; description?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

const toLines = (items: any[], qtyKey = 'quantity', costKey = 'unit_cost', extraKey?: string): ItemLine[] =>
  items.map((i) => ({
    key: i.id,
    product_id: i.product_id,
    product_name: i.product_name,
    product_code: i.product_code ?? '',
    quantity: n(i[qtyKey]),
    unit_cost: n(i[costKey]),
    extra: extraKey ? i[extraKey] : undefined,
  }));

/* ------------------------------------------------------------------ */
/* Transfer of Goods                                                   */
/* ------------------------------------------------------------------ */

export function Transfers() {
  const shops = useShops();
  const products = useProductList();
  const stock = useShopStock();
  const list = useServerPage((a, b) => supabase.from('stock_transfers').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(a, b), [], ['stock_transfers']);
  const [form, setForm] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const viewItems = useData(async () => {
    if (!view) return [];
    const { data, error } = await supabase.from('stock_transfer_items').select('*').eq('transfer_id', view.id);
    if (error) throw error;
    return data ?? [];
  }, [view?.id]);
  const stockAt = (shopId: string) => (pid: string) => (stock.data ?? []).find((s: any) => s.shop_id === shopId && s.product_id === pid)?.in_stock ?? 0;

  const save = async () => {
    if (!form.source || !form.destination) return toast.error('Choose both shops');
    if (form.source === form.destination) return toast.error('The two shops must be different');
    const bad = checkLines(form.lines);
    if (bad) return toast.error(bad);
    setBusy(true);
    try {
      const src = shops.data?.find((s: any) => s.id === form.source)?.name;
      const dst = shops.data?.find((s: any) => s.id === form.destination)?.name;
      const trnId = `TRN-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const lines: ItemLine[] = form.lines;
      await moveStock(
        lines.flatMap((l) => [
          { product_id: l.product_id, shop_id: form.source, change: -l.quantity },
          { product_id: l.product_id, shop_id: form.destination, change: l.quantity },
        ]),
        'Transfer',
        trnId,
      );
      const id = crypto.randomUUID();
      const total = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
      const { error } = await supabase.from('stock_transfers').insert({ id, trn_id: trnId, trn_date: form.date || today(), source: src, destination: dst, total_amount: Number(total.toFixed(2)), status: 'Completed' });
      if (error) throw new Error(`Stock was moved, but the transfer record was not saved: ${error.message}`);
      const { error: e2 } = await supabase
        .from('stock_transfer_items')
        .insert(lines.map((l) => ({ transfer_id: id, product_id: l.product_id, product_name: l.product_name, product_code: l.product_code, quantity: l.quantity, unit_price: l.unit_cost })));
      if (e2) throw new Error(`Stock was moved, but the product list was not saved: ${e2.message}`);
      toast.success(`Transfer done: ${src} → ${dst}`);
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Transfer of Goods"
        description="Move stock from one shop to another"
        actions={
          <Button onClick={() => setForm({ date: today(), lines: [] })}>
            <Plus className="h-4 w-4" /> New transfer
          </Button>
        }
      />
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => r.id}
        onRowClick={setView}
        empty="No transfers yet."
        columns={[
          { key: 'date', header: 'Date', cell: (r: any) => dateOnly(r.trn_date + 'T00:00:00') },
          { key: 'id', header: 'Transfer', cell: (r: any) => <span className="text-xs">{r.trn_id}</span> },
          { key: 'from', header: 'From', cell: (r: any) => r.source },
          { key: 'to', header: 'To', cell: (r: any) => r.destination },
          { key: 'value', header: 'Value', align: 'right', cell: (r: any) => money(r.total_amount) },
          { key: 'status', header: 'Status', cell: (r: any) => <Pill tone="green">{r.status}</Pill> },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}

      <DocDialog
        open={!!form}
        title="New transfer"
        description="Stock leaves the first shop and arrives at the second as soon as you save."
        onClose={() => setForm(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Transfer stock
            </Button>
          </>
        }
      >
        {form && (
          <>
            <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
              <div className="space-y-2">
                <Label>From shop *</Label>
                <SimpleSelect value={form.source ?? ''} onChange={(v) => setForm({ ...form, source: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} placeholder="Select shop" />
              </div>
              <div className="space-y-2">
                <Label>To shop *</Label>
                <SimpleSelect value={form.destination ?? ''} onChange={(v) => setForm({ ...form, destination: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} placeholder="Select shop" />
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
            </div>
            <ItemLines lines={form.lines} setLines={(l) => setForm({ ...form, lines: l })} products={products.data ?? []} costLabel="Unit cost" stockOf={form.source ? stockAt(form.source) : undefined} />
          </>
        )}
      </DocDialog>

      <DocDialog open={!!view} title={view?.trn_id ?? ''} description={view ? `${view.source} → ${view.destination}, ${dateOnly(view.trn_date + 'T00:00:00')}` : ''} onClose={() => setView(null)}>
        {viewItems.loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ItemLines readOnly lines={toLines(viewItems.data ?? [], 'quantity', 'unit_price')} products={[]} costLabel="Unit cost" />}
      </DocDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Purchase Return Notes                                               */
/* ------------------------------------------------------------------ */

const RETURN_REASONS = ['Defective', 'Damaged', 'Expired', 'Wrong item', 'Over-supplied', 'Other'];

function useSuppliers() {
  return useData(async () => {
    const { data, error } = await supabase.from('suppliers').select('*').order('supplier_name');
    if (error) throw error;
    return data ?? [];
  }, [], ['suppliers']);
}

export function PurchaseReturns() {
  const shops = useShops();
  const products = useProductList();
  const stock = useShopStock();
  const suppliers = useSuppliers();
  const list = useData(async () => {
    const { data, error } = await supabase.from('purchase_return_notes').select('*').order('created_at', { ascending: false }).limit(2000);
    if (error) throw error;
    return data ?? [];
  }, [], ['purchase_return_notes']);
  const pager = usePager(list.data ?? []);
  const [form, setForm] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const viewItems = useData(async () => {
    if (!view) return [];
    const { data, error } = await supabase.from('purchase_return_note_items').select('*').eq('prn_id', view.id);
    if (error) throw error;
    return data ?? [];
  }, [view?.id]);
  const shopId = (name: string) => shops.data?.find((s: any) => s.name === name)?.id;

  const save = async () => {
    if (!form.shop) return toast.error('Choose the shop the goods go back from');
    const bad = checkLines(form.lines);
    if (bad) return toast.error(bad);
    setBusy(true);
    try {
      const prn = nextNumber('PRN', (list.data ?? []).map((r: any) => r.prn_number));
      const lines: ItemLine[] = form.lines;
      await moveStock(lines.map((l) => ({ product_id: l.product_id, shop_id: shopId(form.shop)!, change: -l.quantity })), 'Purchase Return', prn);
      const sup = suppliers.data?.find((s: any) => s.id === form.supplier_id);
      const id = crypto.randomUUID();
      const value = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
      const { error } = await supabase.from('purchase_return_notes').insert({
        id,
        prn_number: prn,
        prn_date: form.date || today(),
        supplier: sup?.supplier_name ?? null,
        supplier_id: sup?.id ?? null,
        shop: form.shop,
        grn_no: form.grn_no || null,
        notes: form.notes || null,
        return_value: Number(value.toFixed(2)),
        status: 'Returned',
      });
      if (error) throw new Error(`Stock was removed, but the return note was not saved: ${error.message}`);
      const { error: e2 } = await supabase.from('purchase_return_note_items').insert(
        lines.map((l) => ({ prn_id: id, product_id: l.product_id, product_name: l.product_name, grn_no: form.grn_no || null, return_quantity: l.quantity, unit_cost: l.unit_cost, total_cost: Number((l.quantity * l.unit_cost).toFixed(2)), reason: l.extra ?? 'Other' })),
      );
      if (e2) throw new Error(`Stock was removed, but the product list was not saved: ${e2.message}`);
      toast.success(`${prn} saved`);
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Purchase Return Note"
        description="Goods sent back to a supplier. They come off the shop's stock."
        actions={
          <Button onClick={() => setForm({ date: today(), lines: [] })}>
            <Plus className="h-4 w-4" /> New return
          </Button>
        }
      />
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.id}
        onRowClick={setView}
        empty="No returns yet."
        columns={[
          { key: 'no', header: 'PRN', cell: (r: any) => r.prn_number },
          { key: 'date', header: 'Date', cell: (r: any) => dateOnly(r.prn_date + 'T00:00:00') },
          { key: 'sup', header: 'Supplier', cell: (r: any) => r.supplier ?? '—' },
          { key: 'shop', header: 'Shop', cell: (r: any) => r.shop },
          { key: 'grn', header: 'GRN', cell: (r: any) => r.grn_no ?? '—' },
          { key: 'value', header: 'Value', align: 'right', cell: (r: any) => money(r.return_value) },
        ]}
      />
      {(list.data ?? []).length > 0 && <Pager {...pager} />}

      <DocDialog
        open={!!form}
        title="New purchase return"
        description="The products come off the shop's stock as soon as you save."
        onClose={() => setForm(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save return
            </Button>
          </>
        }
      >
        {form && (
          <>
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2">
                <Label>Supplier</Label>
                <SimpleSelect value={form.supplier_id ?? ''} onChange={(v) => setForm({ ...form, supplier_id: v })} options={[{ value: '', label: 'None' }, ...(suppliers.data ?? []).map((s: any) => ({ value: s.id, label: s.supplier_name }))]} />
              </div>
              <div className="space-y-2">
                <Label>Shop *</Label>
                <SimpleSelect value={form.shop ?? ''} onChange={(v) => setForm({ ...form, shop: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.name, label: s.name }))} placeholder="Select shop" />
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>GRN number (optional)</Label>
                <Input value={form.grn_no ?? ''} onChange={(e) => setForm({ ...form, grn_no: e.target.value })} placeholder="e.g. GRN-1850" />
              </div>
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Notes</Label>
                <Textarea value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
              </div>
            </div>
            <ItemLines
              lines={form.lines}
              setLines={(l) => setForm({ ...form, lines: l })}
              products={products.data ?? []}
              extraLabel="Reason"
              extraOptions={RETURN_REASONS}
              stockOf={form.shop ? (pid) => (stock.data ?? []).find((s: any) => s.shop_id === shopId(form.shop) && s.product_id === pid)?.in_stock ?? 0 : undefined}
            />
          </>
        )}
      </DocDialog>

      <DocDialog open={!!view} title={view?.prn_number ?? ''} description={view ? `${view.supplier ?? 'No supplier'} · ${view.shop} · ${dateOnly(view.prn_date + 'T00:00:00')}` : ''} onClose={() => setView(null)}>
        {view?.notes && <p className="text-sm">{view.notes}</p>}
        {viewItems.loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ItemLines readOnly lines={toLines(viewItems.data ?? [], 'return_quantity', 'unit_cost', 'reason')} products={[]} extraLabel="Reason" />}
      </DocDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Purchase Orders                                                     */
/* ------------------------------------------------------------------ */

const PO_TONE: Record<string, 'gray' | 'blue' | 'green' | 'red'> = { Draft: 'gray', Ordered: 'blue', Received: 'green', Cancelled: 'red' };

export function PurchaseOrders() {
  const shops = useShops();
  const products = useProductList();
  const suppliers = useSuppliers();
  const list = useData(async () => {
    const { data, error } = await supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).limit(2000);
    if (error) throw error;
    return data ?? [];
  }, [], ['purchase_orders']);
  const [status, setStatus] = useState('');
  const rows = (list.data ?? []).filter((r: any) => !status || r.status === status);
  const pager = usePager(rows);
  const [form, setForm] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const viewItems = useData(async () => {
    if (!view) return [];
    const { data, error } = await supabase.from('purchase_order_items').select('*').eq('po_id', view.id);
    if (error) throw error;
    return data ?? [];
  }, [view?.id]);
  const supName = (id: string) => suppliers.data?.find((s: any) => s.id === id)?.supplier_name ?? '—';
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';

  const openEdit = async (po: any | null) => {
    if (!po) return setForm({ date_ordered: today(), status: 'Draft', lines: [] });
    const { data } = await supabase.from('purchase_order_items').select('*').eq('po_id', po.id);
    setView(null);
    setForm({ ...po, lines: toLines(data ?? []) });
  };

  const save = async (newStatus?: string) => {
    if (!form.supplier_id) return toast.error('Choose a supplier');
    const bad = checkLines(form.lines);
    if (bad) return toast.error(bad);
    setBusy(true);
    try {
      const lines: ItemLine[] = form.lines;
      const total = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
      const row = {
        supplier_id: form.supplier_id,
        shop_id: form.shop_id || null,
        date_ordered: form.date_ordered || today(),
        expected_date: form.expected_date || null,
        notes: form.notes || null,
        total_items: lines.length,
        total_amount: Number(total.toFixed(2)),
        status: newStatus ?? form.status ?? 'Draft',
      };
      let id = form.id;
      if (id) {
        const { error } = await supabase.from('purchase_orders').update(row).eq('id', id);
        if (error) throw error;
        const { error: d } = await supabase.from('purchase_order_items').delete().eq('po_id', id);
        if (d) throw d;
      } else {
        id = crypto.randomUUID();
        const po = nextNumber(`PO-${new Date().getFullYear()}`, (list.data ?? []).map((r: any) => r.po_number));
        const { error } = await supabase.from('purchase_orders').insert({ id, po_number: po, ...row });
        if (error) throw error;
      }
      const { error: e2 } = await supabase
        .from('purchase_order_items')
        .insert(lines.map((l) => ({ po_id: id, product_id: l.product_id, product_name: l.product_name, quantity: l.quantity, unit_cost: l.unit_cost, total_cost: Number((l.quantity * l.unit_cost).toFixed(2)) })));
      if (e2) throw e2;
      toast.success('Purchase order saved');
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const setPoStatus = async (po: any, s: string) => {
    const { error } = await supabase.from('purchase_orders').update({ status: s }).eq('id', po.id);
    if (error) return toast.error(friendly(error));
    toast.success(`Marked as ${s}`);
    setView({ ...po, status: s });
    list.reload();
  };

  /** Receiving creates a completed GRN with the ordered products and adds them to the shop's stock. */
  const receive = async (po: any) => {
    const items = viewItems.data ?? [];
    if (!po.shop_id) return toast.error('Edit the order and choose the shop that receives it first');
    if (!items.length) return toast.error('This order has no products');
    if (!confirm(`Receive ${po.po_number} into ${shopName(po.shop_id)}? This creates a Goods Received Note and adds the stock.`)) return;
    setBusy(true);
    try {
      const nos = await fetchAll((a, b) => supabase.from('goods_received_notes').select('grn_no').range(a, b), 50000, 2);
      const grnNo = nextNumber('GRN', nos.map((r: any) => r.grn_no));
      await moveStock(items.map((i: any) => ({ product_id: i.product_id, shop_id: po.shop_id, change: n(i.quantity) })), 'GRN', grnNo);
      const total = items.reduce((s: number, i: any) => s + n(i.total_cost), 0);
      const id = crypto.randomUUID();
      const { error } = await supabase.from('goods_received_notes').insert({
        id,
        grn_no: grnNo,
        grn_number: grnNo,
        grn_date: today(),
        grn_type: 'Purchase',
        supplier_id: po.supplier_id,
        supplier_name: supName(po.supplier_id),
        shop_name: shopName(po.shop_id),
        total_cost: Number(total.toFixed(2)),
        total_amount: Number(total.toFixed(2)),
        status: 'Completed',
        payment_method: '',
        supplier_invoice_no: '',
        additional_info: `Received from ${po.po_number}`,
      });
      if (error) throw new Error(`Stock was added, but the GRN was not saved: ${error.message}`);
      await supabase
        .from('grn_items')
        .insert(items.map((i: any) => ({ grn_id: id, product_id: i.product_id, product_name: i.product_name, quantity: i.quantity, unit_cost: i.unit_cost, total_cost: i.total_cost })));
      await supabase.rpc('increment_supplier_stats', { s_id: po.supplier_id, order_val: total });
      await setPoStatus(po, 'Received');
      toast.success(`${grnNo} created and stock added`);
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        description="Orders to suppliers. Receiving an order creates a Goods Received Note and adds the stock."
        actions={
          <Button onClick={() => openEdit(null)}>
            <Plus className="h-4 w-4" /> New order
          </Button>
        }
      />
      <FilterBar>
        <FilterSelect label="Status:" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, ...Object.keys(PO_TONE).map((s) => ({ value: s, label: s }))]} />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.id}
        onRowClick={setView}
        empty="No purchase orders yet."
        columns={[
          { key: 'no', header: 'Order', cell: (r: any) => r.po_number },
          { key: 'date', header: 'Ordered', cell: (r: any) => (r.date_ordered ? dateOnly(r.date_ordered + 'T00:00:00') : '—') },
          { key: 'sup', header: 'Supplier', cell: (r: any) => supName(r.supplier_id) },
          { key: 'shop', header: 'Shop', cell: (r: any) => (r.shop_id ? shopName(r.shop_id) : '—') },
          { key: 'amount', header: 'Amount', align: 'right', cell: (r: any) => money(r.total_amount) },
          { key: 'status', header: 'Status', cell: (r: any) => <Pill tone={PO_TONE[r.status] ?? 'gray'}>{r.status}</Pill> },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}

      <DocDialog
        open={!!form}
        title={form?.id ? `Edit ${form.po_number}` : 'New purchase order'}
        onClose={() => setForm(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => save()} disabled={busy}>
              Save
            </Button>
            {form?.status !== 'Ordered' && (
              <Button onClick={() => save('Ordered')} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save as ordered
              </Button>
            )}
          </>
        }
      >
        {form && (
          <>
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2">
                <Label>Supplier *</Label>
                <SimpleSelect value={form.supplier_id ?? ''} onChange={(v) => setForm({ ...form, supplier_id: v })} options={(suppliers.data ?? []).map((s: any) => ({ value: s.id, label: s.supplier_name }))} placeholder="Select supplier" />
              </div>
              <div className="space-y-2">
                <Label>Deliver to shop</Label>
                <SimpleSelect value={form.shop_id ?? ''} onChange={(v) => setForm({ ...form, shop_id: v })} options={[{ value: '', label: 'Not decided' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))]} />
              </div>
              <div className="space-y-2">
                <Label>Order date</Label>
                <Input type="date" value={form.date_ordered ?? ''} onChange={(e) => setForm({ ...form, date_ordered: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Expected delivery</Label>
                <Input type="date" value={form.expected_date ?? ''} onChange={(e) => setForm({ ...form, expected_date: e.target.value })} />
              </div>
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Notes</Label>
                <Textarea value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
              </div>
            </div>
            <ItemLines lines={form.lines} setLines={(l) => setForm({ ...form, lines: l })} products={products.data ?? []} />
          </>
        )}
      </DocDialog>

      <DocDialog
        open={!!view}
        title={view?.po_number ?? ''}
        description={view ? `${supName(view.supplier_id)} · ${view.shop_id ? shopName(view.shop_id) : 'shop not decided'}` : ''}
        onClose={() => setView(null)}
        footer={
          view && (
            <>
              {(view.status === 'Draft' || view.status === 'Ordered') && (
                <>
                  <Button variant="ghost" className="text-destructive" onClick={() => setPoStatus(view, 'Cancelled')}>
                    Cancel order
                  </Button>
                  <Button variant="outline" onClick={() => openEdit(view)}>
                    Edit
                  </Button>
                </>
              )}
              {view.status === 'Draft' && <Button onClick={() => setPoStatus(view, 'Ordered')}>Mark as ordered</Button>}
              {view.status === 'Ordered' && (
                <Button onClick={() => receive(view)} disabled={busy || viewItems.loading}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} Receive into stock
                </Button>
              )}
            </>
          )
        }
      >
        {view && (
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-2">
            <Detail label="Status">
              <Pill tone={PO_TONE[view.status] ?? 'gray'}>{view.status}</Pill>
            </Detail>
            <Detail label="Ordered">{view.date_ordered ? dateOnly(view.date_ordered + 'T00:00:00') : '—'}</Detail>
            <Detail label="Expected">{view.expected_date ? dateOnly(view.expected_date + 'T00:00:00') : '—'}</Detail>
            {view.notes && (
              <Detail label="Notes" wide>
                {view.notes}
              </Detail>
            )}
          </div>
        )}
        {viewItems.loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ItemLines readOnly lines={toLines(viewItems.data ?? [])} products={[]} />}
      </DocDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory Counts                                                    */
/* ------------------------------------------------------------------ */

type CountLine = { product_id: string; product_name: string; expected: number; counted: string };

export function InventoryCounts() {
  const shops = useShops();
  const products = useProductList();
  const stock = useShopStock();
  const cats = useCategories();
  const list = useData(async () => {
    const { data, error } = await supabase.from('inventory_counts').select('*').order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return data ?? [];
  }, [], ['inventory_counts']);
  const pager = usePager(list.data ?? []);
  const [form, setForm] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const start = () => {
    if (!form.shop_id) return toast.error('Choose a shop');
    const inShop = new Map((stock.data ?? []).filter((s: any) => s.shop_id === form.shop_id).map((s: any) => [s.product_id, n(s.in_stock)]));
    const lines: CountLine[] = (products.data ?? [])
      .filter((p: any) => p.status !== 'inactive' && (!form.category || p.category === form.category) && (inShop.has(p.id) || form.category))
      .map((p: any) => ({ product_id: p.id, product_name: p.name, expected: inShop.get(p.id) ?? 0, counted: '' }));
    setForm({ ...form, lines, started: true });
  };

  const open = async (c: any) => {
    const { data, error } = await supabase.from('inventory_count_items').select('*').eq('count_id', c.id).order('product_name');
    if (error) return toast.error(error.message);
    setForm({ ...c, started: true, lines: (data ?? []).map((i: any) => ({ product_id: i.product_id, product_name: i.product_name, expected: n(i.expected), counted: i.counted == null ? '' : String(i.counted) })) });
  };

  const persist = async (complete: boolean) => {
    const lines: CountLine[] = form.lines;
    const counted = lines.filter((l) => l.counted.trim() !== '');
    if (complete && counted.length === 0) return toast.error('Enter at least one counted quantity');
    if (complete && !confirm(`Set the stock of ${counted.length} products at ${shops.data?.find((s: any) => s.id === form.shop_id)?.name} to the counted quantities? Products left blank are not changed.`)) return;
    setBusy(true);
    try {
      let id = form.id;
      const number = form.count_number ?? nextNumber('CNT', (list.data ?? []).map((c: any) => c.count_number), 4);
      const head = {
        count_number: number,
        count_date: form.count_date || today(),
        shop_id: form.shop_id,
        shop_name: shops.data?.find((s: any) => s.id === form.shop_id)?.name,
        category: form.category || null,
        notes: form.notes || null,
        status: complete ? 'Completed' : 'Draft',
        completed_at: complete ? new Date().toISOString() : null,
      };
      if (complete) await moveStock(counted.map((l) => ({ product_id: l.product_id, shop_id: form.shop_id, set_to: parseInt(l.counted, 10) || 0 })), 'Stock Count', number);
      if (id) {
        const { error } = await supabase.from('inventory_counts').update(head).eq('id', id);
        if (error) throw error;
        await supabase.from('inventory_count_items').delete().eq('count_id', id);
      } else {
        id = crypto.randomUUID();
        const { error } = await supabase.from('inventory_counts').insert({ id, ...head });
        if (error) throw error;
      }
      const { error: e2 } = await supabase
        .from('inventory_count_items')
        .insert(lines.map((l) => ({ count_id: id, product_id: l.product_id, product_name: l.product_name, expected: l.expected, counted: l.counted.trim() === '' ? null : parseInt(l.counted, 10) || 0 })));
      if (e2) throw e2;
      toast.success(complete ? 'Count completed and stock updated' : 'Count saved');
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const lines: CountLine[] = form?.lines ?? [];
  const shown = lines.filter((l) => !q || l.product_name.toLowerCase().includes(q.toLowerCase()));
  const setCounted = (pid: string, v: string) => setForm({ ...form, lines: lines.map((l) => (l.product_id === pid ? { ...l, counted: v.replace(/[^0-9]/g, '') } : l)) });
  const done = form?.status === 'Completed';

  return (
    <>
      <PageHeader
        title="Inventory Counts"
        description="Count what is on the shelves; completing a count sets the shop's stock to the counted numbers"
        actions={
          <Button onClick={() => setForm({ count_date: today(), lines: [] })}>
            <Plus className="h-4 w-4" /> New count
          </Button>
        }
      />
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(c: any) => c.id}
        onRowClick={open}
        empty="No counts yet."
        columns={[
          { key: 'no', header: 'Count', cell: (c: any) => c.count_number },
          { key: 'date', header: 'Date', cell: (c: any) => dateOnly(c.count_date + 'T00:00:00') },
          { key: 'shop', header: 'Shop', cell: (c: any) => c.shop_name },
          { key: 'cat', header: 'Category', cell: (c: any) => c.category ?? 'All' },
          { key: 'status', header: 'Status', cell: (c: any) => <Pill tone={c.status === 'Completed' ? 'green' : 'orange'}>{c.status}</Pill> },
        ]}
      />
      {(list.data ?? []).length > 0 && <Pager {...pager} />}

      <DocDialog
        open={!!form}
        title={form?.count_number ? `${form.count_number}${done ? ' (completed)' : ''}` : 'New inventory count'}
        description={form?.started ? `${lines.filter((l) => l.counted !== '').length} of ${lines.length} products counted` : 'Choose what to count. Products already in the shop are listed.'}
        onClose={() => setForm(null)}
        footer={
          form?.started &&
          !done && (
            <>
              <Button variant="outline" onClick={() => setForm(null)}>
                Close
              </Button>
              <Button variant="outline" onClick={() => persist(false)} disabled={busy}>
                Save and continue later
              </Button>
              <Button onClick={() => persist(true)} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Complete count
              </Button>
            </>
          )
        }
      >
        {form && !form.started && (
          <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
            <div className="space-y-2">
              <Label>Shop *</Label>
              <SimpleSelect value={form.shop_id ?? ''} onChange={(v) => setForm({ ...form, shop_id: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} placeholder="Select shop" />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <SimpleSelect value={form.category ?? ''} onChange={(v) => setForm({ ...form, category: v })} options={[{ value: '', label: 'All categories' }, ...(cats.data ?? []).map((c) => ({ value: c, label: c }))]} />
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" value={form.count_date} onChange={(e) => setForm({ ...form, count_date: e.target.value })} />
            </div>
            <div className="flex items-end">
              <Button className="w-full" onClick={start} disabled={stock.loading || products.loading}>
                Start counting
              </Button>
            </div>
          </div>
        )}
        {form?.started && (
          <>
            <SearchInput value={q} onChange={setQ} placeholder="Find a product..." />
            <div className="rounded-md border max-h-[55vh] overflow-y-auto max-md:max-h-none">
              <Table className="m-cards">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">System says</TableHead>
                    <TableHead className="w-32">Counted</TableHead>
                    <TableHead className="text-right">Difference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((l) => {
                    const diff = l.counted === '' ? null : (parseInt(l.counted, 10) || 0) - l.expected;
                    return (
                      <TableRow key={l.product_id}>
                        <TableCell className="m-title">{l.product_name}</TableCell>
                        <TableCell data-label="System says" className="text-right">
                          {l.expected}
                        </TableCell>
                        <TableCell data-label="Counted">
                          {done ? l.counted || '—' : <Input inputMode="numeric" value={l.counted} placeholder="—" onChange={(e) => setCounted(l.product_id, e.target.value)} />}
                        </TableCell>
                        <TableCell data-label="Difference" className="text-right">
                          {diff === null ? '' : <span className={diff < 0 ? 'text-destructive' : diff > 0 ? 'text-green-700' : ''}>{diff > 0 ? `+${diff}` : diff}</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </DocDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Productions                                                         */
/* ------------------------------------------------------------------ */

export function Productions() {
  const shops = useShops();
  const products = useProductList();
  const list = useData(async () => {
    const { data, error } = await supabase.from('productions').select('*').order('created_at', { ascending: false }).limit(2000);
    if (error) throw error;
    return data ?? [];
  }, [], ['productions']);
  const pager = usePager(list.data ?? []);
  const [form, setForm] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const viewItems = useData(async () => {
    if (!view) return [];
    const { data, error } = await supabase.from('production_items').select('*').eq('production_id', view.id);
    if (error) throw error;
    return data ?? [];
  }, [view?.id]);

  const save = async () => {
    const qty = parseInt(form.quantity, 10);
    if (!form.product_id) return toast.error('Choose the product that was made');
    if (!form.shop_id) return toast.error('Choose the shop');
    if (!qty || qty <= 0) return toast.error('Enter how many were made');
    const lines: ItemLine[] = form.lines;
    if (lines.some((l) => l.quantity <= 0)) return toast.error('Each ingredient needs a quantity');
    setBusy(true);
    try {
      const number = nextNumber('PROD', (list.data ?? []).map((r: any) => r.production_number), 4);
      await moveStock(
        [{ product_id: form.product_id, shop_id: form.shop_id, change: qty }, ...lines.map((l) => ({ product_id: l.product_id, shop_id: form.shop_id, change: -l.quantity }))],
        'Production',
        number,
      );
      const id = crypto.randomUUID();
      const cost = lines.length ? lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0) : Number(form.total_cost || 0);
      const { error } = await supabase.from('productions').insert({
        id,
        production_number: number,
        production_date: form.date || today(),
        finished_product_id: form.product_id,
        finished_product_name: form.product_name,
        quantity_produced: qty,
        shop_id: form.shop_id,
        shop_name: shops.data?.find((s: any) => s.id === form.shop_id)?.name,
        status: 'Completed',
        notes: form.notes || null,
        total_cost: Number(cost.toFixed(2)),
        completed_at: new Date().toISOString(),
      });
      if (error) throw new Error(`Stock was changed, but the production was not saved: ${error.message}`);
      if (lines.length) {
        const { error: e2 } = await supabase
          .from('production_items')
          .insert(lines.map((l) => ({ production_id: id, product_id: l.product_id, product_name: l.product_name, quantity: l.quantity, unit_cost: l.unit_cost })));
        if (e2) throw e2;
      }
      toast.success(`${number}: ${qty} × ${form.product_name} added to stock`);
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Productions"
        description="Products you make (for example scones): adds them to stock and takes the ingredients off"
        actions={
          <Button onClick={() => setForm({ date: today(), quantity: '', lines: [] })}>
            <Plus className="h-4 w-4" /> New production
          </Button>
        }
      />
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.id}
        onRowClick={setView}
        empty="No productions yet."
        columns={[
          { key: 'no', header: 'Production', cell: (r: any) => r.production_number },
          { key: 'date', header: 'Date', cell: (r: any) => dateOnly(r.production_date + 'T00:00:00') },
          { key: 'prod', header: 'Product', cell: (r: any) => r.finished_product_name },
          { key: 'qty', header: 'Made', align: 'right', cell: (r: any) => r.quantity_produced },
          { key: 'shop', header: 'Shop', cell: (r: any) => r.shop_name },
          { key: 'cost', header: 'Cost', align: 'right', cell: (r: any) => money(r.total_cost) },
        ]}
      />
      {(list.data ?? []).length > 0 && <Pager {...pager} />}

      <DocDialog
        open={!!form}
        title="New production"
        description="The finished product is added to the shop's stock, and any ingredients you list are taken off."
        onClose={() => setForm(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save production
            </Button>
          </>
        }
      >
        {form && (
          <>
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Product made *</Label>
                <ProductPicker products={products.data ?? []} value={form.product_id ?? ''} onChange={(p) => setForm({ ...form, product_id: p.id, product_name: p.name })} />
              </div>
              <div className="space-y-2">
                <Label>Quantity made *</Label>
                <Input type="number" inputMode="numeric" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Shop *</Label>
                <SimpleSelect value={form.shop_id ?? ''} onChange={(v) => setForm({ ...form, shop_id: v })} options={(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} placeholder="Select shop" />
              </div>
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              {form.lines.length === 0 && (
                <div className="space-y-2">
                  <Label>Total cost</Label>
                  <Input type="number" inputMode="decimal" step="0.01" value={form.total_cost ?? ''} onChange={(e) => setForm({ ...form, total_cost: e.target.value })} placeholder="If no ingredients are listed" />
                </div>
              )}
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Notes</Label>
                <Textarea value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
              </div>
            </div>
            <div>
              <h4 className="font-semibold mb-2">Ingredients used (optional)</h4>
              <ItemLines lines={form.lines} setLines={(l) => setForm({ ...form, lines: l })} products={products.data ?? []} />
            </div>
          </>
        )}
      </DocDialog>

      <DocDialog open={!!view} title={view?.production_number ?? ''} description={view ? `${view.quantity_produced} × ${view.finished_product_name} at ${view.shop_name}` : ''} onClose={() => setView(null)}>
        {view?.notes && <p className="text-sm">{view.notes}</p>}
        {viewItems.loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (viewItems.data ?? []).length ? (
          <ItemLines readOnly lines={toLines(viewItems.data ?? [])} products={[]} />
        ) : (
          <p className="text-sm text-muted-foreground">No ingredients were listed. Cost: {money(view?.total_cost)}</p>
        )}
      </DocDialog>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Suppliers                                                           */
/* ------------------------------------------------------------------ */

export function Suppliers() {
  return (
    <CrudPage
      title="Suppliers"
      description="The companies you buy from"
      table="suppliers"
      noun="supplier"
      order={{ column: 'supplier_name' }}
      searchKeys={['supplier_name', 'contact_person', 'phone', 'city']}
      filters={[{ key: 'status', label: 'Status:', options: [{ value: '', label: 'All' }, { value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }] }]}
      defaults={{ status: 'Active', country: 'Zimbabwe' }}
      columns={[
        { key: 'name', header: 'Supplier', cell: (s: any) => s.supplier_name },
        { key: 'contact', header: 'Contact', cell: (s: any) => [s.contact_person, s.phone].filter(Boolean).join(' · ') || '—' },
        { key: 'city', header: 'City', cell: (s: any) => s.city ?? '—' },
        { key: 'orders', header: 'GRNs', align: 'right', cell: (s: any) => s.total_orders ?? 0 },
        { key: 'value', header: 'Total bought', align: 'right', cell: (s: any) => money(s.total_value) },
        { key: 'status', header: 'Status', cell: (s: any) => <ActivePill value={s.status} /> },
      ]}
      fields={[
        { key: 'supplier_name', label: 'Supplier name', required: true, full: true },
        { key: 'contact_person', label: 'Contact person' },
        { key: 'phone', label: 'Phone', type: 'tel' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'payment_terms', label: 'Payment terms', placeholder: 'e.g. Cash on delivery' },
        { key: 'address', label: 'Address', full: true },
        { key: 'city', label: 'City' },
        { key: 'country', label: 'Country' },
        { key: 'status', label: 'Status', type: 'select', options: [{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }] },
      ]}
      toRow={(f) => ({
        supplier_name: String(f.supplier_name).trim(),
        contact_person: f.contact_person || null,
        phone: f.phone || null,
        email: f.email || null,
        payment_terms: f.payment_terms || null,
        address: f.address || null,
        city: f.city || null,
        country: f.country || null,
        status: f.status || 'Active',
        updated_at: new Date().toISOString(),
      })}
      deleteWarning={(s: any) => `Delete ${s.supplier_name}? Old GRNs keep the name. To keep the history tidy, consider setting the supplier to Inactive instead.`}
    />
  );
}
