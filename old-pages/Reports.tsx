import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { PageHeader, Loading, DateRange, usePaged } from '../components/ui';
import { useData } from '../lib/useData';
import { loadReceipts, loadShops, loadSaleItems, loadProducts, byKey } from '../lib/data';
import { money, num, daysAgo, isoDay, dateTime, downloadCsv } from '../lib/format';
import { BarChart, perDay } from './Dashboard';

/** Shared filter bar + loader for every sales report. */
function useReport<T>(load: (from: string, to: string, shopId: string) => Promise<T>) {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(isoDay(new Date()));
  const [shopId, setShopId] = useState('');
  const shops = useData(loadShops, []);
  const res = useData(() => load(from, to, shopId), [from, to, shopId]);
  const filters = (
    <>
      <select value={shopId} onChange={(e) => setShopId(e.target.value)} style={{ width: 'auto' }}>
        <option value="">All shops</option>
        {(shops.data ?? []).map((s: any) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
    </>
  );
  return { ...res, from, to, shopMap: byKey(shops.data ?? []), filters };
}

function ExportBtn({ name, rows }: { name: string; rows: Record<string, any>[] }) {
  return (
    <button className="btn btn-outline" disabled={!rows.length} onClick={() => downloadCsv(name, rows)}>
      <Download /> Export
    </button>
  );
}

function SimpleTable({ head, children, foot }: { head: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="card table-wrap">
      <table>
        <thead>{head}</thead>
        <tbody>{children}</tbody>
        {foot && <tfoot>{foot}</tfoot>}
      </table>
    </div>
  );
}

export function SalesSummary() {
  const r = useReport((f, t, s) => loadReceipts(f, t, s || undefined));
  const receipts = r.data ?? [];
  const days = perDay(receipts, r.from, r.to);
  const counts: Record<string, Set<string>> = {};
  for (const x of receipts) (counts[isoDay(new Date(x.date_time))] ||= new Set()).add(x.sale_id || x.receipt_id);
  const rows = days
    .slice()
    .reverse()
    .map((d) => ({ Date: d.day, Transactions: counts[d.day]?.size || 0, 'Gross Sales': d.value.toFixed(2) }));
  const total = days.reduce((s, d) => s + d.value, 0);
  const tx = rows.reduce((s, d) => s + d.Transactions, 0);

  return (
    <>
      <PageHeader title="Sales Summary" subtitle="Gross sales per day">
        {r.filters}
        <ExportBtn name="sales-summary.csv" rows={rows} />
      </PageHeader>
      <Loading error={r.error} loading={r.loading && !r.data} />
      {r.data && (
        <>
          <div className="card card-pad" style={{ marginBottom: 20 }}>
            <BarChart points={days} />
          </div>
          <SimpleTable
            head={
              <tr>
                <th>Date</th>
                <th className="num">Transactions</th>
                <th className="num">Gross Sales</th>
                <th className="num">Average Sale</th>
              </tr>
            }
            foot={
              <tr>
                <td>Total</td>
                <td className="num">{num(tx)}</td>
                <td className="num">{money(total)}</td>
                <td className="num">{money(tx ? total / tx : 0)}</td>
              </tr>
            }
          >
            {rows.map((d) => (
              <tr key={d.Date}>
                <td>{new Date(d.Date + 'T00:00:00').toLocaleDateString(undefined, { dateStyle: 'medium' })}</td>
                <td className="num">{num(d.Transactions)}</td>
                <td className="num">{money(d['Gross Sales'])}</td>
                <td className="num">{money(d.Transactions ? Number(d['Gross Sales']) / d.Transactions : 0)}</td>
              </tr>
            ))}
          </SimpleTable>
        </>
      )}
    </>
  );
}

export function SalesByPayment() {
  const r = useReport((f, t, s) => loadReceipts(f, t, s || undefined));
  const agg: Record<string, { count: number; total: number }> = {};
  for (const x of r.data ?? []) {
    const a = (agg[x.payment_type || 'Unknown'] ||= { count: 0, total: 0 });
    a.count++;
    a.total += Number(x.amount || 0);
  }
  const grand = Object.values(agg).reduce((s, a) => s + a.total, 0);
  const rows = Object.entries(agg)
    .map(([k, v]) => ({ 'Payment Type': k, Transactions: v.count, Amount: v.total.toFixed(2) }))
    .sort((a, b) => Number(b.Amount) - Number(a.Amount));

  return (
    <>
      <PageHeader title="Sales by Payment Type">
        {r.filters}
        <ExportBtn name="sales-by-payment.csv" rows={rows} />
      </PageHeader>
      <Loading error={r.error} loading={r.loading && !r.data} />
      {r.data && (
        <SimpleTable
          head={
            <tr>
              <th>Payment Type</th>
              <th className="num">Transactions</th>
              <th className="num">Amount</th>
              <th className="num">Share</th>
            </tr>
          }
          foot={
            <tr>
              <td>Total</td>
              <td className="num">{num(rows.reduce((s, x) => s + x.Transactions, 0))}</td>
              <td className="num">{money(grand)}</td>
              <td className="num">100%</td>
            </tr>
          }
        >
          {rows.map((x) => (
            <tr key={x['Payment Type']}>
              <td>{x['Payment Type']}</td>
              <td className="num">{num(x.Transactions)}</td>
              <td className="num">{money(x.Amount)}</td>
              <td className="num">{grand ? ((Number(x.Amount) / grand) * 100).toFixed(1) : 0}%</td>
            </tr>
          ))}
        </SimpleTable>
      )}
    </>
  );
}

async function loadItemSales(f: string, t: string, s: string) {
  const receipts = await loadReceipts(f, t, s || undefined);
  const [items, products] = await Promise.all([loadSaleItems(receipts.map((x) => x.sale_id)), loadProducts()]);
  return { items, products: byKey(products) };
}

export function SalesByProducts() {
  const r = useReport(loadItemSales);
  const [q, setQ] = useState('');
  const agg: Record<string, { qty: number; total: number; cost: number }> = {};
  for (const it of r.data?.items ?? []) {
    const a = (agg[it.product_id] ||= { qty: 0, total: 0, cost: 0 });
    const qty = Number(it.quantity || 0);
    a.qty += qty;
    a.total += qty * Number(it.unit_price || 0);
    a.cost += qty * Number(r.data?.products[it.product_id]?.cost || 0);
  }
  const rows = Object.entries(agg)
    .map(([id, v]) => {
      const p = r.data?.products[id];
      return {
        Code: p?.code ?? '',
        Product: p?.name ?? 'Unknown product',
        Category: p?.category ?? '',
        'Qty Sold': v.qty,
        'Net Sales': v.total.toFixed(2),
        'Cost of Goods': v.cost.toFixed(2),
        'Gross Profit': (v.total - v.cost).toFixed(2),
      };
    })
    .filter((x) => !q || `${x.Product} ${x.Code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b['Net Sales']) - Number(a['Net Sales']));
  const { slice, pager } = usePaged(rows);

  return (
    <>
      <PageHeader title="Sales by Products">
        {r.filters}
        <ExportBtn name="sales-by-products.csv" rows={rows} />
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Loading error={r.error} loading={r.loading && !r.data} />
      {r.data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Product</th>
                <th>Category</th>
                <th className="num">Qty Sold</th>
                <th className="num">Net Sales</th>
                <th className="num">Cost of Goods</th>
                <th className="num">Gross Profit</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((x, i) => (
                <tr key={i}>
                  <td className="muted">{x.Code}</td>
                  <td>{x.Product}</td>
                  <td>{x.Category}</td>
                  <td className="num">{num(x['Qty Sold'])}</td>
                  <td className="num">{money(x['Net Sales'])}</td>
                  <td className="num">{money(x['Cost of Goods'])}</td>
                  <td className="num">{money(x['Gross Profit'])}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="empty">
                    No items sold in this period.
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

export function SalesByCategory() {
  const r = useReport(loadItemSales);
  const agg: Record<string, { qty: number; total: number }> = {};
  for (const it of r.data?.items ?? []) {
    const cat = r.data?.products[it.product_id]?.category || 'Uncategorised';
    const a = (agg[cat] ||= { qty: 0, total: 0 });
    a.qty += Number(it.quantity || 0);
    a.total += Number(it.quantity || 0) * Number(it.unit_price || 0);
  }
  const grand = Object.values(agg).reduce((s, a) => s + a.total, 0);
  const rows = Object.entries(agg)
    .map(([k, v]) => ({ Category: k, 'Items Sold': v.qty, 'Net Sales': v.total.toFixed(2) }))
    .sort((a, b) => Number(b['Net Sales']) - Number(a['Net Sales']));

  return (
    <>
      <PageHeader title="Sales by Category">
        {r.filters}
        <ExportBtn name="sales-by-category.csv" rows={rows} />
      </PageHeader>
      <Loading error={r.error} loading={r.loading && !r.data} />
      {r.data && (
        <SimpleTable
          head={
            <tr>
              <th>Category</th>
              <th className="num">Items Sold</th>
              <th className="num">Net Sales</th>
              <th className="num">Share</th>
            </tr>
          }
        >
          {rows.map((x) => (
            <tr key={x.Category}>
              <td>{x.Category}</td>
              <td className="num">{num(x['Items Sold'])}</td>
              <td className="num">{money(x['Net Sales'])}</td>
              <td className="num">{grand ? ((Number(x['Net Sales']) / grand) * 100).toFixed(1) : 0}%</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={4} className="empty">
                No items sold in this period.
              </td>
            </tr>
          )}
        </SimpleTable>
      )}
    </>
  );
}

export function Receipts() {
  const r = useReport((f, t, s) => loadReceipts(f, t, s || undefined));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<any | null>(null);
  const products = useData(loadProducts, []);
  const items = useData(async () => (open?.sale_id ? loadSaleItems([open.sale_id]) : []), [open?.sale_id]);
  const pmap = byKey(products.data ?? []);

  const rows = (r.data ?? []).filter(
    (x) => !q || `${x.receipt_id} ${x.payment_type}`.toLowerCase().includes(q.toLowerCase()),
  );
  const { slice, pager } = usePaged(rows);
  const exportRows = rows.map((x) => ({
    Receipt: x.receipt_id,
    Date: x.date_time,
    Shop: r.shopMap[x.shop_id]?.name ?? '',
    Payment: x.payment_type,
    Amount: x.amount,
  }));

  return (
    <>
      <PageHeader title="Receipts">
        {r.filters}
        <ExportBtn name="receipts.csv" rows={exportRows} />
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search receipt number…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted">
          {num(rows.length)} receipts · {money(rows.reduce((s, x) => s + Number(x.amount || 0), 0))}
        </span>
      </div>
      <Loading error={r.error} loading={r.loading && !r.data} />
      {r.data && (
        <div className="grid-2">
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Shop</th>
                  <th>Payment</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {slice.map((x) => (
                  <tr
                    key={x.id}
                    className="clickable"
                    onClick={() => setOpen(x)}
                    style={open?.id === x.id ? { background: 'var(--primary-soft)' } : undefined}
                  >
                    <td>{x.receipt_id}</td>
                    <td>{dateTime(x.date_time)}</td>
                    <td>{r.shopMap[x.shop_id]?.name ?? '—'}</td>
                    <td>{x.payment_type}</td>
                    <td className="num">{money(x.amount)}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={5} className="empty">
                      No receipts in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {pager}
          </div>
          <div className="card card-pad" style={{ alignSelf: 'start' }}>
            {!open ? (
              <div className="empty">Select a receipt to see its items.</div>
            ) : (
              <>
                <h3>Receipt {open.receipt_id}</h3>
                <p className="muted small" style={{ marginTop: -8 }}>
                  {dateTime(open.date_time)} · {r.shopMap[open.shop_id]?.name ?? ''} · {open.payment_type}
                </p>
                {items.loading ? (
                  <div className="loading">Loading…</div>
                ) : (
                  <table>
                    <tbody>
                      {(items.data ?? []).map((it: any) => (
                        <tr key={it.id}>
                          <td>
                            {pmap[it.product_id]?.name ?? 'Item'}
                            <div className="muted small">
                              {num(it.quantity)} × {money(it.unit_price)}
                            </div>
                          </td>
                          <td className="num">{money(Number(it.quantity) * Number(it.unit_price))}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Receipt amount</td>
                        <td className="num">{money(open.amount)}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
