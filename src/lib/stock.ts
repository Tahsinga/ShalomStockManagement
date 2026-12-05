import { supabase } from './supabase';

/**
 * Moves stock for one product in one shop, the same way the live admin site does:
 * a compare-and-set update on product_shop_stock (retried if the number changed
 * meanwhile), a row in inventory_history, then the database recalculates the
 * product's total stock.
 */
export async function moveShopStock(
  productId: string,
  shopId: string,
  change: number,
  type: string,
  ref: string,
) {
  let done = false;
  let lastSeen = 0;
  for (let attempt = 1; attempt <= 5 && !done; attempt++) {
    const { data: row, error } = await supabase
      .from('product_shop_stock')
      .select('in_stock')
      .eq('product_id', productId)
      .eq('shop_id', shopId)
      .maybeSingle();
    if (error) throw error;

    if (!row) {
      const { error: insErr } = await supabase
        .from('product_shop_stock')
        .insert({ product_id: productId, shop_id: shopId, in_stock: change, updated_at: new Date().toISOString() });
      if (!insErr) {
        done = true;
        break;
      }
      // Someone else created the row at the same moment: loop and update it instead.
      continue;
    }

    const current = Number(row.in_stock ?? 0);
    lastSeen = current;
    const { data: updated, error: upErr } = await supabase
      .from('product_shop_stock')
      .update({ in_stock: current + change, updated_at: new Date().toISOString() })
      .eq('product_id', productId)
      .eq('shop_id', shopId)
      .eq('in_stock', current)
      .select('id');
    if (upErr) throw upErr;
    if (updated && updated.length > 0) done = true;
    else await new Promise((r) => setTimeout(r, 40 * attempt));
  }
  if (!done) {
    throw new Error(`Stock kept changing while it was being updated (last value seen: ${lastSeen}). Please retry.`);
  }

  const { error: histErr } = await supabase.from('inventory_history').insert({
    transaction_date: new Date().toISOString(),
    product_id: productId,
    shop_id: shopId,
    transaction_type: type,
    transaction_ref: ref,
    additions: change > 0 ? change : 0,
    deductions: change < 0 ? Math.abs(change) : 0,
  });
  if (histErr) console.error('Failed to log inventory history', histErr);

  const { error: rpcErr } = await supabase.rpc('recalculate_product_stock', { p_product_id: productId });
  if (rpcErr) console.error('Total stock recalculation failed', rpcErr);
}
