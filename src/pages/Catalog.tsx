import { CrudPage } from '@/components/kit';
import { ActivePill } from '@/components/page';
import { formatCurrency as money } from '@/lib/periods';

const STATUS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export function Modifiers() {
  return (
    <CrudPage
      title="Modifiers"
      description="Extras or choices for a product, such as sizes or flavours"
      table="product_modifiers"
      noun="modifier"
      order={{ column: 'name' }}
      searchKeys={['name', 'options']}
      defaults={{ status: 'active', price_change: '0' }}
      columns={[
        { key: 'name', header: 'Modifier', cell: (m: any) => m.name },
        { key: 'options', header: 'Options', cell: (m: any) => m.options || '—' },
        { key: 'price', header: 'Price change', align: 'right', cell: (m: any) => (Number(m.price_change) > 0 ? '+' : '') + money(m.price_change) },
        { key: 'status', header: 'Status', cell: (m: any) => <ActivePill value={m.status} /> },
      ]}
      fields={[
        { key: 'name', label: 'Name', required: true, full: true, placeholder: 'e.g. Size' },
        { key: 'options', label: 'Options', full: true, placeholder: 'e.g. Small, Medium, Large', help: 'Separate the options with commas.' },
        { key: 'price_change', label: 'Price change ($)', type: 'number', step: '0.01', help: 'Added to the product price. Use a minus for a reduction.' },
        { key: 'status', label: 'Status', type: 'select', options: STATUS },
      ]}
      toRow={(f) => ({ name: String(f.name).trim(), options: f.options?.trim() || null, price_change: Number(f.price_change || 0), status: f.status || 'active' })}
    />
  );
}

export function Measurements() {
  return (
    <CrudPage
      title="Measurements"
      description="Units products are counted or sold in"
      table="measurements"
      noun="measurement"
      order={{ column: 'name' }}
      searchKeys={['name', 'abbreviation']}
      columns={[
        { key: 'name', header: 'Name', cell: (m: any) => m.name },
        { key: 'abbr', header: 'Short form', cell: (m: any) => m.abbreviation || '—' },
        { key: 'desc', header: 'Description', cell: (m: any) => m.description || '—' },
      ]}
      fields={[
        { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Kilogram' },
        { key: 'abbreviation', label: 'Short form', placeholder: 'e.g. kg' },
        { key: 'description', label: 'Description', type: 'textarea' },
      ]}
      toRow={(f) => ({ name: String(f.name).trim(), abbreviation: f.abbreviation?.trim() || null, description: f.description?.trim() || null })}
    />
  );
}

export function ClassificationCodes() {
  return (
    <CrudPage
      title="Classification Codes"
      description="Codes that group products, for example for tax returns"
      table="product_classification_codes"
      noun="code"
      order={{ column: 'classification_code' }}
      searchKeys={['classification_code', 'description']}
      columns={[
        { key: 'code', header: 'Code', cell: (c: any) => <span className="font-medium">{c.classification_code}</span> },
        { key: 'desc', header: 'Description', cell: (c: any) => c.description || '—' },
      ]}
      fields={[
        { key: 'classification_code', label: 'Code', required: true, placeholder: 'e.g. BEV-004' },
        { key: 'description', label: 'Description', full: true },
      ]}
      toRow={(f) => ({ classification_code: String(f.classification_code).trim().toUpperCase(), description: f.description?.trim() || null })}
    />
  );
}
