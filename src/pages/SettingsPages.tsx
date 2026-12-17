import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Boxes, Check, CreditCard, Loader2, MessageSquare, Package, Percent, Printer, Smartphone, Store, Tag, Users, Wifi } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/useData';
import { toast } from '@/lib/toast';
import { PageHeader, ActivePill, Pill } from '@/components/page';
import { CrudPage, useShops, friendly } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label, Textarea } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';

const STATUS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];
const n = (v: any) => Number(v || 0);

/* ------------------------------------------------------------------ */
/* Features                                                            */
/* ------------------------------------------------------------------ */

const FEATURES = [
  { icon: Smartphone, title: 'Till app', text: 'Android tills sell, print receipts and keep working without internet; sales upload when the connection returns.', to: '/reports/receipts' },
  { icon: Package, title: 'Products and prices', text: 'One product list for every shop, with a price per shop if needed, categories and pictures.', to: '/products/list' },
  { icon: Boxes, title: 'Stock', text: 'Goods received, transfers between shops, returns, adjustments, counts and productions. Every movement is recorded.', to: '/inventory/available' },
  { icon: Tag, title: 'Promotions', text: 'Discount and pricing plans that the tills apply by themselves, and bulk price changes.', to: '/promotions/discounts' },
  { icon: BarChart3, title: 'Reports', text: 'Sales by day, product, category, payment and shift, plus profit and stock value.', to: '/reports/sales-summary' },
  { icon: Users, title: 'Staff', text: 'Employees with till PINs, roles and access rights, sign-in logs and commissions.', to: '/users/employees' },
  { icon: MessageSquare, title: 'Cashier messages', text: 'Cashiers report problems from the till; you see and resolve them here.', to: '/messages/cashier' },
  { icon: Wifi, title: 'Live updates', text: 'Pages refresh by themselves when a till makes a sale or stock changes.', to: '/dashboard' },
];

export function Features() {
  return (
    <>
      <PageHeader title="Features" description="What the Shalom system does, and where to find it" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {FEATURES.map((f) => (
          <Link key={f.title} to={f.to}>
            <Card className="p-5 h-full hover:border-primary transition-colors">
              <f.icon className="h-6 w-6 text-primary mb-3" />
              <h3 className="font-semibold mb-1">{f.title}</h3>
              <p className="text-sm text-muted-foreground">{f.text}</p>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Taxes and Charges                                                   */
/* ------------------------------------------------------------------ */

export function TaxSettings() {
  return (
    <CrudPage
      title="Taxes"
      description="Tax rates used in the Taxes report"
      table="taxes"
      noun="tax"
      order={{ column: 'name' }}
      defaults={{ type: 'Included', status: 'active' }}
      columns={[
        { key: 'name', header: 'Tax', cell: (t: any) => <span className="font-medium">{t.name}</span> },
        { key: 'rate', header: 'Rate', align: 'right', cell: (t: any) => `${n(t.rate)}%` },
        { key: 'type', header: 'In the price?', cell: (t: any) => (t.type === 'Included' ? 'Included' : 'Added on top') },
        { key: 'desc', header: 'Description', cell: (t: any) => t.description || '—' },
        { key: 'status', header: 'Status', cell: (t: any) => <ActivePill value={t.status} /> },
      ]}
      fields={[
        { key: 'name', label: 'Name', required: true, placeholder: 'e.g. VAT' },
        { key: 'rate', label: 'Rate (%)', type: 'number', step: '0.01', required: true },
        { key: 'type', label: 'In the price?', type: 'select', options: [{ value: 'Included', label: 'Included in the price' }, { value: 'Excluded', label: 'Added on top' }] },
        { key: 'status', label: 'Status', type: 'select', options: STATUS },
        { key: 'description', label: 'Description', type: 'textarea' },
      ]}
      toRow={(f) => {
        const rate = Number(f.rate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new Error('The rate must be between 0 and 100');
        return { name: String(f.name).trim(), rate, type: f.type || 'Included', status: f.status || 'active', description: f.description || '', updated_at: new Date().toISOString() };
      }}
    />
  );
}

export function ChargeSettings() {
  return (
    <CrudPage
      title="Charges"
      description="Extra charges such as delivery or packaging, used in the Charges report"
      table="charges"
      noun="charge"
      order={{ column: 'name' }}
      defaults={{ type: 'Fixed', status: 'active' }}
      columns={[
        { key: 'name', header: 'Charge', cell: (c: any) => <span className="font-medium">{c.name}</span> },
        { key: 'value', header: 'Amount', align: 'right', cell: (c: any) => (c.type === 'Percentage' ? `${n(c.value)}%` : `$${n(c.value).toFixed(2)}`) },
        { key: 'type', header: 'Type', cell: (c: any) => c.type },
        { key: 'desc', header: 'Description', cell: (c: any) => c.description || '—' },
        { key: 'status', header: 'Status', cell: (c: any) => <ActivePill value={c.status} /> },
      ]}
      fields={[
        { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Delivery fee' },
        { key: 'type', label: 'Type', type: 'select', options: [{ value: 'Fixed', label: 'Fixed amount ($)' }, { value: 'Percentage', label: 'Percentage (%)' }] },
        { key: 'value', label: 'Amount', type: 'number', step: '0.01', required: true },
        { key: 'status', label: 'Status', type: 'select', options: STATUS },
        { key: 'description', label: 'Description', type: 'textarea' },
      ]}
      toRow={(f) => {
        const value = Number(f.value);
        if (!Number.isFinite(value) || value < 0) throw new Error('Enter an amount of 0 or more');
        return { name: String(f.name).trim(), value, type: f.type || 'Fixed', status: f.status || 'active', description: f.description || '', updated_at: new Date().toISOString() };
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Design Receipt                                                      */
/* ------------------------------------------------------------------ */

export function DesignReceipt() {
  const shops = useShops();
  const [shop, setShop] = useState('');
  const designs = useData(async () => {
    const { data, error } = await supabase.from('receipt_designs').select('*');
    if (error) throw error;
    return data ?? [];
  }, [], ['receipt_designs']);
  const existing = (designs.data ?? []).find((d: any) => (d.shop_id ?? '') === shop);
  const fallback = (designs.data ?? []).find((d: any) => !d.shop_id);
  const [form, setForm] = useState({ header: '', footer: '', receipt_size: '58mm' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = existing ?? fallback;
    setForm({ header: d?.header ?? '', footer: d?.footer ?? '', receipt_size: d?.receipt_size ?? '58mm' });
  }, [shop, designs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    const row = { ...form, shop_id: shop || null, updated_at: new Date().toISOString() };
    const { error } = existing ? await supabase.from('receipt_designs').update(row).eq('id', existing.id) : await supabase.from('receipt_designs').insert(row);
    setBusy(false);
    if (error) return toast.error(friendly(error));
    toast.success('Receipt saved. Tills use it from their next update.');
    designs.reload();
  };
  const removeOwn = async () => {
    if (!existing || !shop || !confirm('Remove this shop\'s own receipt? It will use the default receipt again.')) return;
    const { error } = await supabase.from('receipt_designs').delete().eq('id', existing.id);
    if (error) return toast.error(friendly(error));
    designs.reload();
  };
  const wide = form.receipt_size === '80mm';

  return (
    <>
      <PageHeader title="Design Receipt" description="The text at the top and bottom of printed receipts" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 space-y-4">
          <div className="space-y-2">
            <Label>Shop</Label>
            <SimpleSelect value={shop} onChange={setShop} options={[{ value: '', label: 'Default (every shop)' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))]} />
            {shop && !existing && <p className="text-xs text-muted-foreground">This shop uses the default receipt. Saving gives it its own.</p>}
          </div>
          <div className="space-y-2">
            <Label>Paper width</Label>
            <SimpleSelect value={form.receipt_size} onChange={(v) => setForm({ ...form, receipt_size: v || '58mm' })} options={[{ value: '58mm', label: '58 mm (small)' }, { value: '80mm', label: '80 mm (wide)' }]} />
          </div>
          <div className="space-y-2">
            <Label>Header</Label>
            <Textarea rows={5} value={form.header} onChange={(e) => setForm({ ...form, header: e.target.value })} placeholder={'Shop name\nAddress\nPhone'} />
          </div>
          <div className="space-y-2">
            <Label>Footer</Label>
            <Textarea rows={3} value={form.footer} onChange={(e) => setForm({ ...form, footer: e.target.value })} placeholder="Thank you for shopping with us!" />
          </div>
          <div className="flex gap-2 justify-end max-md:flex-col">
            {shop && existing && (
              <Button variant="outline" onClick={removeOwn}>
                Use the default instead
              </Button>
            )}
            <Button onClick={save} disabled={busy || designs.loading}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save receipt
            </Button>
          </div>
        </Card>
        <div className="flex justify-center">
          <div className={`bg-white text-black shadow-md border font-mono text-xs p-4 ${wide ? 'w-[340px]' : 'w-[250px]'} h-fit`}>
            <div className="text-center whitespace-pre-wrap font-bold">{form.header || 'Header'}</div>
            <div className="border-t border-dashed border-black my-2" />
            <div className="flex justify-between">
              <span>Bread x2</span>
              <span>2.00</span>
            </div>
            <div className="flex justify-between">
              <span>Milk 1L x1</span>
              <span>1.20</span>
            </div>
            <div className="border-t border-dashed border-black my-2" />
            <div className="flex justify-between font-bold">
              <span>TOTAL</span>
              <span>3.20</span>
            </div>
            <div className="flex justify-between">
              <span>USD Cash</span>
              <span>5.00</span>
            </div>
            <div className="flex justify-between">
              <span>Change</span>
              <span>1.80</span>
            </div>
            <div className="border-t border-dashed border-black my-2" />
            <div className="text-center whitespace-pre-wrap">{form.footer || 'Footer'}</div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Payment Types and Currency                                          */
/* ------------------------------------------------------------------ */

export function PaymentTypes() {
  return (
    <CrudPage
      title="Payment Types"
      description="The ways customers can pay on the tills. Only active ones show on the till."
      table="payment_methods"
      noun="payment type"
      order={{ column: 'created_at' }}
      defaults={{ status: 'active', category: 'Cash' }}
      columns={[
        { key: 'name', header: 'Payment type', cell: (p: any) => <span className="font-medium">{p.payment_type_name}</span> },
        { key: 'cat', header: 'Category', cell: (p: any) => p.category || '—' },
        { key: 'status', header: 'Status', cell: (p: any) => <ActivePill value={p.status} /> },
      ]}
      fields={[
        { key: 'payment_type_name', label: 'Name', required: true, placeholder: 'e.g. InnBucks' },
        { key: 'category', label: 'Category', type: 'select', options: ['Cash', 'Card Payment', 'Mobile Money', 'Bank Transfer', 'Other'].map((c) => ({ value: c, label: c })) },
        { key: 'status', label: 'Status', type: 'select', options: STATUS },
      ]}
      toRow={(f) => ({ payment_type_name: String(f.payment_type_name).trim(), category: f.category || 'Other', status: f.status || 'active' })}
      deleteWarning={(p: any) => `Delete ${p.payment_type_name}? Past sales keep the name. Setting it to Inactive hides it from the tills without deleting it.`}
    />
  );
}

export function Currencies() {
  return (
    <CrudPage
      title="Currency"
      description="Currencies and their rate against the base currency"
      table="currencies"
      noun="currency"
      order={{ column: 'code' }}
      defaults={{ is_active: true, is_base_currency: false, exchange_rate: '1' }}
      columns={[
        { key: 'code', header: 'Code', cell: (c: any) => <span className="font-medium">{c.code}</span> },
        { key: 'name', header: 'Name', cell: (c: any) => c.name },
        { key: 'sym', header: 'Symbol', cell: (c: any) => c.symbol },
        { key: 'rate', header: 'Rate (per 1 base)', align: 'right', cell: (c: any) => n(c.exchange_rate) },
        { key: 'base', header: '', cell: (c: any) => (c.is_base_currency ? <Pill tone="purple">Base</Pill> : null) },
        { key: 'status', header: 'Status', cell: (c: any) => <ActivePill value={c.is_active} /> },
      ]}
      fields={[
        { key: 'code', label: 'Code', required: true, placeholder: 'e.g. ZiG' },
        { key: 'name', label: 'Name', required: true },
        { key: 'symbol', label: 'Symbol', placeholder: 'e.g. Z$' },
        { key: 'exchange_rate', label: 'Rate (how many for 1 base)', type: 'number', step: '0.0001', required: true },
        { key: 'is_base_currency', label: 'Base currency', type: 'switch' },
        { key: 'is_active', label: 'Active', type: 'switch' },
      ]}
      toRow={(f) => {
        const rate = Number(f.exchange_rate);
        if (!(rate > 0)) throw new Error('The rate must be above 0');
        return {
          code: String(f.code).trim(),
          name: String(f.name).trim(),
          symbol: f.symbol || '',
          exchange_rate: f.is_base_currency ? 1 : rate,
          is_base_currency: !!f.is_base_currency,
          is_active: !!f.is_active || !!f.is_base_currency,
          updated_at: new Date().toISOString(),
        };
      }}
      afterSave={async (row) => {
        // Only one base currency.
        if (row.is_base_currency) await supabase.from('currencies').update({ is_base_currency: false }).neq('code', row.code).eq('is_base_currency', true);
      }}
      canDelete={(c: any) => !c.is_base_currency}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Addon Apps                                                          */
/* ------------------------------------------------------------------ */

const ADDONS = [
  { icon: Smartphone, name: 'Shalom POS (Android till)', state: 'Installed', text: 'The till app on your shop tablets and phones.' },
  { icon: Printer, name: 'Bluetooth receipt printers', state: 'Installed', text: '58 mm and 80 mm printers, set up on each till.' },
  { icon: Store, name: 'Admin website', state: 'Installed', text: 'This website, on computers and phones.' },
  { icon: CreditCard, name: 'Card and mobile money terminals', state: 'Not connected', text: 'Payments are entered on the till by type; terminals are not linked directly.' },
  { icon: Percent, name: 'Fiscal device (ZIMRA)', state: 'Not connected', text: 'Ask support if your shops need fiscalised receipts.' },
];

export function AddonApps() {
  return (
    <>
      <PageHeader title="Addon Apps" description="Apps and devices that work with Shalom" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ADDONS.map((a) => (
          <Card key={a.name} className="p-5">
            <div className="flex items-start justify-between mb-3">
              <a.icon className="h-6 w-6 text-primary" />
              <Pill tone={a.state === 'Installed' ? 'green' : 'gray'}>
                {a.state === 'Installed' && <Check className="h-3 w-3 mr-1" />}
                {a.state}
              </Pill>
            </div>
            <h3 className="font-semibold mb-1">{a.name}</h3>
            <p className="text-sm text-muted-foreground">{a.text}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Shops                                                               */
/* ------------------------------------------------------------------ */

export function Shops() {
  return (
    <CrudPage
      title="Shops"
      description="Your shops and the tills in each"
      table="shops"
      select="*, pos_text:pos_ids"
      noun="shop"
      order={{ column: 'name' }}
      searchKeys={['name', 'address']}
      defaults={{ status: 'active' }}
      columns={[
        { key: 'name', header: 'Shop', cell: (s: any) => <span className="font-medium">{s.name}</span> },
        { key: 'addr', header: 'Address', cell: (s: any) => s.address || '—' },
        { key: 'tills', header: 'Tills', cell: (s: any) => (Array.isArray(s.pos_ids) && s.pos_ids.length ? s.pos_ids.join(', ') : '—') },
        { key: 'staff', header: 'Staff', align: 'right', cell: (s: any) => s.employee_count ?? 0 },
        { key: 'status', header: 'Status', cell: (s: any) => <ActivePill value={s.status} /> },
      ]}
      fields={[
        { key: 'name', label: 'Shop name', required: true, full: true },
        { key: 'address', label: 'Address', full: true },
        { key: 'geo_location', label: 'Map location', placeholder: 'e.g. -20.07, 30.83' },
        { key: 'pos_text', label: 'Till numbers', placeholder: 'e.g. POS-001, POS-002', help: 'Separate with commas.' },
        { key: 'status', label: 'Status', type: 'select', options: STATUS },
      ]}
      toRow={(f, rows, editing) => {
        const name = String(f.name).trim().toUpperCase();
        if (rows.some((r: any) => r.name.toUpperCase() === name && r.id !== editing?.id)) throw new Error('A shop with that name already exists');
        // pos_text arrives as the saved list and becomes text once edited.
        const pos = (Array.isArray(f.pos_text) ? f.pos_text : String(f.pos_text ?? '').split(','))
          .map((x: any) => String(x).trim())
          .filter(Boolean);
        return { name, address: f.address || null, geo_location: f.geo_location || null, status: f.status || 'active', pos_ids: pos, pos_count: pos.length };
      }}
      afterSave={async (row, editing) => {
        // Staff are linked to their shop by name: keep them with the shop when it is renamed.
        if (editing && editing.name !== row.name) {
          const { error } = await supabase.from('employees').update({ shop: row.name }).eq('shop', editing.name);
          if (error) toast.error(`Shop renamed, but staff were not moved: ${error.message}`);
        }
      }}
      canDelete={false}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Contact Support and About                                           */
/* ------------------------------------------------------------------ */

export function ContactSupport() {
  return (
    <>
      <PageHeader title="Contact Support" description="Help with the tills or this website" />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-6">
          <h3 className="font-semibold mb-2">Before you call</h3>
          <ul className="text-sm text-muted-foreground space-y-2 list-disc pl-5">
            <li>Write down the shop, the till number (for example POS-001) and the time it happened.</li>
            <li>A till that is offline keeps selling; its sales upload when the internet returns.</li>
            <li>If a cashier cannot sign in, check on the Employees page that they are Active and have a PIN.</li>
            <li>Cashiers can send a message from the till. It appears on the Cashier Messages page.</li>
          </ul>
        </Card>
        <Card className="p-6">
          <h3 className="font-semibold mb-2">Reach the developer</h3>
          <p className="text-sm text-muted-foreground">Contact the person who set up your Shalom system, using the phone number or email they gave you. Tell them what you were doing and what you saw on the screen; a photo of the screen helps.</p>
        </Card>
      </div>
    </>
  );
}

export function About() {
  return (
    <>
      <PageHeader title="About" description="Shalom stock management and point of sale" />
      <Card className="p-6 max-w-2xl space-y-3 text-sm">
        <p>
          <span className="font-semibold">Shalom</span> runs the tills in your shops and keeps stock, prices, staff and sales in one place.
        </p>
        <p className="text-muted-foreground">The tills, this website and the database run on your own server. Sales from every shop appear here within seconds.</p>
        <p className="text-muted-foreground">Website build: {import.meta.env.MODE === 'production' ? 'live' : 'test'}.</p>
      </Card>
    </>
  );
}

/** Settings → Taxes holds both lists, as the menu has one entry for them. */
export function TaxesAndCharges() {
  return (
    <Tabs defaultValue="taxes">
      <TabsList className="mb-4">
        <TabsTrigger value="taxes">Taxes</TabsTrigger>
        <TabsTrigger value="charges">Charges</TabsTrigger>
      </TabsList>
      <TabsContent value="taxes">
        <TaxSettings />
      </TabsContent>
      <TabsContent value="charges">
        <ChargeSettings />
      </TabsContent>
    </Tabs>
  );
}
