import { supabase, fetchAll } from './supabase';
import { dayRange } from './format';

export async function loadShops() {
  const { data, error } = await supabase.from('shops').select('*').order('name');
  if (error) throw error;
  return data ?? [];
}

export async function loadEmployees() {
  const { data, error } = await supabase.from('employees').select('*').order('first_name');
  if (error) throw error;
  return data ?? [];
}

export async function loadProducts() {
  return fetchAll((a, b) => supabase.from('products').select('*').order('name').order('id').range(a, b), 50000, 2);
}

export const byKey = <T extends Record<string, any>>(rows: T[], key = 'id') =>
  Object.fromEntries(rows.map((r) => [r[key], r])) as Record<string, T>;

/** Receipts (one per payment of a sale) in a local date range, optionally for one shop. */
export async function loadReceipts(from: string, to: string, shopId?: string) {
  const { start, end } = dayRange(from, to);
  return fetchAll((a, b) => {
    let q = supabase
      .from('transaction_receipts')
      .select('*')
      .gte('date_time', start)
      .lt('date_time', end)
      .order('date_time', { ascending: false })
      .range(a, b);
    if (shopId) q = q.eq('shop_id', shopId);
    return q;
  });
}

/** Line items for the given sales, read in batches so the URL stays short. */
export async function loadSaleItems(saleIds: string[]) {
  const ids = [...new Set(saleIds.filter(Boolean))];
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const rows = await fetchAll((a, b) => supabase.from('sale_items').select('*').in('sale_id', chunk).range(a, b));
    out.push(...rows);
  }
  return out;
}
