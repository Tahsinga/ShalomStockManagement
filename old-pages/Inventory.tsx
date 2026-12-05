import { useMemo, useState } from 'react';
import { Plus, Pencil, Download, Trash2, Eye, Search } from 'lucide-react';
import { PageHeader, Loading, Modal, Status, usePaged, toast, DateRange } from '../components/ui';
import { useData } from '../lib/useData';
import { supabase, fetchAll } from '../lib/supabase';
import { loadProducts, loadShops, loadEmployees, byKey } from '../lib/data';
import { money, num, dateOnly, dateTime, isoDay, daysAgo, dayRange, downloadCsv, fullName } from '../lib/format';
import { moveShopStock } from '../lib/stock';

async function loadShopStock() {
  return fetchAll((a, b) => supabase.from('product_shop_stock').select('*').range(a, b));
}

async function loadSuppliers() {
  const { data, error } = await supabase.from('suppliers').select('*').order('supplier_name');
  if (error) throw error;
  return data ?? [];
}

/* ------------------------------------------------------------------ */
/* Available Inventory                                                 */
/* ------------------------------------------------------------------ */

export function AvailableInventory() {
  const { data, error, loading } = useData(async () => {
    const [stock, products, shops] = await Promise.all([loadShopStock(), loadProducts(), loadShops()]);
    return { stock, products: byKey(products), shops };
  }, []);
  const [shopId, setShopId] = useState('');
  const [q, setQ] = useState('');
  const [low, setLow] = useState(false);

  const shopMap = byKey(data?.shops ?? []);
  const rows = (data?.stock ?? [])
    .map((s: any) => ({ ...s, p: data!.products[s.product_id] }))
    .filter(
      (s: any) =>
        s.p &&
        (!shopId || s.shop_id === shopId) &&
        (!q || `${s.p.name} ${s.p.code}`.toLowerCase().includes(q.toLowerCase())) &&
        (!low || Number(s.in_stock) <= Number(s.safety_stock || s.p.reorder_level || 0)),
    )
    .sort((a: any, b: any) => a.p.name.localeCompare(b.p.name));
  const { slice, pager } = usePaged(rows);
  const value = rows.reduce((t: number, s: any) => t + Math.max(0, Number(s.in_stock)) * Number(s.p.cost || 0), 0);

  return (
    <>
      <PageHeader title="Available Inventory" subtitle="Stock on hand per shop">
        <button
          className="btn btn-outline"
          disabled={!rows.length}
          onClick={() =>
            downloadCsv(
              'available-inventory.csv',
              rows.map((s: any) => ({
                Code: s.p.code,
                Product: s.p.name,
                Shop: shopMap[s.shop_id]?.name,
                'In Stock': s.in_stock,
                'Safety Stock': s.safety_stock,
                Cost: s.p.cost,
              })),
            )
          }
        >
          <Download /> Export
        </button>
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">All shops</option>
          {(data?.shops ?? []).map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={low} onChange={(e) => setLow(e.target.checked)} />
          Low stock only
        </label>
        <span className="muted">
          {num(rows.length)} lines · stock value at cost {money(value)}
        </span>
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Product</th>
                <th>Category</th>
                <th>Shop</th>
                <th className="num">In Stock</th>
                <th className="num">Safety Stock</th>
                <th className="num">Cost Value</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((s: any) => (
                <tr key={s.id}>
                  <td className="muted">{s.p.code}</td>
                  <td>{s.p.name}</td>
                  <td>{s.p.category}</td>
                  <td>{shopMap[s.shop_id]?.name ?? '—'}</td>
                  <td className="num" style={Number(s.in_stock) <= 0 ? { color: 'var(--danger)' } : undefined}>
                    {num(s.in_stock)}
                  </td>
                  <td className="num">{num(s.safety_stock)}</td>
                  <td className="num">{money(Math.max(0, Number(s.in_stock)) * Number(s.p.cost || 0))}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="empty">
                    No stock lines found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {pager}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Goods Received Notes                                                */
/* ------------------------------------------------------------------ */

type GrnLine = { productId: string; name: string; qty: string; unitCost: string };

async function nextGrnNumber() {
  const { data, error } = await supabase
    .from('goods_received_notes')
    .select('grn_no')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const max = Math.max(0, ...(data ?? []).map((r: any) => Number(String(r.grn_no ?? '').replace(/\D/g, '')) || 0));
  return `GRN-${max + 1}`;
}

export function GoodsReceived() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(isoDay(new Date()));
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useData(async () => {
    const { start, end } = dayRange(from, to);
    return fetchAll((a, b) =>
      supabase
        .from('goods_received_notes')
        .select('*')
        .gte('created_at', start)
        .lt('created_at', end)
        .order('created_at', { ascending: false })
        .range(a, b),
    );
  }, [from, to]);
  const [view, setView] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);

  const rows = (data ?? []).filter(
    (g: any) =>
      !q ||
      `${g.grn_no} ${g.supplier_name} ${g.shop_name} ${g.supplier_invoice_no ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );
  const { slice, pager } = usePaged(rows);

  return (
    <>
      <PageHeader title="Goods Received Notes" subtitle="Stock received from suppliers into your shops">
        <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus /> New GRN
        </button>
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search GRN, supplier, shop or invoice…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted">
          {num(rows.length)} GRNs · {money(rows.reduce((s: number, g: any) => s + Number(g.total_cost || 0), 0))}
        </span>
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>GRN No</th>
                <th>Date</th>
                <th>Type</th>
                <th>Supplier</th>
                <th>Shop</th>
                <th>Invoice No</th>
                <th>Payment</th>
                <th className="num">Total Cost</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {slice.map((g: any) => (
                <tr key={g.id} className="clickable" onClick={() => setView(g)}>
                  <td style={{ fontWeight: 500 }}>{g.grn_no || g.grn_number}</td>
                  <td>{dateOnly(g.grn_date)}</td>
                  <td>{g.grn_type}</td>
                  <td>{g.supplier_name}</td>
                  <td>{g.shop_name}</td>
                  <td className="muted">{g.supplier_invoice_no || '—'}</td>
                  <td>{g.payment_method}</td>
                  <td className="num">{money(g.total_cost)}</td>
                  <td>
                    <Status value={g.status} />
                  </td>
                  <td className="num">
                    <Eye size={16} className="muted" />
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={10} className="empty">
                    No GRNs in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {pager}
        </div>
      )}
      {view && <GrnView grn={view} onClose={() => setView(null)} />}
      {creating && (
        <GrnForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </>
  );
}

function GrnView({ grn, onClose }: { grn: any; onClose: () => void }) {
  const items = useData(async () => {
    const { data, error } = await supabase.from('grn_items').select('*').eq('grn_id', grn.id).order('created_at');
    if (error) throw error;
    return data ?? [];
  }, [grn.id]);
  return (
    <Modal title={`Goods Received Note ${grn.grn_no}`} onClose={onClose} wide>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div><div className="muted small">Date</div>{dateOnly(grn.grn_date)}</div>
        <div><div className="muted small">Supplier</div>{grn.supplier_name}</div>
        <div><div className="muted small">Shop</div>{grn.shop_name}</div>
        <div><div className="muted small">Status</div><Status value={grn.status} /></div>
        <div><div className="muted small">Type</div>{grn.grn_type}</div>
        <div><div className="muted small">Payment</div>{grn.payment_method}</div>
        <div><div className="muted small">Supplier Invoice</div>{grn.supplier_invoice_no || '—'}</div>
        <div><div className="muted small">Captured</div>{dateTime(grn.created_at)}</div>
      </div>
      {grn.additional_info && <p className="muted">{grn.additional_info}</p>}
      <Loading error={items.error} loading={items.loading} />
      {items.data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Measurement</th>
                <th>Expiry</th>
                <th className="num">Qty</th>
                <th className="num">Unit Cost</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {items.data.map((it: any) => (
                <tr key={it.id}>
                  <td>{it.product_name}</td>
                  <td>{it.measurement || '—'}</td>
                  <td>{it.expiry_date ? dateOnly(it.expiry_date) : '—'}</td>
                  <td className="num">{num(it.quantity)}</td>
                  <td className="num">{money(it.unit_cost)}</td>
                  <td className="num">{money(it.total_cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>Total</td>
                <td className="num">{money(grn.total_cost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}

function GrnForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const ref = useData(async () => {
    const [products, shops, suppliers, pm] = await Promise.all([
      loadProducts(),
      loadShops(),
      loadSuppliers(),
      supabase.from('payment_methods').select('payment_type_name').eq('status', 'active'),
    ]);
    return { products, shops, suppliers, payments: (pm.data ?? []).map((p: any) => p.payment_type_name) };
  }, []);
  const [head, setHead] = useState({
    grnDate: isoDay(new Date()),
    shopId: '',
    supplierId: '',
    grnType: 'Purchase',
    payment: 'USD Cash',
    invoice: '',
    info: '',
  });
  const [lines, setLines] = useState<GrnLine[]>([]);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);

  const matches = useMemo(() => {
    if (!find.trim() || !ref.data) return [];
    const f = find.toLowerCase();
    return ref.data.products
      .filter((p: any) => p.status !== 'inactive' && `${p.name} ${p.code} ${p.barcode ?? ''}`.toLowerCase().includes(f))
      .slice(0, 8);
  }, [find, ref.data]);

  const total = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.unitCost || 0), 0);

  const addProduct = (p: any) => {
    if (lines.some((l) => l.productId === p.id)) return toast(`${p.name} is already on this GRN`, true);
    setLines([...lines, { productId: p.id, name: p.name, qty: '1', unitCost: String(p.cost ?? 0) }]);
    setFind('');
  };

  const save = async () => {
    const shop = ref.data!.shops.find((s: any) => s.id === head.shopId);
    const supplier = ref.data!.suppliers.find((s: any) => s.id === head.supplierId);
    if (!shop) return toast('Choose the shop receiving the stock', true);
    if (!lines.length) return toast('Add at least one product', true);
    if (lines.some((l) => !(Number(l.qty) > 0))) return toast('Every quantity must be more than zero', true);

    setBusy(true);
    try {
      const grnNo = await nextGrnNumber();
      const id = crypto.randomUUID();
      const { error: hErr } = await supabase.from('goods_received_notes').insert({
        id,
        grn_no: grnNo,
        grn_number: grnNo,
        grn_date: head.grnDate,
        grn_type: head.grnType,
        supplier_name: supplier?.supplier_name ?? 'N/A',
        supplier_id: supplier?.id ?? null,
        shop_name: shop.name,
        total_cost: Number(total.toFixed(2)),
        total_amount: Number(total.toFixed(2)),
        status: 'Completed',
        payment_method: head.payment,
        supplier_invoice_no: head.invoice || null,
        additional_info: head.info || null,
      });
      if (hErr) throw hErr;

      const { error: iErr } = await supabase.from('grn_items').insert(
        lines.map((l) => ({
          grn_id: id,
          product_id: l.productId,
          product_name: l.name,
          measurement: null,
          expiry_date: null,
          quantity: Number(l.qty),
          unit_cost: Number(l.unitCost || 0),
          total_cost: Number((Number(l.qty) * Number(l.unitCost || 0)).toFixed(2)),
        })),
      );
      if (iErr) throw iErr;

      const failed: string[] = [];
      for (const l of lines) {
        try {
          await moveShopStock(l.productId, shop.id, Number(l.qty), 'GRN', grnNo);
        } catch (e: any) {
          failed.push(`${l.name}: ${e?.message || e}`);
        }
      }

      if (supplier) {
        await supabase
          .from('suppliers')
          .update({
            total_orders: Number(supplier.total_orders || 0) + 1,
            total_value: Number(supplier.total_value || 0) + Number(total.toFixed(2)),
            updated_at: new Date().toISOString(),
          })
          .eq('id', supplier.id);
      }

      if (failed.length) toast(`${grnNo} saved, but stock was not updated for: ${failed.join('; ')}`, true);
      else toast(`${grnNo} saved and stock updated`);
      onSaved();
    } catch (e: any) {
      toast(e?.message || String(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New Goods Received Note"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted" style={{ marginRight: 'auto' }}>
            Total cost: <b style={{ color: 'var(--text)' }}>{money(total)}</b>
          </span>
          <button className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || !ref.data} onClick={save}>
            {busy ? 'Saving…' : 'Save GRN & Update Stock'}
          </button>
        </>
      }
    >
      <Loading error={ref.error} loading={ref.loading} />
      {ref.data && (
        <>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="field">
              <label>Shop *</label>
              <select value={head.shopId} onChange={(e) => setHead({ ...head, shopId: e.target.value })}>
                <option value="">Select shop…</option>
                {ref.data.shops.map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Supplier</label>
              <select value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value })}>
                <option value="">N/A</option>
                {ref.data.suppliers.map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.supplier_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>GRN Date</label>
              <input type="date" value={head.grnDate} onChange={(e) => setHead({ ...head, grnDate: e.target.value })} />
            </div>
            <div className="field">
              <label>GRN Type</label>
              <select value={head.grnType} onChange={(e) => setHead({ ...head, grnType: e.target.value })}>
                <option>Purchase</option>
                <option>Consignment</option>
                <option>Donation</option>
                <option>Other</option>
              </select>
            </div>
            <div className="field">
              <label>Payment Method</label>
              <select value={head.payment} onChange={(e) => setHead({ ...head, payment: e.target.value })}>
                {ref.data.payments.map((p: string) => (
                  <option key={p}>{p}</option>
                ))}
                <option>Credit</option>
              </select>
            </div>
            <div className="field">
              <label>Supplier Invoice No</label>
              <input value={head.invoice} onChange={(e) => setHead({ ...head, invoice: e.target.value })} />
            </div>
            <div className="field full">
              <label>Additional Info</label>
              <input value={head.info} onChange={(e) => setHead({ ...head, info: e.target.value })} />
            </div>
          </div>

          <div className="field" style={{ position: 'relative' }}>
            <label>Add products</label>
            <div className="input-icon">
              <Search />
              <input placeholder="Type a product name, code or barcode…" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
            {matches.length > 0 && (
              <div className="card" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, boxShadow: '0 8px 24px rgba(0,0,0,.12)' }}>
                {matches.map((p: any) => (
                  <div
                    key={p.id}
                    className="clickable"
                    style={{ padding: '9px 12px', display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}
                    onClick={() => addProduct(p)}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--primary-soft)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                  >
                    <span>
                      {p.name} <span className="muted small">{p.code}</span>
                    </span>
                    <span className="muted">cost {money(p.cost)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num" style={{ width: 120 }}>Quantity</th>
                  <th className="num" style={{ width: 140 }}>Unit Cost</th>
                  <th className="num">Total</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td>{l.name}</td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={l.qty}
                        style={{ textAlign: 'right' }}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={l.unitCost}
                        style={{ textAlign: 'right' }}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))}
                      />
                    </td>
                    <td className="num">{money(Number(l.qty || 0) * Number(l.unitCost || 0))}</td>
                    <td>
                      <button className="btn btn-ghost" title="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
                {!lines.length && (
                  <tr>
                    <td colSpan={5} className="empty">
                      Search above to add the products you received.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Suppliers                                                           */
/* ------------------------------------------------------------------ */

export function Suppliers() {
  const { data, error, loading, reload } = useData(loadSuppliers, []);
  const [edit, setEdit] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = (data ?? []).filter(
    (s: any) => !q || `${s.supplier_name} ${s.contact_person ?? ''} ${s.city ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );

  const save = async () => {
    if (!edit.supplier_name?.trim()) return toast('Supplier name is required', true);
    setBusy(true);
    const row = {
      supplier_name: edit.supplier_name.trim(),
      contact_person: edit.contact_person || null,
      email: edit.email || null,
      phone: edit.phone || null,
      address: edit.address || null,
      city: edit.city || null,
      country: edit.country || null,
      payment_terms: edit.payment_terms || 'COD',
      status: edit.status || 'Active',
      updated_at: new Date().toISOString(),
    };
    const { error } = edit.id
      ? await supabase.from('suppliers').update(row).eq('id', edit.id)
      : await supabase.from('suppliers').insert({ ...row, total_orders: 0, total_value: 0 });
    setBusy(false);
    if (error) return toast(error.message, true);
    toast(edit.id ? 'Supplier updated' : 'Supplier added');
    setEdit(null);
    reload();
  };

  const f = (k: string, label: string, full = false) => (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}</label>
      <input value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
    </div>
  );

  return (
    <>
      <PageHeader title="Suppliers">
        <button className="btn btn-primary" onClick={() => setEdit({ status: 'Active', payment_terms: 'COD' })}>
          <Plus /> Add Supplier
        </button>
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search suppliers…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Contact</th>
                <th>Phone</th>
                <th>City</th>
                <th>Terms</th>
                <th className="num">Orders</th>
                <th className="num">Total Value</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((s: any) => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 500 }}>{s.supplier_name}</td>
                  <td>{s.contact_person || '—'}</td>
                  <td>{s.phone || '—'}</td>
                  <td>{s.city || '—'}</td>
                  <td>{s.payment_terms}</td>
                  <td className="num">{num(s.total_orders)}</td>
                  <td className="num">{money(s.total_value)}</td>
                  <td>
                    <Status value={s.status} />
                  </td>
                  <td className="num">
                    <button className="btn btn-ghost" title="Edit" onClick={() => setEdit({ ...s })}>
                      <Pencil size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && (
        <Modal
          title={edit.id ? 'Edit Supplier' : 'Add Supplier'}
          onClose={() => setEdit(null)}
          footer={
            <>
              <button className="btn btn-outline" onClick={() => setEdit(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy} onClick={save}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            {f('supplier_name', 'Supplier Name', true)}
            {f('contact_person', 'Contact Person')}
            {f('phone', 'Phone')}
            {f('email', 'Email')}
            {f('city', 'City')}
            {f('address', 'Address')}
            {f('country', 'Country')}
            <div className="field">
              <label>Payment Terms</label>
              <select value={edit.payment_terms} onChange={(e) => setEdit({ ...edit, payment_terms: e.target.value })}>
                <option>COD</option>
                <option>7 Days</option>
                <option>14 Days</option>
                <option>30 Days</option>
              </select>
            </div>
            <div className="field">
              <label>Status</label>
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory History                                                   */
/* ------------------------------------------------------------------ */

export function InventoryHistory() {
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDay(new Date()));
  const [type, setType] = useState('');
  const [shopId, setShopId] = useState('');
  const [q, setQ] = useState('');
  const refs = useData(async () => {
    const [products, shops, employees] = await Promise.all([loadProducts(), loadShops(), loadEmployees()]);
    return { products: byKey(products), shops, employees: byKey(employees, 'employee_id') };
  }, []);
  const { data, error, loading } = useData(async () => {
    const { start, end } = dayRange(from, to);
    return fetchAll((a, b) => {
      let qq = supabase
        .from('inventory_history')
        .select('*')
        .gte('transaction_date', start)
        .lt('transaction_date', end)
        .order('transaction_date', { ascending: false })
        .range(a, b);
      if (type) qq = qq.eq('transaction_type', type);
      if (shopId) qq = qq.eq('shop_id', shopId);
      return qq;
    }, 20000);
  }, [from, to, type, shopId]);

  const shopMap = byKey(refs.data?.shops ?? []);
  const rows = (data ?? []).filter((h: any) => {
    if (!q) return true;
    const p = refs.data?.products[h.product_id];
    return `${p?.name ?? ''} ${p?.code ?? ''} ${h.transaction_ref ?? ''}`.toLowerCase().includes(q.toLowerCase());
  });
  const { slice, pager } = usePaged(rows);

  return (
    <>
      <PageHeader title="Inventory History" subtitle="Every stock movement, newest first">
        <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search product or reference…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All reasons</option>
          {['Sale', 'Purchase Order', 'GRN', 'Stock Adjustment', 'Transfer', 'Return', 'Production'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">All shops</option>
          {(refs.data?.shops ?? []).map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <Loading error={error || refs.error} loading={(loading && !data) || refs.loading} />
      {data && refs.data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Product</th>
                <th>Shop</th>
                <th>Reason</th>
                <th>Reference</th>
                <th>By</th>
                <th className="num">In</th>
                <th className="num">Out</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((h: any) => (
                <tr key={h.id}>
                  <td>{dateTime(h.transaction_date)}</td>
                  <td>{refs.data!.products[h.product_id]?.name ?? '—'}</td>
                  <td>{shopMap[h.shop_id]?.name ?? '—'}</td>
                  <td>{h.transaction_type}</td>
                  <td className="muted">{h.transaction_ref}</td>
                  <td>{h.employee_id ? fullName(refs.data!.employees[h.employee_id]) : '—'}</td>
                  <td className="num" style={{ color: 'var(--accent)' }}>{Number(h.additions) ? num(h.additions) : ''}</td>
                  <td className="num" style={{ color: 'var(--danger)' }}>{Number(h.deductions) ? num(h.deductions) : ''}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={8} className="empty">
                    No stock movements found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {pager}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Inventory Valuation                                                 */
/* ------------------------------------------------------------------ */

export function InventoryValuation() {
  const { data, error, loading } = useData(async () => {
    const [stock, products, shops] = await Promise.all([loadShopStock(), loadProducts(), loadShops()]);
    return { stock, products: byKey(products), shops };
  }, []);
  const per: Record<string, { qty: number; cost: number; retail: number }> = {};
  for (const s of data?.stock ?? []) {
    const p = data!.products[s.product_id];
    if (!p) continue;
    const qty = Math.max(0, Number(s.in_stock || 0));
    const a = (per[s.shop_id] ||= { qty: 0, cost: 0, retail: 0 });
    a.qty += qty;
    a.cost += qty * Number(p.cost || 0);
    a.retail += qty * Number(s.price ?? p.price ?? 0);
  }
  const rows = (data?.shops ?? []).map((sh: any) => ({ shop: sh.name, ...(per[sh.id] || { qty: 0, cost: 0, retail: 0 }) }));
  const t = rows.reduce((s, r) => ({ qty: s.qty + r.qty, cost: s.cost + r.cost, retail: s.retail + r.retail }), { qty: 0, cost: 0, retail: 0 });

  return (
    <>
      <PageHeader title="Inventory Valuation" subtitle="Value of stock on hand (negative stock counted as zero)" />
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Shop</th>
                <th className="num">Units on Hand</th>
                <th className="num">Cost Value</th>
                <th className="num">Retail Value</th>
                <th className="num">Potential Profit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.shop}>
                  <td>{r.shop}</td>
                  <td className="num">{num(r.qty)}</td>
                  <td className="num">{money(r.cost)}</td>
                  <td className="num">{money(r.retail)}</td>
                  <td className="num">{money(r.retail - r.cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{num(t.qty)}</td>
                <td className="num">{money(t.cost)}</td>
                <td className="num">{money(t.retail)}</td>
                <td className="num">{money(t.retail - t.cost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
