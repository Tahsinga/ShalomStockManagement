import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Loader2, Plus, SquarePen, Trash2 } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { dateOnly } from '@/lib/format';
import { formatCurrency as money } from '@/lib/periods';
import { toast } from '@/lib/toast';
import { PageHeader, FilterBar, FilterSelect, SearchInput, DataTable, Pager, usePager, ErrorNote, Pill } from '@/components/page';
import { ProductPicker, useShops, useProductList, friendly } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const n = (v: any) => Number(v || 0);
const today = () => format(new Date(), 'yyyy-MM-dd');
const day = (v: any) => String(v ?? '').slice(0, 10);

function useCategories() {
  return useData(async () => {
    const { data, error } = await supabase.from('categories').select('name').order('name');
    if (error) throw error;
    return (data ?? []).map((c: any) => c.name as string);
  }, []);
}

/** Running = active, and today falls between the start and end days. */
function planState(p: any): { label: string; tone: 'green' | 'gray' | 'orange' | 'blue' } {
  if (p.status !== 'active') return { label: 'Off', tone: 'gray' };
  const t = today();
  if (day(p.start_date) > t) return { label: 'Starts later', tone: 'blue' };
  if (day(p.end_date) < t) return { label: 'Ended', tone: 'orange' };
  return { label: 'Running', tone: 'green' };
}

/* ------------------------------------------------------------------ */
/* Discount Plans and Pricing Plans (same form, read the same way by  */
/* the tills: all / category by name / product by id)                  */
/* ------------------------------------------------------------------ */

type Kind = 'discount' | 'pricing';

function PlansPage({ kind }: { kind: Kind }) {
  const table = kind === 'discount' ? 'discount_plans' : 'pricing_plans';
  const shops = useShops();
  const products = useProductList();
  const cats = useCategories();
  const list = useData(async () => {
    const { data, error } = await supabase.from(table).select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }, [table], [table]);
  const pager = usePager(list.data ?? []);
  const [form, setForm] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const shopName = (id: string | null) => (id ? shops.data?.find((s: any) => s.id === id)?.name ?? '—' : 'All shops');

  const open = (p: any | null) =>
    setForm(
      p
        ? {
            ...p,
            start_date: day(p.start_date),
            end_date: day(p.end_date),
            value: kind === 'discount' ? String(p.discount_value ?? '') : String(Math.round((1 - n(p.price_multiplier)) * 10000) / 100),
            shop_id: p.shop_id ?? '',
          }
        : { name: '', discount_type: 'percentage', applicable_to: 'all', status: 'active', start_date: today(), end_date: today(), value: '', shop_id: '' },
    );

  const save = async () => {
    const value = Number(form.value);
    if (!String(form.name ?? '').trim()) return toast.error('Give the plan a name');
    if (!Number.isFinite(value) || value <= 0) return toast.error('Enter a value above 0');
    if ((kind === 'pricing' || form.discount_type === 'percentage') && value >= 100) return toast.error('A percentage must be below 100');
    if (form.applicable_to === 'product' && !form.target_id) return toast.error('Choose the product');
    if (form.applicable_to === 'category' && !form.target_name) return toast.error('Choose the category');
    if (!form.start_date || !form.end_date) return toast.error('Choose the start and end days');
    if (form.end_date < form.start_date) return toast.error('The end day is before the start day');
    setBusy(true);
    const target =
      form.applicable_to === 'product'
        ? { target_id: form.target_id, target_name: products.data?.find((p: any) => p.id === form.target_id)?.name ?? form.target_name ?? null }
        : form.applicable_to === 'category'
          ? { target_id: null, target_name: form.target_name }
          : { target_id: null, target_name: null };
    const common = {
      name: String(form.name).trim(),
      applicable_to: form.applicable_to,
      ...target,
      status: form.status,
      shop_id: form.shop_id || null,
      updated_at: new Date().toISOString(),
    };
    // Discount plan dates are timestamps: store the whole days in Zimbabwe time, so the tills include the last day.
    const row: Record<string, any> =
      kind === 'discount'
        ? { ...common, discount_type: form.discount_type, discount_value: value, start_date: `${form.start_date}T00:00:00+02:00`, end_date: `${form.end_date}T23:59:59+02:00` }
        : {
            ...common,
            description: form.description || null,
            shop_name: form.shop_id ? shopName(form.shop_id) : null,
            price_multiplier: Math.round((1 - value / 100) * 10000) / 10000,
            start_date: form.start_date,
            end_date: form.end_date,
          };
    const { error } = form.id ? await supabase.from(table).update(row).eq('id', form.id) : await supabase.from(table).insert(row);
    setBusy(false);
    if (error) return toast.error(friendly(error));
    toast.success('Plan saved. The tills pick it up automatically.');
    setForm(null);
    list.reload();
  };

  const remove = async (p: any) => {
    if (!confirm(`Delete the plan "${p.name}"?`)) return;
    const { error } = await supabase.from(table).delete().eq('id', p.id);
    if (error) return toast.error(friendly(error));
    list.reload();
  };

  const target = (p: any) => (p.applicable_to === 'all' ? 'All products' : p.applicable_to === 'category' ? `Category: ${p.target_name}` : p.target_name ?? 'One product');
  const amount = (p: any) =>
    kind === 'discount' ? (p.discount_type === 'percentage' ? `${n(p.discount_value)}% off` : `${money(p.discount_value)} off`) : `${Math.round((1 - n(p.price_multiplier)) * 10000) / 100}% off`;

  return (
    <>
      <PageHeader
        title={kind === 'discount' ? 'Discount Plans' : 'Pricing Plans'}
        description={
          kind === 'discount'
            ? 'Money or percentage off, for a set period. The tills apply the best discount automatically.'
            : 'Special prices for a period, as a percentage of the normal price. If a discount also applies, the till uses the lower price.'
        }
        actions={
          <Button onClick={() => open(null)}>
            <Plus className="h-4 w-4" /> New plan
          </Button>
        }
      />
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(p: any) => p.id}
        empty="No plans yet."
        columns={[
          { key: 'name', header: 'Plan', cell: (p: any) => <span className="font-medium">{p.name}</span> },
          { key: 'amount', header: 'Amount', cell: amount },
          { key: 'target', header: 'Applies to', cell: target },
          { key: 'shop', header: 'Shop', cell: (p: any) => shopName(p.shop_id) },
          { key: 'dates', header: 'Dates', cell: (p: any) => `${dateOnly(day(p.start_date) + 'T00:00:00')} – ${dateOnly(day(p.end_date) + 'T00:00:00')}` },
          { key: 'state', header: 'Status', cell: (p: any) => <Pill tone={planState(p).tone}>{planState(p).label}</Pill> },
          {
            key: 'act',
            header: 'Actions',
            align: 'right',
            cell: (p: any) => (
              <div className="flex justify-end gap-1 max-md:gap-2 max-md:border-t max-md:pt-2">
                <Button variant="ghost" size="icon" className="h-8 w-8 max-md:h-11 max-md:flex-1" aria-label="Edit" onClick={() => open(p)}>
                  <SquarePen className="h-4 w-4" /> <span className="md:hidden">Edit</span>
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive max-md:h-11 max-md:flex-1" aria-label="Delete" onClick={() => remove(p)}>
                  <Trash2 className="h-4 w-4" /> <span className="md:hidden">Delete</span>
                </Button>
              </div>
            ),
          },
        ]}
      />
      {(list.data ?? []).length > 0 && <Pager {...pager} />}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Edit plan' : 'New plan'}</DialogTitle>
            <DialogDescription>The plan runs from the start of the first day to the end of the last day.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2 col-span-2 max-md:col-span-1">
                <Label>Name *</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Month-end special" />
              </div>
              {kind === 'discount' && (
                <div className="space-y-2">
                  <Label>Type</Label>
                  <SimpleSelect value={form.discount_type} onChange={(v) => setForm({ ...form, discount_type: v || 'percentage' })} options={[{ value: 'percentage', label: 'Percentage off' }, { value: 'fixed', label: 'Amount off ($)' }]} />
                </div>
              )}
              <div className="space-y-2">
                <Label>{kind === 'pricing' || form.discount_type === 'percentage' ? 'Percentage off *' : 'Amount off ($) *'}</Label>
                <Input type="number" inputMode="decimal" step="0.01" min={0} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Applies to</Label>
                <SimpleSelect
                  value={form.applicable_to}
                  onChange={(v) => setForm({ ...form, applicable_to: v || 'all', target_id: null, target_name: null })}
                  options={[{ value: 'all', label: 'All products' }, { value: 'category', label: 'One category' }, { value: 'product', label: 'One product' }]}
                />
              </div>
              {form.applicable_to === 'category' && (
                <div className="space-y-2">
                  <Label>Category *</Label>
                  <SimpleSelect value={form.target_name ?? ''} onChange={(v) => setForm({ ...form, target_name: v })} options={(cats.data ?? []).map((c) => ({ value: c, label: c }))} placeholder="Select category" />
                </div>
              )}
              {form.applicable_to === 'product' && (
                <div className="space-y-2 col-span-2 max-md:col-span-1">
                  <Label>Product *</Label>
                  <ProductPicker products={products.data ?? []} value={form.target_id ?? ''} onChange={(p) => setForm({ ...form, target_id: p.id, target_name: p.name })} />
                </div>
              )}
              <div className="space-y-2">
                <Label>Shop</Label>
                <SimpleSelect value={form.shop_id} onChange={(v) => setForm({ ...form, shop_id: v })} options={[{ value: '', label: 'All shops' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))]} />
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <SimpleSelect value={form.status} onChange={(v) => setForm({ ...form, status: v || 'active' })} options={[{ value: 'active', label: 'On' }, { value: 'inactive', label: 'Off' }]} />
              </div>
              <div className="space-y-2">
                <Label>First day *</Label>
                <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Last day *</Label>
                <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export const DiscountPlans = () => <PlansPage kind="discount" />;
export const PricingPlans = () => <PlansPage kind="pricing" />;

/* ------------------------------------------------------------------ */
/* Price Change                                                        */
/* ------------------------------------------------------------------ */

type Method = 'percent' | 'amount' | 'set';

export function PriceChange() {
  const products = useProductList();
  const shops = useShops();
  const cats = useCategories();
  const [shop, setShop] = useState('');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [method, setMethod] = useState<Method>('percent');
  const [value, setValue] = useState('');
  const [round, setRound] = useState('0.05');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const shopPrices = useData(async () => {
    if (!shop) return new Map<string, number>();
    const rows = await fetchAll((a, b) => supabase.from('product_shop_stock').select('product_id, price').eq('shop_id', shop).order('id').range(a, b), 50000, 2);
    return new Map(rows.filter((r: any) => r.price != null).map((r: any) => [r.product_id, n(r.price)]));
  }, [shop], ['product_shop_stock']);

  const current = (p: any) => (shop ? shopPrices.data?.get(p.id) ?? n(p.price) : n(p.price));
  const newPrice = (old: number) => {
    const v = Number(value);
    if (!value || !Number.isFinite(v)) return old;
    let x = method === 'percent' ? old * (1 + v / 100) : method === 'amount' ? old + v : v;
    const r = Number(round);
    if (r > 0) x = Math.round(x / r) * r;
    return Math.max(0, Math.round(x * 100) / 100);
  };

  const rows = useMemo(
    () =>
      (products.data ?? []).filter(
        (p: any) => p.status !== 'inactive' && (!cat || p.category === cat) && (!q || `${p.name} ${p.code}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [products.data, cat, q],
  );
  const pager = usePager(rows, 20);
  const chosen = rows.filter((p: any) => picked.has(p.id));
  const changes = chosen.map((p: any) => ({ p, old: current(p), now: newPrice(current(p)) })).filter((c) => c.now !== c.old);
  const allShown = rows.length > 0 && rows.every((p: any) => picked.has(p.id));

  const toggle = (id: string) => {
    const s = new Set(picked);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setPicked(s);
  };
  const toggleAll = () => {
    const s = new Set(picked);
    for (const p of rows) allShown ? s.delete((p as any).id) : s.add((p as any).id);
    setPicked(s);
  };

  const apply = async () => {
    if (!changes.length) return toast.error('Nothing would change. Pick products and enter a change.');
    if (changes.some((c) => c.now <= 0)) return toast.error('Some new prices would be $0. Check the change.');
    const where = shop ? shops.data?.find((s: any) => s.id === shop)?.name : 'all shops';
    if (!confirm(`Change the price of ${changes.length} products at ${where}? The tills get the new prices straight away.`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_product_prices', { p_items: changes.map((c) => ({ id: c.p.id, price: c.now })), p_shop: shop || null });
    setBusy(false);
    if (error) return toast.error(friendly(error));
    toast.success(`${changes.length} prices changed`);
    setPicked(new Set());
    setValue('');
    products.reload();
    shopPrices.reload();
  };

  return (
    <>
      <PageHeader title="Price Change" description="Change many selling prices at once, for every shop or for one shop" />
      <Card className="p-4 mb-6 grid grid-cols-4 gap-4 items-end max-lg:grid-cols-2 max-md:grid-cols-1">
        <div className="space-y-2">
          <Label>Shop</Label>
          <SimpleSelect value={shop} onChange={setShop} options={[{ value: '', label: 'All shops (main price)' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))]} />
        </div>
        <div className="space-y-2">
          <Label>Change</Label>
          <SimpleSelect
            value={method}
            onChange={(v) => setMethod((v || 'percent') as Method)}
            options={[
              { value: 'percent', label: 'Up or down by %' },
              { value: 'amount', label: 'Up or down by $' },
              { value: 'set', label: 'Set to a price' },
            ]}
          />
        </div>
        <div className="space-y-2">
          <Label>{method === 'percent' ? 'Percentage (minus to lower)' : method === 'amount' ? 'Amount in $ (minus to lower)' : 'New price ($)'}</Label>
          <Input type="number" inputMode="decimal" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder={method === 'set' ? '1.50' : '10'} />
        </div>
        <div className="space-y-2">
          <Label>Round to</Label>
          <SimpleSelect
            value={round}
            onChange={(v) => setRound(v || '0')}
            options={[
              { value: '0', label: 'Exact cents' },
              { value: '0.05', label: 'Nearest 5c' },
              { value: '0.1', label: 'Nearest 10c' },
              { value: '0.5', label: 'Nearest 50c' },
            ]}
          />
        </div>
      </Card>
      <FilterBar>
        <SearchInput className="w-64 max-md:w-full max-md:col-span-2" value={q} onChange={setQ} placeholder="Search products..." />
        <FilterSelect label="Category:" value={cat} onChange={setCat} options={[{ value: '', label: 'All' }, ...(cats.data ?? []).map((c) => ({ value: c, label: c }))]} />
        <Button variant="outline" onClick={toggleAll} className="max-md:col-span-2">
          {allShown ? 'Untick all shown' : `Tick all shown (${rows.length})`}
        </Button>
      </FilterBar>
      <ErrorNote error={products.error || shopPrices.error} />
      <DataTable
        loading={products.loading || shopPrices.loading}
        rows={pager.pageRows}
        rowKey={(p: any) => p.id}
        onRowClick={(p: any) => toggle(p.id)}
        empty="No products match."
        columns={[
          { key: 'tick', header: '', cell: (p: any) => <input type="checkbox" className="h-4 w-4 accent-primary" checked={picked.has(p.id)} readOnly /> },
          { key: 'name', header: 'Product', cell: (p: any) => <span className="font-medium">{p.name}</span> },
          { key: 'cat', header: 'Category', cell: (p: any) => p.category ?? '—' },
          { key: 'cost', header: 'Cost', align: 'right', cell: (p: any) => money(p.cost) },
          { key: 'now', header: 'Current price', align: 'right', cell: (p: any) => money(current(p)) },
          {
            key: 'new',
            header: 'New price',
            align: 'right',
            cell: (p: any) => {
              if (!picked.has(p.id)) return <span className="text-muted-foreground">—</span>;
              const x = newPrice(current(p));
              return <span className={x < n(p.cost) ? 'text-destructive font-semibold' : 'font-semibold'}>{money(x)}</span>;
            },
          },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
      <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-4 rounded-lg border bg-card p-4 shadow-sm max-md:flex-col max-md:items-stretch">
        <p className="text-sm">
          <span className="font-semibold">{picked.size}</span> ticked, <span className="font-semibold">{changes.length}</span> prices will change
          {changes.some((c) => c.now < n(c.p.cost)) && <span className="text-destructive"> · some new prices are below cost (in red)</span>}
        </p>
        <Button onClick={apply} disabled={busy || !changes.length}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Apply price change
        </Button>
      </div>
    </>
  );
}
