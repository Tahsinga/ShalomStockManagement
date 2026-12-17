import { useMemo, useState } from 'react';
import { Award, Loader2, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { downloadCsv, dateTime, dateOnly } from '@/lib/format';
import { formatCurrency as money } from '@/lib/periods';
import { toast } from '@/lib/toast';
import { PageHeader, ExportButton, FilterBar, FilterSelect, DataTable, Pager, usePager, ErrorNote, StatCard, StatGrid, Pill, ActivePill } from '@/components/page';
import { CrudPage, PeriodFilter, rangeOf, useShops, useEmployees, personName, shopOptions, useServerPage, friendly, type PeriodValue } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';

const n = (v: any) => Number(v || 0);
const TIERS = ['None', 'Bronze', 'Silver', 'Gold', 'Platinum'];
const STATUS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

/* ------------------------------------------------------------------ */
/* Customers and loyalty                                               */
/* ------------------------------------------------------------------ */

export function Customers() {
  return (
    <CrudPage
      title="Customer Base"
      description="Your registered customers"
      table="customers"
      noun="customer"
      order={{ column: 'full_name' }}
      searchKeys={['full_name', 'contact_number', 'email', 'city']}
      filters={[{ key: 'loyalty_tier', label: 'Tier:', options: [{ value: '', label: 'All' }, ...TIERS.map((t) => ({ value: t, label: t }))] }]}
      defaults={{ loyalty_tier: 'None', loyalty_points: '0' }}
      columns={[
        { key: 'name', header: 'Customer', cell: (c: any) => <span className="font-medium">{c.full_name}</span> },
        { key: 'phone', header: 'Phone', cell: (c: any) => c.contact_number || '—' },
        { key: 'city', header: 'City', cell: (c: any) => c.city || '—' },
        { key: 'tier', header: 'Tier', cell: (c: any) => <TierPill tier={c.loyalty_tier} /> },
        { key: 'points', header: 'Points', align: 'right', cell: (c: any) => n(c.loyalty_points).toLocaleString() },
        { key: 'joined', header: 'Joined', cell: (c: any) => dateOnly(c.join_date) },
      ]}
      fields={[
        { key: 'full_name', label: 'Full name', required: true, full: true },
        { key: 'contact_number', label: 'Phone', type: 'tel' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'address', label: 'Address' },
        { key: 'city', label: 'City' },
        { key: 'loyalty_tier', label: 'Loyalty tier', type: 'select', options: TIERS.map((t) => ({ value: t, label: t })) },
        { key: 'loyalty_points', label: 'Loyalty points', type: 'number', inputMode: 'numeric', step: '1' },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ]}
      toRow={(f, _rows, editing) => ({
        full_name: String(f.full_name).trim(),
        contact_number: f.contact_number || null,
        email: f.email || null,
        address: f.address || null,
        city: f.city || null,
        loyalty_tier: f.loyalty_tier || 'None',
        loyalty_points: Math.max(0, Math.round(n(f.loyalty_points))),
        notes: f.notes || null,
        ...(editing ? {} : { join_date: new Date().toISOString(), total_purchases: 0 }),
      })}
    />
  );
}

function TierPill({ tier }: { tier: string | null }) {
  const t = tier || 'None';
  const tone = ({ Platinum: 'purple', Gold: 'yellow', Silver: 'gray', Bronze: 'orange' } as const)[t as 'Gold'] ?? 'gray';
  return t === 'None' ? <span className="text-muted-foreground">—</span> : <Pill tone={tone}>{t}</Pill>;
}

export function Loyalty() {
  const list = useData(async () => {
    const { data, error } = await supabase.from('customers').select('*').order('loyalty_points', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }, [], ['customers']);
  const [edit, setEdit] = useState<Record<string, { tier: string; points: string }>>({});
  const pager = usePager(list.data ?? []);
  const byTier = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of list.data ?? []) m[c.loyalty_tier || 'None'] = (m[c.loyalty_tier || 'None'] ?? 0) + 1;
    return m;
  }, [list.data]);
  const save = async (c: any) => {
    const e = edit[c.id];
    const { error } = await supabase
      .from('customers')
      .update({ loyalty_tier: e.tier, loyalty_points: Math.max(0, parseInt(e.points || '0', 10) || 0) })
      .eq('id', c.id);
    if (error) return toast.error(friendly(error));
    toast.success(`${c.full_name} updated`);
    const { [c.id]: _, ...rest } = edit;
    setEdit(rest);
    list.reload();
  };
  return (
    <>
      <PageHeader title="Loyalty" description="Customer tiers and points. Add customers on the Customer Base page." />
      <ErrorNote error={list.error} />
      <StatGrid className="lg:grid-cols-5 max-md:grid-cols-2 max-md:gap-3">
        {['Platinum', 'Gold', 'Silver', 'Bronze', 'None'].map((t) => (
          <StatCard key={t} title={t === 'None' ? 'No tier' : t} value={byTier[t] ?? 0} icon={t === 'None' ? Users : Award} />
        ))}
      </StatGrid>
      <DataTable
        loading={list.loading}
        rows={pager.pageRows}
        rowKey={(c: any) => c.id}
        empty="No customers yet."
        columns={[
          { key: 'name', header: 'Customer', cell: (c: any) => <span className="font-medium">{c.full_name}</span> },
          {
            key: 'tier',
            header: 'Tier',
            cell: (c: any) =>
              edit[c.id] ? (
                <select className="h-9 rounded-md border bg-background px-2 text-sm" value={edit[c.id].tier} onChange={(e) => setEdit({ ...edit, [c.id]: { ...edit[c.id], tier: e.target.value } })}>
                  {TIERS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              ) : (
                <TierPill tier={c.loyalty_tier} />
              ),
          },
          {
            key: 'points',
            header: 'Points',
            align: 'right',
            cell: (c: any) =>
              edit[c.id] ? (
                <Input className="w-28 ml-auto max-md:ml-0" inputMode="numeric" value={edit[c.id].points} onChange={(e) => setEdit({ ...edit, [c.id]: { ...edit[c.id], points: e.target.value.replace(/[^0-9]/g, '') } })} />
              ) : (
                n(c.loyalty_points).toLocaleString()
              ),
          },
          { key: 'spent', header: 'Total purchases', align: 'right', cell: (c: any) => money(c.total_purchases) },
          {
            key: 'act',
            header: '',
            align: 'right',
            cell: (c: any) =>
              edit[c.id] ? (
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEdit(({ [c.id]: _, ...rest }) => rest)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => save(c)}>
                    Save
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" className="max-md:w-full" onClick={() => setEdit({ ...edit, [c.id]: { tier: c.loyalty_tier || 'None', points: String(n(c.loyalty_points)) } })}>
                  Change
                </Button>
              ),
          },
        ]}
      />
      {(list.data ?? []).length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Employees                                                           */
/* ------------------------------------------------------------------ */

function useRoles() {
  return useData(async () => {
    const { data, error } = await supabase.from('roles').select('*').order('id');
    if (error) throw error;
    return data ?? [];
  }, [], ['roles', 'role_permissions']);
}

function EmployeesPage({ title, description, where }: { title: string; description: string; where?: (e: any) => boolean }) {
  const shops = useShops();
  const roles = useRoles();
  const roleOpts = (roles.data ?? []).map((r: any) => ({ value: r.role_name, label: r.role_name }));
  const shopOpts = [{ value: '', label: 'No shop' }, ...(shops.data ?? []).map((s: any) => ({ value: s.name, label: s.name }))];
  return (
    <CrudPage
      title={title}
      description={description}
      table="employees"
      idKey="employee_id"
      select="employee_id, first_name, last_name, role, shop, status, contact_info, username, created_at"
      noun="employee"
      order={{ column: 'first_name' }}
      where={where}
      searchKeys={['first_name', 'last_name', 'shop', 'role', 'contact_info']}
      filters={[
        { key: 'shop', label: 'Shop:', options: [{ value: '', label: 'All shops' }, ...(shops.data ?? []).map((s: any) => ({ value: s.name, label: s.name }))] },
        { key: 'status', label: 'Status:', options: [{ value: '', label: 'All' }, ...STATUS] },
      ]}
      defaults={{ status: 'active', role: where ? '' : 'Cashier' }}
      columns={[
        { key: 'name', header: 'Name', cell: (e: any) => <span className="font-medium">{personName(e)}</span> },
        { key: 'role', header: 'Role', cell: (e: any) => e.role || '—' },
        { key: 'shop', header: 'Shop', cell: (e: any) => e.shop || '—' },
        { key: 'contact', header: 'Contact', cell: (e: any) => e.contact_info || '—' },
        { key: 'status', header: 'Status', cell: (e: any) => <ActivePill value={e.status} /> },
      ]}
      fields={[
        { key: 'first_name', label: 'First name', required: true },
        { key: 'last_name', label: 'Last name' },
        { key: 'role', label: 'Role', type: 'select', options: roleOpts, required: true },
        { key: 'shop', label: 'Shop', type: 'select', options: shopOpts },
        { key: 'pin', label: 'Till PIN', inputMode: 'numeric', maxLength: 6, placeholder: '4 to 6 digits', help: 'Used to sign in on the till. When editing, leave it empty to keep the current PIN.' },
        { key: 'contact_info', label: 'Phone or contact', type: 'tel' },
        { key: 'status', label: 'Status', type: 'select', options: STATUS, help: 'Inactive staff cannot sign in on the tills.' },
      ]}
      toRow={async (f, _rows, editing) => {
        const pin = String(f.pin ?? '').trim();
        if (!editing && !pin) throw new Error('Give the employee a till PIN');
        if (pin && !/^\d{4,6}$/.test(pin)) throw new Error('The PIN must be 4 to 6 digits');
        if (pin && (f.status || 'active') === 'active') {
          const { data, error } = await supabase.from('employees').select('employee_id').eq('pin', pin).eq('status', 'active');
          if (error) throw error;
          if ((data ?? []).some((e: any) => e.employee_id !== editing?.employee_id)) throw new Error('Another active employee already has that PIN. Choose a different one.');
        }
        return {
          ...(editing ? {} : { employee_id: crypto.randomUUID() }),
          first_name: String(f.first_name).trim(),
          last_name: String(f.last_name ?? '').trim(),
          role: f.role,
          shop: f.shop || null,
          contact_info: f.contact_info || null,
          status: f.status || 'active',
          ...(pin ? { pin } : {}),
        };
      }}
      deleteWarning={(e: any) => `Delete ${personName(e)}? Their past sales stay, but show no name. Setting them to Inactive is usually better.`}
    />
  );
}

export const Employees = () => <EmployeesPage title="Employees" description="Everyone who uses the tills. Each needs a unique PIN." />;
export const OtherStaff = () => (
  <EmployeesPage title="Other Staff" description="Staff who are not cashiers: managers, admin, IT support" where={(e) => String(e.role ?? '').toLowerCase() !== 'cashier'} />
);

/* ------------------------------------------------------------------ */
/* Access Rights                                                       */
/* ------------------------------------------------------------------ */

const PERMISSIONS: { slug: string; label: string }[] = [
  { slug: 'Dashboard', label: 'Dashboard' },
  { slug: 'POS', label: 'Till (POS)' },
  { slug: 'Products', label: 'Products' },
  { slug: 'Inventory', label: 'Inventory' },
  { slug: 'Reports', label: 'Reports' },
  { slug: 'Users', label: 'Users' },
  { slug: 'Settings', label: 'Settings' },
  { slug: 'Integrations', label: 'Integrations' },
];

export function AccessRights() {
  const roles = useRoles();
  const perms = useData(async () => {
    const { data, error } = await supabase.from('role_permissions').select('*');
    if (error) throw error;
    return data ?? [];
  }, [], ['role_permissions']);
  const employees = useEmployees();
  const [newRole, setNewRole] = useState('');
  const [busy, setBusy] = useState('');
  const has = (roleId: number, slug: string) => (perms.data ?? []).some((p: any) => p.role_id === roleId && p.permission_slug === slug);
  const staffIn = (name: string) => (employees.data ?? []).filter((e: any) => e.role === name).length;

  const toggle = async (roleId: number, slug: string) => {
    setBusy(`${roleId}:${slug}`);
    const { error } = has(roleId, slug)
      ? await supabase.from('role_permissions').delete().eq('role_id', roleId).eq('permission_slug', slug)
      : await supabase.from('role_permissions').insert({ role_id: roleId, permission_slug: slug });
    setBusy('');
    if (error) return toast.error(friendly(error));
    perms.reload();
  };
  const add = async () => {
    const name = newRole.trim();
    if (!name) return;
    if ((roles.data ?? []).some((r: any) => r.role_name.toLowerCase() === name.toLowerCase())) return toast.error('That role already exists');
    const { error } = await supabase.from('roles').insert({ role_name: name, employee_count: 0 });
    if (error) return toast.error(friendly(error));
    setNewRole('');
    toast.success(`Role ${name} added`);
    roles.reload();
  };
  const remove = async (r: any) => {
    if (staffIn(r.role_name)) return toast.error(`${staffIn(r.role_name)} employees have this role. Give them another role first.`);
    if (!confirm(`Delete the role ${r.role_name}?`)) return;
    await supabase.from('role_permissions').delete().eq('role_id', r.id);
    const { error } = await supabase.from('roles').delete().eq('id', r.id);
    if (error) return toast.error(friendly(error));
    roles.reload();
  };

  return (
    <>
      <PageHeader title="Access Rights" description="What each role is allowed to use. Changes save as soon as you tick a box." />
      <ErrorNote error={roles.error || perms.error} />
      <Card className="p-4 mb-6 flex gap-3 max-md:flex-col">
        <Input value={newRole} onChange={(e) => setNewRole(e.target.value)} placeholder="New role name, e.g. Supervisor" className="max-w-xs max-md:max-w-none" onKeyDown={(e) => e.key === 'Enter' && add()} />
        <Button onClick={add}>
          <Plus className="h-4 w-4" /> Add role
        </Button>
      </Card>
      {roles.loading || perms.loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(roles.data ?? []).map((r: any) => (
            <Card key={r.id} className="p-5">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="font-semibold flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-primary" /> {r.role_name}
                  </h3>
                  <p className="text-xs text-muted-foreground">{staffIn(r.role_name)} employees</p>
                </div>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label="Delete role" onClick={() => remove(r)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {PERMISSIONS.map((p) => (
                  <label key={p.slug} className="flex items-center gap-2 text-sm cursor-pointer min-h-[32px]">
                    <Checkbox checked={has(r.id, p.slug)} disabled={busy === `${r.id}:${p.slug}`} onCheckedChange={() => toggle(r.id, p.slug)} />
                    {p.label}
                  </label>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Staff Commissions                                                   */
/* ------------------------------------------------------------------ */

export function StaffCommissions() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-month' });
  const employees = useEmployees();
  const { from, to } = rangeOf(period);
  const rates = useData(async () => {
    const { data, error } = await supabase.from('staff_commissions').select('*');
    if (error) throw error;
    return data ?? [];
  }, [], ['staff_commissions']);
  const sales = useData(async () => {
    const { data, error } = await supabase.rpc('report_sales', { p_from: from.toISOString(), p_to: to.toISOString(), p_shop: null });
    if (error) throw error;
    return ((data as any)?.employees ?? []) as { employee_id: string; receipts: number; total: number }[];
  }, [from.getTime(), to.getTime()], ['transaction_receipts']);
  const [draft, setDraft] = useState<Record<string, string>>({});

  const rows = useMemo(() => {
    const rate = new Map((rates.data ?? []).map((r: any) => [r.employee_id, n(r.rate)]));
    const sold = new Map((sales.data ?? []).map((s) => [s.employee_id, s]));
    return (employees.data ?? [])
      .filter((e: any) => e.status === 'active' || sold.has(e.employee_id))
      .map((e: any) => {
        const s = sold.get(e.employee_id);
        const r = rate.get(e.employee_id) ?? 0;
        return { ...e, rate: r, receipts: n(s?.receipts), total: n(s?.total), commission: (n(s?.total) * r) / 100 };
      })
      .sort((a: any, b: any) => b.total - a.total);
  }, [employees.data, rates.data, sales.data]);
  const pager = usePager(rows, 20);
  const totalCommission = rows.reduce((s, r: any) => s + r.commission, 0);

  const saveRate = async (id: string) => {
    const v = Number(draft[id]);
    if (!Number.isFinite(v) || v < 0 || v > 100) return toast.error('The rate must be between 0 and 100');
    const { error } = await supabase.from('staff_commissions').upsert({ employee_id: id, rate: v, updated_at: new Date().toISOString() });
    if (error) return toast.error(friendly(error));
    const { [id]: _, ...rest } = draft;
    setDraft(rest);
    rates.reload();
  };

  return (
    <>
      <PageHeader
        title="Staff Commissions"
        description="Set a percentage for each employee; the commission is that share of the sales they rang up"
        actions={<ExportButton onClick={() => downloadCsv('staff_commissions.csv', rows.map((r: any) => ({ Employee: personName(r), Shop: r.shop, Receipts: r.receipts, Sales: r.total.toFixed(2), 'Rate %': r.rate, Commission: r.commission.toFixed(2) })))} />}
      />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
      </FilterBar>
      <ErrorNote error={employees.error || rates.error || sales.error} />
      <StatGrid className="lg:grid-cols-2 max-md:grid-cols-2 max-md:gap-3">
        <StatCard title="Sales in period" value={money(rows.reduce((s, r: any) => s + r.total, 0))} />
        <StatCard title="Commission due" value={money(totalCommission)} />
      </StatGrid>
      <DataTable
        loading={employees.loading || sales.loading}
        rows={pager.pageRows}
        rowKey={(r: any) => r.employee_id}
        columns={[
          { key: 'name', header: 'Employee', cell: (r: any) => <span className="font-medium">{personName(r)}</span> },
          { key: 'shop', header: 'Shop', cell: (r: any) => r.shop || '—' },
          { key: 'receipts', header: 'Receipts', align: 'right', cell: (r: any) => r.receipts },
          { key: 'sales', header: 'Sales', align: 'right', cell: (r: any) => money(r.total) },
          {
            key: 'rate',
            header: 'Rate %',
            align: 'right',
            cell: (r: any) =>
              draft[r.employee_id] !== undefined ? (
                <div className="flex justify-end gap-2">
                  <Input className="w-20" inputMode="decimal" value={draft[r.employee_id]} onChange={(e) => setDraft({ ...draft, [r.employee_id]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveRate(r.employee_id)} />
                  <Button size="sm" onClick={() => saveRate(r.employee_id)}>
                    Save
                  </Button>
                </div>
              ) : (
                <button className="underline decoration-dotted min-h-[32px]" onClick={() => setDraft({ ...draft, [r.employee_id]: String(r.rate) })}>
                  {r.rate}%
                </button>
              ),
          },
          { key: 'comm', header: 'Commission', align: 'right', cell: (r: any) => <span className="font-semibold">{money(r.commission)}</span> },
        ]}
      />
      {rows.length > 0 && <Pager {...pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Access Logs                                                         */
/* ------------------------------------------------------------------ */

function duration(a: string, b: string | null) {
  if (!b) return null;
  const m = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
  if (m < 0) return null;
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export function AccessLogs() {
  const [period, setPeriod] = useState<PeriodValue>({ period: 'this-week' });
  const [shop, setShop] = useState('');
  const [emp, setEmp] = useState('');
  const shops = useShops();
  const employees = useEmployees();
  const { from, to } = rangeOf(period);
  const list = useServerPage(
    (a, b) => {
      let q = supabase.from('access_logs').select('*', { count: 'exact' }).gte('login_time', from.toISOString()).lte('login_time', to.toISOString()).order('login_time', { ascending: false }).range(a, b);
      if (shop) q = q.eq('shop_id', shop);
      if (emp) q = q.eq('employee_id', emp);
      return q;
    },
    [from.getTime(), to.getTime(), shop, emp],
    ['access_logs'],
  );
  const empName = (id: string) => personName((employees.data ?? []).find((e: any) => e.employee_id === id));
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';
  return (
    <>
      <PageHeader title="Access Logs" description={`Till sign-ins and sign-outs (${list.count.toLocaleString()})`} />
      <FilterBar>
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
        <FilterSelect label="Employee:" value={emp} onChange={setEmp} options={[{ value: '', label: 'Everyone' }, ...(employees.data ?? []).map((e: any) => ({ value: e.employee_id, label: personName(e) }))]} />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(r: any) => r.id}
        empty="No sign-ins in this period."
        columns={[
          { key: 'emp', header: 'Employee', cell: (r: any) => <span className="font-medium">{empName(r.employee_id)}</span> },
          { key: 'shop', header: 'Shop', cell: (r: any) => shopName(r.shop_id) },
          { key: 'in', header: 'Signed in', cell: (r: any) => dateTime(r.login_time) },
          { key: 'out', header: 'Signed out', cell: (r: any) => (r.logout_time ? dateTime(r.logout_time) : <Pill tone="green">Still signed in</Pill>) },
          { key: 'len', header: 'Duration', align: 'right', cell: (r: any) => duration(r.login_time, r.logout_time) ?? '—' },
        ]}
      />
      {list.count > 0 && <Pager {...list.pager} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Cashier Messages                                                    */
/* ------------------------------------------------------------------ */

const MSG_TONE: Record<string, 'red' | 'orange' | 'green'> = { New: 'red', Acknowledged: 'orange', Resolved: 'green' };

export function CashierMessages() {
  const [status, setStatus] = useState('');
  const [shop, setShop] = useState('');
  const shops = useShops();
  const list = useServerPage(
    (a, b) => {
      let q = supabase.from('cashier_messages').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(a, b);
      if (status) q = q.eq('status', status);
      if (shop) q = q.eq('shop_id', shop);
      return q;
    },
    [status, shop],
    ['cashier_messages'],
  );
  const setMsg = async (m: any, s: string) => {
    const { error } = await supabase.from('cashier_messages').update({ status: s }).eq('id', m.id);
    if (error) return toast.error(friendly(error));
    toast.success(`Marked as ${s}`);
    list.reload();
  };
  const shopName = (id: string) => shops.data?.find((s: any) => s.id === id)?.name ?? '—';
  return (
    <>
      <PageHeader title="Cashier Messages" description="Messages sent from the tills" />
      <FilterBar>
        <FilterSelect label="Status:" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, ...Object.keys(MSG_TONE).map((s) => ({ value: s, label: s }))]} />
        <FilterSelect label="Shop:" value={shop} onChange={setShop} options={shopOptions(shops.data)} />
      </FilterBar>
      <ErrorNote error={list.error} />
      <DataTable
        loading={list.loading}
        rows={list.rows}
        rowKey={(m: any) => m.id}
        empty="No messages."
        columns={[
          { key: 'date', header: 'Sent', cell: (m: any) => dateTime(m.created_at) },
          { key: 'from', header: 'From', cell: (m: any) => <span className="font-medium">{m.employee_name || '—'}</span> },
          { key: 'shop', header: 'Shop', cell: (m: any) => shopName(m.shop_id) },
          { key: 'cat', header: 'Category', cell: (m: any) => m.category || '—' },
          { key: 'msg', header: 'Message', cell: (m: any) => <span className="whitespace-pre-wrap">{m.message_text}</span> },
          { key: 'status', header: 'Status', cell: (m: any) => <Pill tone={MSG_TONE[m.status] ?? 'gray'}>{m.status}</Pill> },
          {
            key: 'act',
            header: '',
            align: 'right',
            cell: (m: any) => (
              <div className="flex justify-end gap-2 max-md:justify-stretch">
                {m.status === 'New' && (
                  <Button size="sm" variant="outline" className="max-md:flex-1" onClick={() => setMsg(m, 'Acknowledged')}>
                    Acknowledge
                  </Button>
                )}
                {m.status !== 'Resolved' && (
                  <Button size="sm" className="max-md:flex-1" onClick={() => setMsg(m, 'Resolved')}>
                    Resolve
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
