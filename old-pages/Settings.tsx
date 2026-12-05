import { useState } from 'react';
import { PageHeader, Loading, Status, usePaged } from '../components/ui';
import { useData } from '../lib/useData';
import { supabase, fetchAll } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { money, num, dateOnly, dateTime } from '../lib/format';

type Col = { key: string; label: string; render?: (row: any) => any; num?: boolean };

/** A read-only list page over one table. */
function TablePage({
  title,
  subtitle,
  table,
  order,
  cols,
  search,
}: {
  title: string;
  subtitle?: string;
  table: string;
  order: string;
  cols: Col[];
  search?: (row: any) => string;
}) {
  const { data, error, loading } = useData(
    () => fetchAll((a, b) => supabase.from(table).select('*').order(order).range(a, b)),
    [table],
  );
  const [q, setQ] = useState('');
  const rows = (data ?? []).filter((r) => !q || !search || search(r).toLowerCase().includes(q.toLowerCase()));
  const { slice, pager } = usePaged(rows);
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      {search && (
        <div className="toolbar">
          <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="muted">{num(rows.length)} records</span>
        </div>
      )}
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c.key} className={c.num ? 'num' : ''}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slice.map((r, i) => (
                <tr key={r.id ?? i}>
                  {cols.map((c) => (
                    <td key={c.key} className={c.num ? 'num' : ''}>
                      {c.render ? c.render(r) : (r[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={cols.length} className="empty">
                    Nothing here yet.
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

const status: Col = { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> };

export const Shops = () => (
  <TablePage
    title="Shops"
    subtitle="Your branches. The POS app links each device to one of these."
    table="shops"
    order="name"
    cols={[
      { key: 'name', label: 'Shop' },
      { key: 'address', label: 'Address' },
      { key: 'geo_location', label: 'Location' },
      { key: 'pos_count', label: 'POS Devices', num: true },
      { key: 'employee_count', label: 'Employees', num: true },
      status,
    ]}
  />
);

export const PaymentTypes = () => (
  <TablePage
    title="Payment Types"
    table="payment_methods"
    order="payment_type_name"
    cols={[{ key: 'payment_type_name', label: 'Payment Type' }, { key: 'category', label: 'Category' }, status]}
  />
);

export const Currency = () => (
  <TablePage
    title="Currency"
    table="currencies"
    order="code"
    cols={[
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Name' },
      { key: 'symbol', label: 'Symbol' },
      { key: 'exchange_rate', label: 'Exchange Rate', num: true },
      { key: 'is_base_currency', label: 'Base', render: (r) => (r.is_base_currency ? <span className="badge blue">Base</span> : '') },
      { key: 'is_active', label: 'Status', render: (r) => <Status value={r.is_active} /> },
    ]}
  />
);

export const Taxes = () => (
  <TablePage
    title="Taxes"
    table="taxes"
    order="name"
    cols={[
      { key: 'name', label: 'Tax' },
      { key: 'rate', label: 'Rate', num: true, render: (r) => `${num(r.rate, 2)}%` },
      { key: 'type', label: 'Type' },
      { key: 'description', label: 'Description' },
      status,
    ]}
  />
);

export const CustomerBase = () => (
  <TablePage
    title="Customer Base"
    subtitle="Customer directory"
    table="customers"
    order="full_name"
    search={(r) => `${r.full_name} ${r.contact_number ?? ''} ${r.email ?? ''} ${r.city ?? ''}`}
    cols={[
      { key: 'full_name', label: 'Name' },
      { key: 'contact_number', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'city', label: 'City' },
      { key: 'loyalty_tier', label: 'Tier', render: (r) => (r.loyalty_tier ? <span className="badge amber">{r.loyalty_tier}</span> : '—') },
      { key: 'loyalty_points', label: 'Points', num: true, render: (r) => num(r.loyalty_points) },
      { key: 'total_purchases', label: 'Total Purchases', num: true, render: (r) => money(r.total_purchases) },
      { key: 'last_purchase_date', label: 'Last Purchase', render: (r) => dateOnly(r.last_purchase_date) },
    ]}
  />
);

export function Profile() {
  const { session } = useAuth();
  const u = session?.user;
  return (
    <>
      <PageHeader title="My Profile" />
      <div className="card card-pad" style={{ maxWidth: 520 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 20 }}>
          <div className="avatar" style={{ width: 56, height: 56, fontSize: 22 }}>
            {(u?.email?.[0] || 'A').toUpperCase()}
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 16 }}>Administrator</div>
            <div className="muted">{u?.email}</div>
          </div>
        </div>
        <table>
          <tbody>
            <tr>
              <td className="muted">Email</td>
              <td>{u?.email}</td>
            </tr>
            <tr>
              <td className="muted">Account created</td>
              <td>{dateTime(u?.created_at)}</td>
            </tr>
            <tr>
              <td className="muted">Last sign-in</td>
              <td>{dateTime(u?.last_sign_in_at)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

export function About() {
  return (
    <>
      <PageHeader title="About" />
      <div className="card card-pad" style={{ maxWidth: 640, lineHeight: 1.6 }}>
        <h3>CrunchNum POS Admin</h3>
        <p>
          The back office for the CrunchNum point-of-sale app. Sales recorded on the Android tills sync to the same
          database this dashboard reads, so reports update as the tills sync.
        </p>
        <p className="muted small">Version 1.0.0</p>
      </div>
    </>
  );
}

export function ContactSupport() {
  return (
    <>
      <PageHeader title="Contact Support" />
      <div className="card card-pad" style={{ maxWidth: 640, lineHeight: 1.6 }}>
        <p>For help with CrunchNum, contact your system administrator.</p>
      </div>
    </>
  );
}
