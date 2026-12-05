import { useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { PageHeader, Loading, Modal, Status, usePaged, toast, DateRange } from '../components/ui';
import { useData } from '../lib/useData';
import { supabase, fetchAll } from '../lib/supabase';
import { loadEmployees, loadShops, byKey } from '../lib/data';
import { money, num, dateTime, isoDay, daysAgo, dayRange, fullName } from '../lib/format';

export function Employees() {
  const { data, error, loading, reload } = useData(loadEmployees, []);
  const shops = useData(loadShops, []);
  const roles = useData(async () => (await supabase.from('roles').select('role_name').order('id')).data ?? [], []);
  const [edit, setEdit] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const rows = (data ?? []).filter(
    (e: any) => !q || `${fullName(e)} ${e.username ?? ''} ${e.shop ?? ''} ${e.role ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );

  const save = async () => {
    if (!edit.first_name?.trim()) return toast('First name is required', true);
    if (!/^\d{4,6}$/.test(edit.pin || '')) return toast('PIN must be 4 to 6 digits', true);
    // The POS logs in by PIN alone, so two employees with one PIN would block both.
    const clash = (data ?? []).find((e: any) => e.pin === edit.pin && e.employee_id !== edit.employee_id);
    if (clash) return toast(`That PIN is already used by ${fullName(clash)}`, true);

    setBusy(true);
    const row = {
      first_name: edit.first_name.trim(),
      last_name: (edit.last_name || '').trim(),
      role: edit.role,
      contact_info: edit.contact_info || null,
      shop: edit.shop,
      status: edit.status,
      pin: edit.pin,
      username: edit.username || null,
    };
    const { error } = edit.employee_id
      ? await supabase.from('employees').update(row).eq('employee_id', edit.employee_id)
      : await supabase.from('employees').insert({ ...row, password_hash: edit.pin || '1234' });
    setBusy(false);
    if (error) return toast(error.message, true);
    toast(edit.employee_id ? 'Employee updated' : 'Employee added');
    setEdit(null);
    reload();
  };

  return (
    <>
      <PageHeader title="Employees" subtitle="Staff who log in to the POS with a PIN">
        <button
          className="btn btn-primary"
          onClick={() => setEdit({ first_name: '', last_name: '', role: 'Cashier', shop: shops.data?.[0]?.name ?? '', status: 'active', pin: '' })}
        >
          <Plus /> Add Employee
        </button>
      </PageHeader>
      <div className="toolbar">
        <input className="search" placeholder="Search employees…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Shop</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Added</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((e: any) => (
                <tr key={e.employee_id}>
                  <td style={{ fontWeight: 500 }}>{fullName(e)}</td>
                  <td>{e.username || '—'}</td>
                  <td>{e.role}</td>
                  <td>{e.shop}</td>
                  <td>{e.contact_info || '—'}</td>
                  <td>
                    <Status value={e.status} />
                  </td>
                  <td className="muted">{dateTime(e.created_at)}</td>
                  <td className="num">
                    <button className="btn btn-ghost" title="Edit" onClick={() => setEdit({ ...e })}>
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
          title={edit.employee_id ? 'Edit Employee' : 'Add Employee'}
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
            <div className="field">
              <label>First Name</label>
              <input value={edit.first_name} onChange={(e) => setEdit({ ...edit, first_name: e.target.value })} />
            </div>
            <div className="field">
              <label>Last Name</label>
              <input value={edit.last_name ?? ''} onChange={(e) => setEdit({ ...edit, last_name: e.target.value })} />
            </div>
            <div className="field">
              <label>Username</label>
              <input value={edit.username ?? ''} onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
            </div>
            <div className="field">
              <label>POS PIN (4–6 digits)</label>
              <input inputMode="numeric" value={edit.pin ?? ''} onChange={(e) => setEdit({ ...edit, pin: e.target.value.replace(/\D/g, '') })} />
            </div>
            <div className="field">
              <label>Role</label>
              <select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                {(roles.data ?? [{ role_name: 'Cashier' }, { role_name: 'Admin' }]).map((r: any) => (
                  <option key={r.role_name}>{r.role_name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Shop</label>
              <select value={edit.shop} onChange={(e) => setEdit({ ...edit, shop: e.target.value })}>
                {edit.shop && !(shops.data ?? []).some((s: any) => s.name === edit.shop) && <option>{edit.shop}</option>}
                {(shops.data ?? []).map((s: any) => (
                  <option key={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Contact (phone or email)</label>
              <input value={edit.contact_info ?? ''} onChange={(e) => setEdit({ ...edit, contact_info: e.target.value })} />
            </div>
            <div className="field">
              <label>Status</label>
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
          <p className="muted small">Only active employees can log in to the POS app.</p>
        </Modal>
      )}
    </>
  );
}

export function AccessLogs() {
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDay(new Date()));
  const [shopId, setShopId] = useState('');
  const refs = useData(async () => {
    const [emps, shops] = await Promise.all([loadEmployees(), loadShops()]);
    return { emps: byKey(emps, 'employee_id'), shops };
  }, []);
  const { data, error, loading } = useData(async () => {
    const { start, end } = dayRange(from, to);
    return fetchAll((a, b) => {
      let q = supabase
        .from('access_logs')
        .select('*')
        .gte('login_time', start)
        .lt('login_time', end)
        .order('login_time', { ascending: false })
        .range(a, b);
      if (shopId) q = q.eq('shop_id', shopId);
      return q;
    });
  }, [from, to, shopId]);
  const shopMap = byKey(refs.data?.shops ?? []);
  const { slice, pager } = usePaged(data ?? []);

  const duration = (a: string, b: string | null) => {
    if (!b) return null;
    const m = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
  };

  return (
    <>
      <PageHeader title="Access Logs" subtitle="When staff logged in and out of the POS">
        <select value={shopId} onChange={(e) => setShopId(e.target.value)} style={{ width: 'auto' }}>
          <option value="">All shops</option>
          {(refs.data?.shops ?? []).map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
      </PageHeader>
      <Loading error={error || refs.error} loading={(loading && !data) || refs.loading} />
      {data && refs.data && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Shop</th>
                <th>Login</th>
                <th>Logout</th>
                <th>Duration</th>
                <th className="num">Sales</th>
                <th className="num">Sales Total</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((l: any) => (
                <tr key={l.id}>
                  <td>{fullName(refs.data!.emps[l.employee_id])}</td>
                  <td>{shopMap[l.shop_id]?.name ?? '—'}</td>
                  <td>{dateTime(l.login_time)}</td>
                  <td>{l.logout_time ? dateTime(l.logout_time) : <span className="badge green">Still logged in</span>}</td>
                  <td>{duration(l.login_time, l.logout_time) ?? '—'}</td>
                  <td className="num">{num(l.sales_count)}</td>
                  <td className="num">{money(l.sales_total)}</td>
                </tr>
              ))}
              {!data.length && (
                <tr>
                  <td colSpan={7} className="empty">
                    No logins in this period.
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
