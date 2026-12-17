/**
 * Shared building blocks for the admin pages: list-and-edit pages, period and shop filters,
 * a product picker, item lines for stock documents, and server-side paging.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronsUpDown, Loader2, Plus, SquarePen, Trash2 } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { useLiveRefresh } from '@/lib/live';
import { downloadCsv } from '@/lib/format';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { periodRange, PERIOD_OPTIONS, type Period } from '@/lib/periods';
import { PageHeader, ExportButton, FilterBar, FilterSelect, SearchInput, DataTable, Pager, usePager, ErrorNote, type Column } from './page';
import { Button } from './ui/button';
import { Input, Label, Textarea } from './ui/input';
import { SimpleSelect } from './ui/select';
import { Switch, Popover, PopoverContent, PopoverTrigger } from './ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './ui/command';
import { DateRangePicker, type DateRange } from './ui/calendar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

/* ------------------------------------------------------------------ */
/* Shared lookups                                                      */
/* ------------------------------------------------------------------ */

export function useShops() {
  return useData(async () => {
    const { data, error } = await supabase.from('shops').select('*').order('name');
    if (error) throw error;
    return data ?? [];
  }, [], ['shops']);
}

export function useEmployees() {
  return useData(async () => {
    const { data, error } = await supabase
      .from('employees')
      .select('employee_id, first_name, last_name, role, shop, status, contact_info, username, created_at')
      .order('first_name');
    if (error) throw error;
    return data ?? [];
  }, [], ['employees']);
}

export function useProductList() {
  return useData(
    () => fetchAll((a, b) => supabase.from('products').select('id, name, code, category, cost, price, status, in_stock, reorder_level').order('name').order('id').range(a, b), 50000, 2),
    [],
    ['products'],
  );
}

export const personName = (e: any) => (e ? `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim() || '—' : '—');

export const shopOptions = (shops: any[] | null, allLabel = 'All shops') => [
  { value: '', label: allLabel },
  ...(shops ?? []).map((s: any) => ({ value: s.id, label: s.name })),
];

/* ------------------------------------------------------------------ */
/* Period filter                                                       */
/* ------------------------------------------------------------------ */

export type PeriodValue = { period: Period | 'custom'; range?: DateRange };

export function rangeOf(v: PeriodValue): { from: Date; to: Date } {
  if (v.period === 'custom' && v.range?.from) {
    const to = new Date(v.range.to ?? v.range.from);
    to.setHours(23, 59, 59, 999);
    const from = new Date(v.range.from);
    from.setHours(0, 0, 0, 0);
    return { from, to };
  }
  return periodRange(v.period === 'custom' ? 'today' : v.period);
}

export function PeriodFilter({ value, onChange }: { value: PeriodValue; onChange: (v: PeriodValue) => void }) {
  return (
    <>
      <FilterSelect
        label="Period:"
        value={value.period}
        onChange={(p) => onChange({ period: (p || 'today') as PeriodValue['period'], range: value.range })}
        options={[...PERIOD_OPTIONS, { value: 'custom', label: 'Pick dates...' }]}
      />
      {value.period === 'custom' && (
        <DateRangePicker value={value.range} onChange={(r) => onChange({ period: 'custom', range: r })} className="max-md:col-span-2 max-md:w-full" />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Product picker and item lines (transfers, returns, orders, ...)     */
/* ------------------------------------------------------------------ */

export function ProductPicker({
  products,
  value,
  onChange,
  placeholder = 'Select a product...',
  className,
}: {
  products: any[];
  value: string;
  onChange: (p: any) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const picked = products.find((p) => p.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className={cn('w-full justify-between font-normal', className)}>
          <span className="truncate">{picked ? picked.name : placeholder}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[260px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search products..." />
          <CommandList>
            <CommandEmpty>No product found.</CommandEmpty>
            <CommandGroup>
              {products.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`${p.name} ${p.code ?? ''} ${p.id}`}
                  onSelect={() => {
                    onChange(p);
                    setOpen(false);
                  }}
                >
                  <Check className={cn('mr-2 h-4 w-4', value === p.id ? 'opacity-100' : 'opacity-0')} />
                  <span className="flex-1">{p.name}</span>
                  {p.code && <span className="text-xs text-muted-foreground">{p.code}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export type ItemLine = { key: string; product_id: string; product_name: string; product_code?: string; quantity: number; unit_cost: number; extra?: string };

export const newLine = (p: any, cost?: number): ItemLine => ({
  key: crypto.randomUUID(),
  product_id: p.id,
  product_name: p.name,
  product_code: p.code ?? '',
  quantity: 1,
  unit_cost: Number(cost ?? p.cost ?? 0),
});

/** Editable product lines: pick a product, set quantity (and cost), remove. */
export function ItemLines({
  lines,
  setLines,
  products,
  costLabel = 'Unit cost',
  showCost = true,
  extraLabel,
  extraOptions,
  stockOf,
  readOnly,
}: {
  lines: ItemLine[];
  setLines?: (l: ItemLine[]) => void;
  products: any[];
  costLabel?: string;
  showCost?: boolean;
  extraLabel?: string;
  extraOptions?: string[];
  stockOf?: (productId: string) => number | undefined;
  readOnly?: boolean;
}) {
  const [pick, setPick] = useState('');
  const update = (key: string, patch: Partial<ItemLine>) => setLines?.(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
  return (
    <div className="space-y-3">
      {!readOnly && (
        <div className="flex gap-2">
          <ProductPicker
            products={products.filter((p) => p.status !== 'inactive')}
            value={pick}
            onChange={(p) => {
              if (lines.some((l) => l.product_id === p.id)) toast.error(`${p.name} is already on the list`);
              else setLines?.([...lines, { ...newLine(p), extra: extraOptions?.[0] }]);
              setPick('');
            }}
            placeholder="Add a product..."
          />
        </div>
      )}
      <div className="rounded-md border">
        <Table className="m-cards">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>Product</TableHead>
              {stockOf && <TableHead className="text-right">In stock</TableHead>}
              <TableHead className="w-28">Quantity</TableHead>
              {showCost && <TableHead className="w-32">{costLabel}</TableHead>}
              {extraLabel && <TableHead>{extraLabel}</TableHead>}
              {showCost && <TableHead className="text-right">Total</TableHead>}
              {!readOnly && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="h-16 text-center text-muted-foreground">
                  No products yet.
                </TableCell>
              </TableRow>
            )}
            {lines.map((l) => (
              <TableRow key={l.key}>
                <TableCell className="font-medium m-title">
                  {l.product_name}
                  {l.product_code && <span className="ml-2 text-xs text-muted-foreground">{l.product_code}</span>}
                </TableCell>
                {stockOf && (
                  <TableCell data-label="In stock" className="text-right">
                    {stockOf(l.product_id) ?? '—'}
                  </TableCell>
                )}
                <TableCell data-label="Quantity">
                  {readOnly ? (
                    l.quantity
                  ) : (
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => update(l.key, { quantity: Math.max(0, parseInt(e.target.value || '0', 10)) })}
                    />
                  )}
                </TableCell>
                {showCost && (
                  <TableCell data-label={costLabel}>
                    {readOnly ? (
                      `$${l.unit_cost.toFixed(2)}`
                    ) : (
                      <Input type="number" inputMode="decimal" step="0.01" min={0} value={l.unit_cost} onChange={(e) => update(l.key, { unit_cost: Number(e.target.value || 0) })} />
                    )}
                  </TableCell>
                )}
                {extraLabel && (
                  <TableCell data-label={extraLabel}>
                    {readOnly || !extraOptions ? (
                      l.extra || '—'
                    ) : (
                      <SimpleSelect value={l.extra ?? extraOptions[0]} onChange={(v) => update(l.key, { extra: v || extraOptions[0] })} options={extraOptions.map((o) => ({ value: o, label: o }))} />
                    )}
                  </TableCell>
                )}
                {showCost && (
                  <TableCell data-label="Total" className="text-right">
                    ${(l.quantity * l.unit_cost).toFixed(2)}
                  </TableCell>
                )}
                {!readOnly && (
                  <TableCell className="m-full">
                    <Button variant="ghost" size="icon" className="max-md:h-11 max-md:w-full" aria-label="Remove" onClick={() => setLines?.(lines.filter((x) => x.key !== l.key))}>
                      <Trash2 className="h-4 w-4 text-destructive" /> <span className="text-destructive md:hidden">Remove</span>
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {showCost && lines.length > 0 && (
        <div className="flex justify-end">
          <div className="bg-muted px-4 py-2 rounded-md">
            <span className="font-semibold">Total: </span>
            <span className="text-lg font-bold">${total.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Checks lines before saving; returns an error message or null. */
export function checkLines(lines: ItemLine[]) {
  if (lines.length === 0) return 'Add at least one product';
  const bad = lines.find((l) => !Number.isFinite(l.quantity) || l.quantity <= 0);
  if (bad) return `${bad.product_name}: the quantity must be at least 1`;
  return null;
}

/** Moves stock on the server in one go (all lines, or none if something fails). */
export async function moveStock(moves: { product_id: string; shop_id: string; change?: number; set_to?: number }[], type: string, ref: string) {
  if (moves.length === 0) return;
  const { error } = await supabase.rpc('move_stock', { p_moves: moves, p_type: type, p_ref: ref });
  if (error) throw new Error(`Stock was not changed: ${error.message}`);
}

/** Next number in a series such as PRN-001, from existing numbers. */
export function nextNumber(prefix: string, existing: (string | null | undefined)[], pad = 3) {
  const max = existing.reduce((m, v) => {
    const n = parseInt(String(v ?? '').replace(prefix + '-', ''), 10);
    return String(v ?? '').startsWith(prefix + '-') && !isNaN(n) ? Math.max(m, n) : m;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(pad, '0')}`;
}

/* ------------------------------------------------------------------ */
/* List-and-edit page                                                  */
/* ------------------------------------------------------------------ */

type Opt = { value: string; label: string };

export type Field = {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'textarea' | 'select' | 'switch' | 'date' | 'email' | 'tel';
  options?: Opt[];
  required?: boolean;
  placeholder?: string;
  full?: boolean;
  help?: ReactNode;
  step?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  maxLength?: number;
  show?: (form: any) => boolean;
};

export type CrudConfig = {
  title: string;
  description?: ReactNode;
  table: string;
  idKey?: string;
  select?: string;
  order?: { column: string; ascending?: boolean };
  columns: Column<any>[];
  fields: Field[];
  searchKeys?: string[];
  filters?: { key: string; label: string; options: Opt[]; match?: (row: any, value: string) => boolean }[];
  defaults?: Record<string, any>;
  /** Turns the form into the row to save; may throw an Error with a message for the user. */
  toRow?: (form: any, rows: any[], editing: any | null) => Record<string, any> | Promise<Record<string, any>>;
  afterSave?: (row: any, editing: any | null) => Promise<void> | void;
  canDelete?: boolean | ((row: any) => boolean);
  deleteWarning?: (row: any) => string;
  noun?: string;
  exportName?: string;
  /** Rows shown (e.g. only some roles); defaults to all. */
  where?: (row: any) => boolean;
  rowActions?: (row: any, reload: () => void) => ReactNode;
  headerExtra?: ReactNode;
  wide?: boolean;
  liveTables?: string[];
};

export function CrudPage(cfg: CrudConfig) {
  const idKey = cfg.idKey ?? 'id';
  const noun = cfg.noun ?? 'record';
  const list = useData(
    async () => {
      let q = supabase.from(cfg.table).select(cfg.select ?? '*');
      if (cfg.order) q = q.order(cfg.order.column, { ascending: cfg.order.ascending ?? true });
      const { data, error } = await q.limit(5000);
      if (error) throw error;
      return (data ?? []) as any[];
    },
    [cfg.table],
    cfg.liveTables ?? [cfg.table],
  );
  const [q, setQ] = useState('');
  const [filterVals, setFilterVals] = useState<Record<string, string>>({});
  const [form, setForm] = useState<any | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    let r = (list.data ?? []).filter((x) => !cfg.where || cfg.where(x));
    if (q && cfg.searchKeys) {
      const needle = q.toLowerCase();
      r = r.filter((x) => cfg.searchKeys!.some((k) => String(x[k] ?? '').toLowerCase().includes(needle)));
    }
    for (const f of cfg.filters ?? []) {
      const v = filterVals[f.key];
      if (v) r = r.filter((x) => (f.match ? f.match(x, v) : String(x[f.key] ?? '') === v));
    }
    return r;
  }, [list.data, q, filterVals, cfg]);
  const pager = usePager(rows);

  const open = (row: any | null) => {
    setEditing(row);
    const base: any = { ...(cfg.defaults ?? {}) };
    for (const f of cfg.fields) if (base[f.key] === undefined) base[f.key] = f.type === 'switch' ? false : '';
    setForm(row ? { ...base, ...row } : base);
  };

  const save = async () => {
    for (const f of cfg.fields) {
      if (f.required && (!f.show || f.show(form)) && String(form[f.key] ?? '').trim() === '') return toast.error(`${f.label} is required`);
    }
    setBusy(true);
    try {
      let row: Record<string, any>;
      if (cfg.toRow) row = await cfg.toRow(form, list.data ?? [], editing);
      else {
        row = {};
        for (const f of cfg.fields) {
          const v = form[f.key];
          row[f.key] = f.type === 'number' ? (v === '' || v == null ? null : Number(v)) : f.type === 'switch' ? !!v : v === '' ? null : v;
        }
      }
      if (editing) {
        const { error } = await supabase.from(cfg.table).update(row).eq(idKey, editing[idKey]);
        if (error) throw error;
      } else {
        const { error } = await supabase.from(cfg.table).insert(row);
        if (error) throw error;
      }
      await cfg.afterSave?.(row, editing);
      toast.success(editing ? `${cap(noun)} updated` : `${cap(noun)} added`);
      setForm(null);
      list.reload();
    } catch (e: any) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: any) => {
    if (!confirm(cfg.deleteWarning?.(row) ?? `Delete this ${noun}? This cannot be undone.`)) return;
    const { error } = await supabase.from(cfg.table).delete().eq(idKey, row[idKey]);
    if (error) return toast.error(friendly(error));
    toast.success(`${cap(noun)} deleted`);
    list.reload();
  };

  const canDelete = (r: any) => (typeof cfg.canDelete === 'function' ? cfg.canDelete(r) : cfg.canDelete !== false);

  const columns: Column<any>[] = [
    ...cfg.columns,
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (r) => (
        <div className="flex items-center justify-end gap-1 max-md:gap-2 max-md:border-t max-md:pt-2">
          {cfg.rowActions?.(r, list.reload)}
          <Button variant="ghost" size="icon" className="h-8 w-8 max-md:h-11 max-md:flex-1" aria-label="Edit" onClick={() => open(r)}>
            <SquarePen className="h-4 w-4" /> <span className="md:hidden">Edit</span>
          </Button>
          {canDelete(r) && (
            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive max-md:h-11 max-md:flex-1" aria-label="Delete" onClick={() => remove(r)}>
              <Trash2 className="h-4 w-4" /> <span className="md:hidden">Delete</span>
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={cfg.title}
        description={cfg.description}
        actions={
          <>
            <Button onClick={() => open(null)}>
              <Plus className="h-4 w-4" /> Add {noun}
            </Button>
            <ExportButton
              onClick={() =>
                downloadCsv(
                  `${cfg.exportName ?? cfg.table}.csv`,
                  rows.map((r) => Object.fromEntries(cfg.fields.map((f) => [f.label, r[f.key]]))),
                )
              }
            />
          </>
        }
      />
      {cfg.headerExtra}
      <ErrorNote error={list.error} />
      {(cfg.searchKeys || cfg.filters) && (
        <FilterBar>
          {cfg.searchKeys && <SearchInput className="w-64 max-md:w-full max-md:col-span-2" value={q} onChange={setQ} placeholder="Search..." />}
          {cfg.filters?.map((f) => (
            <FilterSelect key={f.key} label={f.label} value={filterVals[f.key] ?? ''} onChange={(v) => setFilterVals({ ...filterVals, [f.key]: v })} options={f.options} />
          ))}
        </FilterBar>
      )}
      <DataTable loading={list.loading} rows={pager.pageRows} rowKey={(r) => String(r[idKey])} columns={columns} empty={`No ${noun}s yet.`} />
      {!list.loading && rows.length > 0 && <Pager {...pager} />}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className={cfg.wide ? 'max-w-2xl' : undefined} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${noun}` : `Add ${noun}`}</DialogTitle>
            <DialogDescription>Fields marked * are required.</DialogDescription>
          </DialogHeader>
          {form && <FormFields fields={cfg.fields} form={form} setForm={setForm} />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function FormFields({ fields, form, setForm }: { fields: Field[]; form: any; setForm: (f: any) => void }) {
  const set = (k: string, v: any) => setForm({ ...form, [k]: v });
  return (
    <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
      {fields
        .filter((f) => !f.show || f.show(form))
        .map((f) => (
          <div key={f.key} className={cn('space-y-2', (f.full || f.type === 'textarea') && 'col-span-2 max-md:col-span-1')}>
            {f.type === 'switch' ? (
              <div className="flex items-center gap-3 pt-2">
                <Switch checked={!!form[f.key]} onCheckedChange={(v) => set(f.key, v)} />
                <Label>{f.label}</Label>
              </div>
            ) : (
              <>
                <Label>
                  {f.label}
                  {f.required && ' *'}
                </Label>
                {f.type === 'textarea' ? (
                  <Textarea value={form[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} rows={3} />
                ) : f.type === 'select' ? (
                  <SimpleSelect value={String(form[f.key] ?? '')} onChange={(v) => set(f.key, v)} options={f.options ?? []} placeholder={f.placeholder ?? 'Select...'} />
                ) : (
                  <Input
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'text'}
                    inputMode={f.inputMode ?? (f.type === 'number' ? 'decimal' : undefined)}
                    step={f.step}
                    maxLength={f.maxLength}
                    value={form[f.key] ?? ''}
                    placeholder={f.placeholder}
                    onChange={(e) => set(f.key, e.target.value)}
                  />
                )}
              </>
            )}
            {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
          </div>
        ))}
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Database errors in words a shop owner understands. */
export function friendly(e: any) {
  const m = String(e?.message ?? e ?? 'Something went wrong');
  if (/duplicate key|unique/i.test(m)) return 'That already exists: use a different value.';
  if (/foreign key|violates.*constraint.*references|still referenced/i.test(m)) return 'This is still used elsewhere, so it cannot be removed.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No connection to the server. Check the internet and try again.';
  return m;
}

/* ------------------------------------------------------------------ */
/* Server-side paging for big tables                                   */
/* ------------------------------------------------------------------ */

/** Loads one page at a time with a total count; `build` gets (from, to) and must add filters. */
export function useServerPage<T = any>(build: (from: number, to: number) => any, deps: any[], liveTables: string[] = [], perPageInit = 20) {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(perPageInit);
  const [rows, setRows] = useState<T[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => setPage(1), deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let stale = false;
    if (tick === 0) setLoading(true);
    const from = (page - 1) * perPage;
    Promise.resolve(build(from, from + perPage - 1))
      .then(({ data, error, count }: any) => {
        if (stale) return;
        if (error) throw error;
        setRows(data ?? []);
        setCount(count ?? 0);
        setError(null);
      })
      .catch((e: any) => !stale && setError(e?.message ?? String(e)))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [page, perPage, tick, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveRefresh(liveTables, () => setTick((t) => t + 1));
  const pages = Math.max(1, Math.ceil(count / perPage));
  return {
    rows,
    count,
    loading,
    error,
    pager: { page, pages, perPage, setPage, setPerPage: (n: number) => (setPerPage(n), setPage(1)) },
    reload: () => setTick((t) => t + 1),
  };
}

/** Small "label: value" block for detail dialogs. */
export function Detail({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="font-medium break-words">{children}</div>
    </div>
  );
}

/** Centered empty-state message inside a card. */
export function Note({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">{children}</div>;
}
