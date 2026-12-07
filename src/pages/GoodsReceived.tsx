import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, isValid, parse } from 'date-fns';
import { Upload, Download, Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronsUpDown, Check, Plus, Trash2, Loader2, SquarePen } from 'lucide-react';
import { supabase, fetchAll } from '@/lib/supabase';
import { useLiveRefresh } from '@/lib/live';
import { moveShopStock } from '@/lib/stock';
import { downloadCsv } from '@/lib/format';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/lib/useIsMobile';
import { PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Popover, PopoverContent, PopoverTrigger, Skeleton } from '@/components/ui/misc';
import { Calendar } from '@/components/ui/calendar';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

type Line = {
  id: string;
  productId: string;
  productName: string;
  measurement?: string;
  expiryDate?: Date;
  grnQuantity: number;
  unitCost: number;
  unitPrice?: number;
  totalCost: number;
  totalPrice?: number;
};

type Grn = {
  id: string;
  grnNo: string;
  grnNumber: string;
  grnDate: Date;
  grnType: string;
  createdDate: Date;
  supplierName: string;
  supplierId: string;
  shop: string;
  totalCost: number;
  totalAmount: number;
  status: string;
  paymentMethod: string;
  supplierInvoiceNo?: string;
  additionalInfo?: string;
  products: Line[] | null; // null until the GRN is opened (the list does not load product lines)
};

type Form = {
  supplierId: string;
  shop: string;
  grnDate: Date;
  paymentMethod: string;
  supplierInvoiceNo: string;
  additionalInfo: string;
  products: Line[];
};

const emptyForm = (): Form => ({
  supplierId: '',
  shop: '',
  grnDate: new Date(),
  paymentMethod: '',
  supplierInvoiceNo: '',
  additionalInfo: '',
  products: [],
});

const SELECT_GRN =
  'id, grn_no, grn_number, grn_date, grn_type, created_at, supplier_name, supplier_id, shop_name, total_cost, total_amount, status, payment_method, supplier_invoice_no, additional_info';
const SELECT_ITEMS = 'id, product_id, product_name, measurement, expiry_date, quantity, unit_cost, total_cost, product:products(price)';

function toGrn(r: any): Grn {
  return {
    id: r.id,
    grnNo: r.grn_no,
    grnNumber: r.grn_number,
    grnDate: new Date(r.grn_date),
    grnType: r.grn_type,
    createdDate: new Date(r.created_at),
    supplierName: r.supplier_name,
    supplierId: r.supplier_id,
    shop: r.shop_name,
    totalCost: Number(r.total_cost),
    totalAmount: Number(r.total_amount),
    status: r.status,
    paymentMethod: r.payment_method,
    supplierInvoiceNo: r.supplier_invoice_no,
    additionalInfo: r.additional_info,
    products: null,
  };
}

async function loadLines(grnId: string): Promise<Line[]> {
  const items = await fetchAll((a, b) => supabase.from('grn_items').select(SELECT_ITEMS).eq('grn_id', grnId).order('id').range(a, b));
  return items.map((it: any) => {
      const qty = Number(it.quantity);
      const price = it.product?.price != null ? Number(it.product.price) : undefined;
      return {
        id: it.id,
        productId: it.product_id,
        productName: it.product_name,
        measurement: it.measurement ?? '',
        expiryDate: it.expiry_date ? new Date(it.expiry_date) : undefined,
        grnQuantity: qty,
        unitCost: Number(it.unit_cost),
        unitPrice: price,
        totalCost: Number(it.total_cost),
        totalPrice: price != null ? price * qty : undefined,
      };
  });
}

async function loadGrns(): Promise<Grn[]> {
  const rows = await fetchAll((a, b) =>
    supabase.from('goods_received_notes').select(SELECT_GRN).order('created_at', { ascending: false }).order('id').range(a, b),
    50000,
    2,
  );
  return rows.map(toGrn);
}

const total = (lines: Line[]) => lines.reduce((s, l) => s + l.totalCost, 0);
const dayStr = (d: Date) => format(d, 'yyyy-MM-dd');

/** Next number after the highest existing GRN-n. */
function nextGrnNo(records: Grn[]) {
  const max = records.reduce((m, r) => {
    const n = parseInt(String(r.grnNo ?? '').replace('GRN-', ''));
    return isNaN(n) ? m : Math.max(m, n);
  }, 0);
  return `GRN-${String(max + 1).padStart(3, '0')}`;
}

function headerRow(form: Form, supplierName: string, grnNo: string, status: string, extra: Record<string, any> = {}) {
  const t = Number(total(form.products).toFixed(2));
  return {
    grn_no: grnNo,
    grn_number: grnNo,
    grn_date: dayStr(form.grnDate),
    grn_type: 'Purchase',
    supplier_name: supplierName,
    supplier_id: form.supplierId || null,
    shop_name: form.shop,
    total_cost: t,
    total_amount: t,
    status,
    payment_method: form.paymentMethod,
    supplier_invoice_no: form.supplierInvoiceNo,
    additional_info: form.additionalInfo,
    ...extra,
  };
}

const itemRows = (grnId: string, lines: Line[]) =>
  lines.map((l) => ({
    grn_id: grnId,
    product_id: l.productId,
    product_name: l.productName,
    measurement: l.measurement || null,
    expiry_date: l.expiryDate ? dayStr(l.expiryDate) : null,
    quantity: l.grnQuantity,
    unit_cost: l.unitCost,
    total_cost: l.totalCost,
  }));

async function replaceItems(grnId: string, lines: Line[]) {
  const { error: delErr } = await supabase.from('grn_items').delete().eq('grn_id', grnId);
  if (delErr) throw delErr;
  if (lines.length) {
    const { error } = await supabase.from('grn_items').insert(itemRows(grnId, lines));
    if (error) throw error;
  }
}

async function shopIdByName(name: string) {
  const { data, error } = await supabase.from('shops').select('id').eq('name', name).maybeSingle();
  if (error || !data) throw new Error(`Shop "${name}" not found`);
  return data.id as string;
}

function validateLines(lines: Line[]) {
  const noProduct = lines.filter((l) => !l.productId);
  if (noProduct.length)
    throw new Error(`Stock was not updated: ${noProduct.length} line(s) have no product selected. No changes were saved.`);
  const badQty = lines.filter((l) => !Number.isFinite(l.grnQuantity) || l.grnQuantity <= 0);
  if (badQty.length)
    throw new Error(
      `Stock was not updated: ${badQty.length} line(s) have a quantity of zero or less (${badQty
        .map((l) => l.productName || 'unnamed')
        .join(', ')}). Enter a quantity of at least 1. No changes were saved.`,
    );
}

type Failure = { productName: string; quantity: number; reason: string };

async function postStock(lines: Line[], shopId: string, grnNo: string): Promise<Failure[]> {
  const failures: Failure[] = [];
  for (const l of lines) {
    try {
      await moveShopStock(l.productId, shopId, l.grnQuantity, 'GRN', grnNo);
    } catch (e: any) {
      failures.push({ productName: l.productName, quantity: l.grnQuantity, reason: e?.message || 'Unknown error' });
    }
  }
  return failures;
}

async function bumpSupplier(supplierId: string, value: number) {
  const { error } = await supabase.rpc('increment_supplier_stats', { s_id: supplierId, order_val: value });
  if (error) console.error('increment_supplier_stats failed', error);
}

/* ------------------------------------------------------------------ */
/* CSV import (same columns and checks as the live site)               */
/* ------------------------------------------------------------------ */

function parseCsv(text: string): Record<string, string>[] {
  const lines: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (ch === '\n' && !quoted) {
      lines.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur) lines.push(cur.trim());
  if (lines.length < 2) return [];
  const head = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cells: string[] = [];
    let c = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) {
        cells.push(c.trim().replace(/^"|"$/g, ''));
        c = '';
        continue;
      }
      c += ch;
    }
    cells.push(c.trim().replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    head.forEach((h, i) => (row[h] = cells[i] || ''));
    return row;
  });
}

const DATE_FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy'];
const parseDate = (s: string) => {
  for (const f of DATE_FORMATS) {
    const d = parse(s, f, new Date());
    if (isValid(d)) return d;
  }
  return null;
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function GoodsReceived() {
  const [records, setRecords] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [payments, setPayments] = useState<string[]>([]);

  const [filters, setFilters] = useState<{ status: string; shop: string; supplier: string; dateRange: { from?: Date; to?: Date } }>({
    status: 'All',
    shop: 'All',
    supplier: 'All',
    dateRange: {},
  });
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const [form, setForm] = useState<Form>(emptyForm());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Grn | null>(null);
  const [viewing, setViewing] = useState<Grn | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetchRecords = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      setRecords(await loadGrns());
    } catch (e: any) {
      if (!quiet) toast.error(e?.message || 'Failed to load GRNs');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  const fetchRefs = useCallback(async () => {
    const [p, s, sh, pm] = await Promise.all([
      fetchAll((a, b) => supabase.from('products').select('id, name, cost, price, status').order('name').range(a, b)),
      supabase.from('suppliers').select('*').order('supplier_name'),
      supabase.from('shops').select('id, name').order('name'),
      supabase.from('payment_methods').select('payment_type_name, status'),
    ]);
    setProducts(p);
    setSuppliers(s.data ?? []);
    setShops(sh.data ?? []);
    setPayments((pm.data ?? []).filter((x: any) => String(x.status).toLowerCase() === 'active').map((x: any) => x.payment_type_name));
  }, []);

  useEffect(() => {
    fetchRecords();
    fetchRefs().catch(console.error);
  }, [fetchRecords, fetchRefs]);

  // Live: GRNs saved from another computer appear without reloading the page.
  useLiveRefresh(['goods_received_notes', 'grn_items'], () => fetchRecords(true));
  useLiveRefresh(['products', 'suppliers', 'shops', 'payment_methods'], () => fetchRefs().catch(console.error));

  const filtered = useMemo(
    () =>
      records.filter(
        (r) =>
          !(
            (filters.status !== 'All' && r.status !== filters.status) ||
            (filters.shop !== 'All' && r.shop !== filters.shop) ||
            (filters.supplier !== 'All' && r.supplierId !== filters.supplier) ||
            (filters.dateRange.from && r.grnDate < filters.dateRange.from) ||
            (filters.dateRange.to && r.grnDate > filters.dateRange.to)
          ),
      ),
    [records, filters],
  );
  const pages = Math.ceil(filtered.length / perPage);
  const pageRows = filtered.slice((page - 1) * perPage, page * perPage);
  useEffect(() => setPage(1), [filters]);

  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.supplier_name || '';

  const openCreate = () => {
    setForm(emptyForm());
    setEditing(null);
    setFormOpen(true);
  };

  const openView = async (g: Grn) => {
    setViewing(g);
    try {
      const lines = await loadLines(g.id);
      setViewing((v) => (v?.id === g.id ? { ...v, products: lines } : v));
    } catch (e: any) {
      toast.error(e?.message || 'Failed to load the products of this GRN');
      setViewing((v) => (v?.id === g.id ? null : v));
    }
  };

  const openEdit = () => {
    // Never edit before the product lines have arrived: saving would delete them.
    if (!viewing?.products || viewing.status !== 'Temporary Saved') return;
    setForm({
      supplierId: viewing.supplierId || '',
      shop: viewing.shop,
      grnDate: viewing.grnDate,
      paymentMethod: viewing.paymentMethod,
      supplierInvoiceNo: viewing.supplierInvoiceNo || '',
      additionalInfo: viewing.additionalInfo || '',
      products: [...viewing.products],
    });
    setEditing(viewing);
    setViewing(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setForm(emptyForm());
    setEditing(null);
  };

  const afterSave = () => {
    closeForm();
    fetchRecords();
    fetchRefs().catch(console.error);
  };

  const guard = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const temporarySave = () =>
    guard(async () => {
      if (!form.shop) {
        toast.error('Please select a shop');
        return;
      }
      try {
        const name = supplierName(form.supplierId);
        if (editing) {
          const { error } = await supabase
            .from('goods_received_notes')
            .update(headerRow(form, name, editing.grnNo, 'Temporary Saved'))
            .eq('id', editing.id);
          if (error) throw error;
          await replaceItems(editing.id, form.products);
        } else {
          const id = crypto.randomUUID();
          const { error } = await supabase.from('goods_received_notes').insert({ id, ...headerRow(form, name, nextGrnNo(records), 'Temporary Saved') });
          if (error) throw error;
          if (form.products.length) {
            const { error: e2 } = await supabase.from('grn_items').insert(itemRows(id, form.products));
            if (e2) throw e2;
          }
        }
        toast.success('GRN saved temporarily');
        afterSave();
      } catch (e: any) {
        toast.error(e?.message || 'Failed to save GRN');
      }
    });

  const create = () =>
    guard(async () => {
      if (!form.shop) {
        toast.error('Please select a shop');
        return;
      }
      if (form.products.length === 0) {
        toast.error('Please add at least one product');
        return;
      }
      try {
        let shopId: string;
        try {
          shopId = await shopIdByName(form.shop);
        } catch (e: any) {
          throw new Error(`Stock was not updated: ${e.message}. No changes were saved.`);
        }
        validateLines(form.products);
        const t = total(form.products);
        const name = supplierName(form.supplierId);
        let grnNo: string;
        let failures: Failure[];

        if (editing) {
          grnNo = editing.grnNo;
          failures = editing.status !== 'Completed' ? await postStock(form.products, shopId, grnNo) : [];
          if (form.supplierId && failures.length === 0 && editing.status !== 'Completed') await bumpSupplier(form.supplierId, t);
          const { error } = await supabase.from('goods_received_notes').update(headerRow(form, name, grnNo, 'Completed')).eq('id', editing.id);
          if (error) throw error;
          await replaceItems(editing.id, form.products);
        } else {
          grnNo = nextGrnNo(records);
          failures = await postStock(form.products, shopId, grnNo);
          if (form.supplierId && failures.length === 0) await bumpSupplier(form.supplierId, t);
          const id = crypto.randomUUID();
          const { error } = await supabase.from('goods_received_notes').insert({ id, ...headerRow(form, name, grnNo, 'Completed') });
          if (error) throw error;
          const { error: e2 } = await supabase.from('grn_items').insert(itemRows(id, form.products));
          if (e2) throw e2;
        }

        if (failures.length > 0) {
          toast.error('GRN saved with stock problems', {
            description: (
              <div className="max-h-[220px] overflow-y-auto">
                <p className="mb-2">
                  {grnNo} was saved, but stock was NOT updated for {failures.length} product(s). Re-apply these manually:
                </p>
                <ul className="list-disc pl-4 space-y-1">
                  {failures.map((f, i) => (
                    <li key={i}>
                      {f.productName} (qty {f.quantity}) – {f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ),
            duration: 15000,
          });
        } else toast.success(editing ? 'GRN updated successfully' : 'GRN created successfully');
        afterSave();
      } catch (e: any) {
        toast.error(e?.message || 'Failed to create GRN');
      }
    });

  const exportCsv = () => {
    downloadCsv(
      'goods_received_notes.csv',
      filtered.map((r) => ({
        'GRN #': r.grnNumber,
        Date: format(r.grnDate, 'dd MMM yyyy'),
        Supplier: r.supplierName,
        Shop: r.shop,
        Status: r.status,
        'Total Amount': r.totalAmount.toFixed(2),
      })),
    );
    toast.success('GRN records exported as CSV successfully');
  };

  const importCsv = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const text = String(ev.target?.result || '');
      setBusy(true);
      try {
        const rows = parseCsv(text);
        const required = ['Date', 'Supplier', 'Shop', 'Product Name', 'Quantity', 'Unit Cost'];
        const errors: string[] = [];
        if (rows.length === 0) errors.push('CSV file is empty or invalid format');
        else {
          const missing = required.filter((h) => !(h in rows[0]));
          if (missing.length) errors.push(`Missing required headers: ${missing.join(', ')}`);
        }
        const valid: any[] = [];
        if (!errors.length) {
          rows.forEach((r, i) => {
            const n = i + 2;
            const rowErrors: string[] = [];
            if (r.Status && r.Status !== 'Completed' && r.Status !== 'Temporary Saved')
              rowErrors.push(`Row ${n}: Invalid status "${r.Status}". Must be "Completed" or "Temporary Saved".`);
            const qty = parseFloat(r.Quantity);
            if (isNaN(qty) || qty <= 0) rowErrors.push(`Row ${n}: Invalid quantity "${r.Quantity}".`);
            const cost = parseFloat(r['Unit Cost']);
            if (isNaN(cost) || cost < 0) rowErrors.push(`Row ${n}: Invalid unit cost "${r['Unit Cost']}".`);
            if (!products.find((p) => p.name === r['Product Name'])) rowErrors.push(`Row ${n}: Product "${r['Product Name']}" not found in inventory.`);
            if (!suppliers.find((s) => s.supplier_name === r.Supplier) && !['N/A', 'None', ''].includes(r.Supplier))
              rowErrors.push(`Row ${n}: Supplier "${r.Supplier}" not found.`);
            if (!shops.find((s) => s.name === r.Shop)) rowErrors.push(`Row ${n}: Shop "${r.Shop}" not found.`);
            const d = parseDate(r.Date);
            if (!d) rowErrors.push(`Row ${n}: Invalid date format "${r.Date}". Use YYYY-MM-DD or DD/MM/YYYY.`);
            errors.push(...rowErrors);
            if (!rowErrors.length) valid.push({ ...r, qty, cost, date: d });
          });
        }
        if (errors.length) {
          toast.error('Validation Error', {
            description: (
              <ul className="list-disc pl-4 max-h-[200px] overflow-y-auto">
                {errors.slice(0, 5).map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
                {errors.length > 5 && <li>...and {errors.length - 5} more</li>}
              </ul>
            ),
          });
          return;
        }
        // One GRN per date + supplier + shop, saved as "Temporary Saved".
        const groups: Record<string, Form> = {};
        for (const r of valid) {
          const key = `${r.Date}|${r.Supplier}|${r.Shop}`;
          const p = products.find((x) => x.name === r['Product Name']);
          groups[key] ||= {
            ...emptyForm(),
            supplierId: suppliers.find((s) => s.supplier_name === r.Supplier)?.id || '',
            shop: r.Shop,
            grnDate: r.date,
            paymentMethod: 'Cash',
            additionalInfo: 'Imported from CSV',
          };
          groups[key].products.push({
            id: crypto.randomUUID(),
            productId: p.id,
            productName: p.name,
            grnQuantity: r.qty,
            unitCost: r.cost,
            unitPrice: Number(p.price),
            totalCost: r.qty * r.cost,
            totalPrice: r.qty * Number(p.price),
          });
        }
        let made = 0;
        const known = [...records];
        for (const g of Object.values(groups)) {
          const grnNo = nextGrnNo(known);
          const id = crypto.randomUUID();
          const { error } = await supabase.from('goods_received_notes').insert({ id, ...headerRow(g, supplierName(g.supplierId), grnNo, 'Temporary Saved') });
          if (error) throw error;
          const { error: e2 } = await supabase.from('grn_items').insert(itemRows(id, g.products));
          if (e2) throw e2;
          known.push({ grnNo } as Grn);
          made++;
        }
        toast.success('Import Complete', { description: `Successfully imported ${made} GRN records.` });
        fetchRecords();
      } catch (e: any) {
        toast.error('Import Failed', { description: e?.message || 'An error occurred during import.' });
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <>
      <PageHeader title="Goods Received Note" />
      <input type="file" ref={fileRef} accept=".csv" className="hidden" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
      <Card className="p-6 max-md:p-3">
        <div className="space-y-6">
          <GrnFilters
            filters={filters}
            setFilters={setFilters}
            shops={shops}
            suppliers={suppliers}
            onCreate={openCreate}
            onImport={() => fileRef.current?.click()}
            onExport={exportCsv}
          />

          {loading ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <TableHead key={i}>
                        <Skeleton className="h-3.5 w-16" />
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Array.from({ length: 6 }).map((_, r) => (
                    <TableRow key={r}>
                      {Array.from({ length: 8 }).map((_, c) => (
                        <TableCell key={c}>
                          <Skeleton className={cn('h-4', ['w-full', 'w-3/4', 'w-1/2', 'w-2/3', 'w-1/3', 'w-5/6', 'w-2/5'][(r + c) % 7])} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <GrnTable records={pageRows} onRowClick={openView} />
          )}

          {!loading && filtered.length > 0 && (
            <div className="flex items-center justify-between mt-4 pt-4 border-t">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="icon" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <div className="text-sm text-muted-foreground font-medium whitespace-nowrap">
                Page {page} of {pages || 1}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground font-medium max-md:hidden">Per Page</span>
                <Select
                  value={String(perPage)}
                  onValueChange={(v) => {
                    setPerPage(parseInt(v));
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[75px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['5', '10', '20', '50'].map((n) => (
                      <SelectItem key={n} value={n}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </div>
      </Card>

      <GrnFormDialog
        open={formOpen}
        onClose={closeForm}
        form={form}
        setForm={setForm}
        editing={editing}
        products={products}
        suppliers={suppliers.filter((s) => s.status === 'Active')}
        shops={shops.map((s) => s.name)}
        payments={payments}
        busy={busy}
        onTemporarySave={temporarySave}
        onCreate={create}
      />
      <GrnViewDialog grn={viewing} onClose={() => setViewing(null)} onEdit={openEdit} onExport={exportCsv} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

function GrnFilters({
  filters,
  setFilters,
  shops,
  suppliers,
  onCreate,
  onImport,
  onExport,
}: {
  filters: { status: string; shop: string; supplier: string; dateRange: { from?: Date; to?: Date } };
  setFilters: (f: any) => void;
  shops: any[];
  suppliers: any[];
  onCreate: () => void;
  onImport: () => void;
  onExport: () => void;
}) {
  const sel = (label: string, key: 'status' | 'shop' | 'supplier', placeholder: string, options: { value: string; label: string }[]) => (
    <div className="flex flex-col gap-1 min-w-0">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      <Select value={filters[key]} onValueChange={(v) => setFilters({ ...filters, [key]: v })}>
        <SelectTrigger className="w-[160px] max-md:w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="All">All</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
  const dr = filters.dateRange;
  const mobile = useIsMobile();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4 max-md:grid max-md:grid-cols-2 max-md:gap-3">
        <div className="flex flex-col gap-2 max-md:contents">
          <Button onClick={onCreate} className="w-full max-md:col-span-2 max-md:h-12">
            CREATE GRN
          </Button>
          <Button variant="outline" onClick={onImport} className="w-full">
            <Upload className="mr-2 h-4 w-4" />
            IMPORT
          </Button>
        </div>
        <Button variant="outline" onClick={onExport}>
          <Download className="mr-2 h-4 w-4" />
          EXPORT CSV
        </Button>
        {sel('Status:', 'status', 'Select status', [
          { value: 'Completed', label: 'Completed' },
          { value: 'Temporary Saved', label: 'Temporary Saved' },
        ])}
        {sel('Shop:', 'shop', 'Select shop', shops.map((s) => ({ value: s.name, label: s.name })))}
        {sel('Supplier:', 'supplier', 'Select supplier', suppliers.map((s) => ({ value: s.id, label: s.supplier_name })))}
      </div>
      <div className="flex items-end gap-4">
        <div className="flex flex-col gap-1 max-md:w-full">
          <Label className="text-sm text-muted-foreground">Date range:</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className={cn('w-[280px] max-md:w-full justify-start text-left font-normal', !dr.from && 'text-muted-foreground')}>
                <CalendarIcon className="mr-2 h-4 w-4" />
                {dr.from ? (
                  dr.to ? (
                    <>
                      {format(dr.from, 'LLL dd, y')} - {format(dr.to, 'LLL dd, y')}
                    </>
                  ) : (
                    format(dr.from, 'LLL dd, y')
                  )
                ) : (
                  <span>Pick a date range</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                initialFocus
                mode="range"
                defaultMonth={dr.from}
                selected={{ from: dr.from, to: dr.to }}
                onSelect={(r) => setFilters({ ...filters, dateRange: { from: r?.from, to: r?.to } })}
                numberOfMonths={mobile ? 1 : 2}
                className="pointer-events-auto"
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}

function GrnTable({ records, onRowClick }: { records: Grn[]; onRowClick: (r: Grn) => void }) {
  return (
    <div className="rounded-md border">
      <Table className="m-cards">
        <TableHeader>
          <TableRow className="bg-muted/50">
            <TableHead>GRN No.(#)</TableHead>
            <TableHead>GRN Date</TableHead>
            <TableHead>GRN Type</TableHead>
            <TableHead>Created Date</TableHead>
            <TableHead>Supplier Name</TableHead>
            <TableHead>Shop</TableHead>
            <TableHead className="text-right">Total Cost</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {records.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                No GRN records found
              </TableCell>
            </TableRow>
          ) : (
            records.map((r) => (
              <TableRow key={r.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onRowClick(r)}>
                <TableCell className="font-medium m-title">{r.grnNo}</TableCell>
                <TableCell data-label="GRN Date">{format(r.grnDate, 'dd/MM/yyyy')}</TableCell>
                <TableCell className="max-md:!hidden">{r.grnType}</TableCell>
                <TableCell className="max-md:!hidden">{format(r.createdDate, 'dd/MM/yyyy')}</TableCell>
                <TableCell data-label="Supplier">{r.supplierName || '-'}</TableCell>
                <TableCell data-label="Shop">{r.shop}</TableCell>
                <TableCell data-label="Total Cost" className="text-right">${r.totalCost.toFixed(2)}</TableCell>
                <TableCell className="m-full">
                  <Badge variant={r.status === 'Completed' ? 'default' : 'secondary'}>{r.status}</Badge>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Products table (used in the form and, read-only, in the view)       */
/* ------------------------------------------------------------------ */

function LineRow({ line, onUpdate, onRemove, readOnly }: { line: Line; onUpdate: (u: Partial<Line>) => void; onRemove: () => void; readOnly?: boolean }) {
  const [qty, setQty] = useState(String(line.grnQuantity));
  const [measure, setMeasure] = useState(line.measurement || '');
  useEffect(() => {
    setQty(String(line.grnQuantity));
    setMeasure(line.measurement || '');
  }, [line.grnQuantity, line.measurement]);

  const commitQty = () => {
    const n = parseInt(qty, 10);
    if (!Number.isFinite(n) || n <= 0) {
      setQty(String(line.grnQuantity));
      return;
    }
    const price = line.unitPrice ?? 0;
    onUpdate({ grnQuantity: n, totalCost: n * (line.unitCost || 0), totalPrice: price > 0 ? n * price : undefined });
  };

  return (
    <TableRow>
      <TableCell className="font-medium m-title">{line.productName}</TableCell>
      <TableCell data-label="Measurement">
        <Input value={measure} onChange={(e) => setMeasure(e.target.value)} onBlur={() => onUpdate({ measurement: measure })} placeholder="Optional" className="w-24 max-md:w-full" disabled={readOnly} />
      </TableCell>
      <TableCell data-label="Expiry Date">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className={cn('w-[130px] max-md:w-full max-md:px-3 justify-start text-left font-normal', !line.expiryDate && 'text-muted-foreground')} disabled={readOnly}>
              <CalendarIcon className="mr-2 h-4 w-4" />
              {line.expiryDate ? format(new Date(line.expiryDate), 'dd/MM/yy') : 'Optional'}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={line.expiryDate} onSelect={(d) => onUpdate({ expiryDate: d })} initialFocus className="pointer-events-auto" />
          </PopoverContent>
        </Popover>
      </TableCell>
      <TableCell data-label="GRN Quantity" className="m-full">
        <Input
          type="number"
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onBlur={commitQty}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="w-20 max-md:w-full"
          min={1}
          disabled={readOnly}
        />
      </TableCell>
      <TableCell data-label="Unit Cost" className="text-right">${line.unitCost.toFixed(2)}</TableCell>
      <TableCell data-label="Total Cost" className="text-right">${line.totalCost.toFixed(2)}</TableCell>
      <TableCell data-label="Unit Price" className="text-right">${(line.unitPrice ?? 0).toFixed(2)}</TableCell>
      <TableCell data-label="Total Price" className="text-right">${(line.totalPrice ?? line.grnQuantity * (line.unitPrice ?? 0)).toFixed(2)}</TableCell>
      {!readOnly && (
        <TableCell className="m-full">
          <Button variant="ghost" size="icon" className="max-md:h-11 max-md:w-full" aria-label="Remove" onClick={onRemove}>
            <Trash2 className="h-4 w-4 text-destructive" /> <span className="text-destructive md:hidden">Remove</span>
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}

function LinesTable({
  lines,
  products = [],
  onAdd,
  onUpdate,
  onRemove,
  totalAmount,
  readOnly,
}: {
  lines: Line[];
  products?: any[];
  onAdd?: (l: Line) => void;
  onUpdate?: (id: string, u: Partial<Line>) => void;
  onRemove?: (id: string) => void;
  totalAmount: number;
  readOnly?: boolean;
}) {
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const options = useMemo(
    () => products.filter((p) => p.status !== 'inactive').map((p) => ({ id: p.id, name: p.name, unitCost: Number(p.cost || 0), unitPrice: Number(p.price || 0) })),
    [products],
  );
  const pickedProduct = options.find((p) => p.id === picked);
  const add = () => {
    if (!pickedProduct) return;
    onAdd?.({
      id: crypto.randomUUID(),
      productId: pickedProduct.id,
      productName: pickedProduct.name,
      grnQuantity: 1,
      unitCost: pickedProduct.unitCost,
      unitPrice: pickedProduct.unitPrice,
      totalCost: pickedProduct.unitCost,
      totalPrice: pickedProduct.unitPrice,
    });
    setPicked('');
  };
  const totalPrice = lines.reduce((s, l) => s + (l.totalPrice ?? l.grnQuantity * (l.unitPrice ?? 0)), 0);

  return (
    <div className="space-y-4">
      <div className="rounded-md border">
        <Table className="m-cards">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>Product</TableHead>
              <TableHead>Measurement</TableHead>
              <TableHead>Expiry Date</TableHead>
              <TableHead>GRN Quantity</TableHead>
              <TableHead className="text-right">Unit Cost</TableHead>
              <TableHead className="text-right">Total Cost</TableHead>
              <TableHead className="text-right">Unit Price</TableHead>
              <TableHead className="text-right">Total Price</TableHead>
              {!readOnly && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!readOnly && (
              <TableRow className="m-add">
                <TableCell colSpan={8}>
                  <div className="flex items-center gap-2 max-md:flex-col max-md:items-stretch">
                    <Popover open={open} onOpenChange={setOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" role="combobox" aria-expanded={open} className="w-[250px] max-md:w-full justify-between font-normal">
                          <span className="truncate">{pickedProduct ? pickedProduct.name : 'Select a product...'}</span>
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[250px] max-md:w-[calc(100vw-4rem)] p-0" align="start">
                        <Command>
                          <CommandInput placeholder="Search products..." />
                          <CommandList>
                            <CommandEmpty>No product found.</CommandEmpty>
                            <CommandGroup>
                              {options.map((p) => (
                                <CommandItem
                                  key={p.id}
                                  value={`${p.name} ${p.id}`}
                                  onSelect={() => {
                                    setPicked(p.id);
                                    setOpen(false);
                                  }}
                                >
                                  <Check className={cn('mr-2 h-4 w-4', picked === p.id ? 'opacity-100' : 'opacity-0')} />
                                  {p.name}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    <span className="text-sm font-medium text-muted-foreground whitespace-nowrap max-md:whitespace-normal max-md:empty:hidden">
                      {pickedProduct && `Unit Cost: $${pickedProduct.unitCost.toFixed(2)} · Unit Price: $${pickedProduct.unitPrice.toFixed(2)}`}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <Button type="button" size="icon" onClick={add} disabled={!picked} className="rounded-full bg-primary hover:bg-primary/90">
                    <Plus className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            )}
            {lines.map((l) => (
              <LineRow key={l.id} line={l} readOnly={readOnly} onUpdate={(u) => onUpdate?.(l.id, u)} onRemove={() => onRemove?.(l.id)} />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col items-end gap-2">
        <div className="bg-muted px-4 py-2 rounded-md">
          <span className="font-semibold">Total Cost: </span>
          <span className="text-lg font-bold">${totalAmount.toFixed(2)}</span>
        </div>
        <div className="bg-muted px-4 py-2 rounded-md">
          <span className="font-semibold">Total Price: </span>
          <span className="text-lg font-bold">${totalPrice.toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Create / edit dialog                                                */
/* ------------------------------------------------------------------ */

function GrnFormDialog({
  open,
  onClose,
  form,
  setForm,
  editing,
  products,
  suppliers,
  shops,
  payments,
  busy,
  onTemporarySave,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  form: Form;
  setForm: (f: Form | ((f: Form) => Form)) => void;
  editing: Grn | null;
  products: any[];
  suppliers: any[];
  shops: string[];
  payments: string[];
  busy: boolean;
  onTemporarySave: () => void;
  onCreate: () => void;
}) {
  const [supOpen, setSupOpen] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit GRN: ${editing.grnNo}` : 'Create New GRN'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-6">
          <Card className="p-4 max-md:p-3">
            <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <div className="space-y-2">
                <Label>Supplier (Optional)</Label>
                <Popover open={supOpen} onOpenChange={setSupOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={supOpen} className="w-full justify-between font-normal">
                      {form.supplierId ? suppliers.find((s) => s.id === form.supplierId)?.supplier_name : 'Select supplier...'}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                    <Command>
                      <CommandInput placeholder="Search suppliers..." />
                      <CommandList>
                        <CommandEmpty>No supplier found.</CommandEmpty>
                        <CommandGroup>
                          {suppliers.map((s) => (
                            <CommandItem
                              key={s.id}
                              value={s.supplier_name}
                              onSelect={() => {
                                set('supplierId', s.id === form.supplierId ? '' : s.id);
                                setSupOpen(false);
                              }}
                            >
                              <Check className={cn('mr-2 h-4 w-4', form.supplierId === s.id ? 'opacity-100' : 'opacity-0')} />
                              {s.supplier_name}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>Shop *</Label>
                <Select value={form.shop} onValueChange={(v) => set('shop', v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select shop" />
                  </SelectTrigger>
                  <SelectContent>
                    {shops.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>GRN Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn('w-full justify-start text-left font-normal', !form.grnDate && 'text-muted-foreground')}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {form.grnDate ? format(form.grnDate, 'PPP') : 'Pick a date'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={form.grnDate} onSelect={(d) => d && set('grnDate', d)} initialFocus className="pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>Payment Method</Label>
                <Select value={form.paymentMethod} onValueChange={(v) => set('paymentMethod', v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select payment method" />
                  </SelectTrigger>
                  <SelectContent>
                    {payments.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Supplier Invoice No. (Optional)</Label>
                <Input value={form.supplierInvoiceNo} onChange={(e) => set('supplierInvoiceNo', e.target.value)} placeholder="Enter invoice number" />
              </div>
              <div className="space-y-2">
                <Label>Additional Information (Optional)</Label>
                <Textarea value={form.additionalInfo} onChange={(e) => set('additionalInfo', e.target.value)} placeholder="Enter additional information" rows={2} />
              </div>
            </div>
          </Card>

          <Card className="p-4 max-md:p-3">
            <LinesTable
              lines={form.products}
              products={products}
              onAdd={(l) => setForm((f) => ({ ...f, products: [...f.products, l] }))}
              onUpdate={(id, u) => setForm((f) => ({ ...f, products: f.products.map((p) => (p.id === id ? { ...p, ...u } : p)) }))}
              onRemove={(id) => setForm((f) => ({ ...f, products: f.products.filter((p) => p.id !== id) }))}
              totalAmount={total(form.products)}
            />
          </Card>

          <Card className="p-4 max-md:p-3">
            <div className="flex justify-end gap-2 max-md:grid max-md:grid-cols-2 max-md:[&>button]:h-12 max-md:[&>button]:whitespace-normal">
              <Button variant="outline" onClick={onClose} disabled={busy}>
                CANCEL
              </Button>
              <Button variant="secondary" onClick={() => setForm(emptyForm())} disabled={busy}>
                CLEAR FORM
              </Button>
              <Button variant="outline" onClick={onTemporarySave} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                TEMPORARY SAVE
              </Button>
              <Button onClick={onCreate} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {editing ? 'UPDATE' : 'CREATE'}
              </Button>
            </div>
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* View dialog                                                         */
/* ------------------------------------------------------------------ */

function GrnViewDialog({ grn, onClose, onEdit, onExport }: { grn: Grn | null; onClose: () => void; onEdit: () => void; onExport: () => void }) {
  if (!grn) return null;
  const done = grn.status === 'Completed';
  const field = (label: string, value: any, wide?: boolean) => (
    <div className={wide ? 'col-span-2' : undefined}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6 max-md:flex-col max-md:items-start max-md:gap-3">
            <DialogTitle className="flex items-center gap-2">
              {grn.grnNo}
              <Badge variant={done ? 'default' : 'secondary'}>{grn.status}</Badge>
            </DialogTitle>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onExport}>
                <Download className="mr-2 h-4 w-4" />
                Export CSV
              </Button>
              {!done && (
                <Button size="sm" onClick={onEdit} disabled={!grn.products}>
                  <SquarePen className="mr-2 h-4 w-4" />
                  Edit
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-6">
          <Card className="p-4 max-md:p-3">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {field('GRN Date', format(grn.grnDate, 'PPP'))}
              {field('Created Date', format(grn.createdDate, 'PPP'))}
              {field('GRN Type', grn.grnType)}
              {field('Shop', grn.shop)}
              {field('Supplier', grn.supplierName || '-')}
              {field('Payment Method', grn.paymentMethod)}
              {grn.supplierInvoiceNo && field('Supplier Invoice No.', grn.supplierInvoiceNo)}
              {grn.additionalInfo && field('Additional Information', grn.additionalInfo, true)}
            </div>
          </Card>
          <Card className="p-4 max-md:p-3">
            <h3 className="font-semibold mb-4">Products</h3>
            {grn.products ? (
              <LinesTable lines={grn.products} totalAmount={grn.totalCost} readOnly />
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading products...
              </p>
            )}
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}
