import { useEffect, useMemo, useState } from 'react';
import { Plus, Eye, SquarePen, Trash2, Loader2, RefreshCw, Search } from 'lucide-react';
import { supabase, fetchAll, selfHosted } from '@/lib/supabase';
import { loadProducts, loadShops } from '@/lib/data';
import { useData } from '@/lib/useData';
import { formatCurrency } from '@/lib/periods';
import { downloadCsv } from '@/lib/format';
import { toast } from '@/lib/toast';
import { PageHeader, ExportButton, FilterBar, FilterSelect, SearchInput, DataTable, Pager, usePager, ErrorNote } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { Checkbox, Switch } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

async function loadCategories() {
  const { data, error } = await supabase.from('categories').select('*').order('name');
  if (error) throw error;
  return data ?? [];
}

function ProductThumb({ src, name }: { src?: string | null; name: string }) {
  const [noThumb, setNoThumb] = useState(false);
  // Our server keeps a small copy of each picture (server/make-thumbs.sh); the originals are ~100 KB each.
  const file = selfHosted && !noThumb ? src?.match(/\/media\/product-images\/([^/?]+)$/)?.[1] : undefined;
  return (
    <div className="h-10 w-10 shrink-0 rounded-full border-2 border-dashed border-muted overflow-hidden bg-muted/40 flex items-center justify-center">
      {src ? <img src={file ? `/media/product-thumbs/${file}.webp` : src} onError={() => setNoThumb(true)} alt={name} className="h-full w-full object-cover" loading="lazy" /> : <span className="text-[10px] text-muted-foreground">{name.slice(0, 2)}</span>}
    </div>
  );
}

const EMPTY = {
  code: '',
  name: '',
  category: '',
  price: '',
  cost: '',
  reorder_level: '',
  barcode: '',
  status: 'active',
  allow_negative_stock: false,
};

export function ProductList() {
  // Live: stock and prices update by themselves as tills sell and GRNs are posted.
  const products = useData(loadProducts, [], ['products']);
  const cats = useData(loadCategories, [], ['categories']);
  const shops = useData(loadShops, [], ['shops']);
  const [shop, setShop] = useState('');
  // Stock per shop is only needed once a shop is picked.
  const stock = useData(
    async () =>
      shop
        ? fetchAll((a, b) => supabase.from('product_shop_stock').select('product_id, shop_id, in_stock').eq('shop_id', shop).order('id').range(a, b))
        : [],
    [shop],
    ['product_shop_stock'],
  );
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('name');
  const [view, setView] = useState<any | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const shopStock = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of stock.data ?? []) if (s.shop_id === shop) m[s.product_id] = Number(s.in_stock || 0);
    return m;
  }, [stock.data, shop]);

  const rows = useMemo(() => {
    const list = (products.data ?? []).filter(
      (p: any) =>
        (!q || `${p.name} ${p.code} ${p.barcode ?? ''}`.toLowerCase().includes(q.toLowerCase())) &&
        (!category || p.category === category),
    );
    const qty = (p: any) => (shop ? shopStock[p.id] || 0 : Number(p.in_stock || 0));
    const sorters: Record<string, (a: any, b: any) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      code: (a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }),
      price: (a, b) => Number(a.price) - Number(b.price),
      stock: (a, b) => qty(b) - qty(a),
    };
    return list.sort(sorters[sort]).map((p: any) => ({ ...p, qty: qty(p) }));
  }, [products.data, q, category, sort, shop, shopStock]);

  const pager = usePager(rows);

  const remove = async (id: string) => {
    if (!confirm('Delete this product? This cannot be undone.')) return;
    setDeleting(id);
    const { error } = await supabase.from('products').delete().eq('id', id);
    setDeleting(null);
    if (error) return toast.error(error.message);
    toast.success('Product deleted');
    products.reload();
  };

  const shopName = shops.data?.find((s: any) => s.id === shop)?.name;

  return (
    <>
      <PageHeader
        title="Products"
        description="Manage your product inventory"
        actions={
          <>
            <Button onClick={() => setEdit({ ...EMPTY })}>
              <Plus className="h-4 w-4" /> Add Product
            </Button>
            <ExportButton
              onClick={() =>
                downloadCsv(
                  'products.csv',
                  rows.map((p: any) => ({ Name: p.name, Code: p.code, Category: p.category, Price: p.price, Cost: p.cost, 'In stock': p.qty })),
                )
              }
            />
          </>
        }
      />
      <ErrorNote error={products.error || stock.error} />
      <div className="flex flex-col md:flex-row items-end justify-between gap-4 mb-6">
        <SearchInput className="w-full md:w-auto flex-1 max-w-sm max-md:max-w-none" value={q} onChange={setQ} placeholder="Search products..." />
      </div>
      <FilterBar>
        <FilterSelect
          label="Category:"
          value={category}
          onChange={setCategory}
          options={[{ value: '', label: 'All' }, ...(cats.data ?? []).map((c: any) => ({ value: c.name, label: c.name }))]}
        />
        <FilterSelect
          label="Shop:"
          value={shop}
          onChange={setShop}
          options={[{ value: '', label: 'ALL shops' }, ...(shops.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))]}
        />
        <FilterSelect
          label="Sort by:"
          value={sort}
          onChange={(v) => setSort(v || 'name')}
          options={[
            { value: 'name', label: 'Product name' },
            { value: 'code', label: 'Product code' },
            { value: 'price', label: 'Price' },
            { value: 'stock', label: 'Stock' },
          ]}
        />
      </FilterBar>

      <DataTable
        loading={products.loading || (!!shop && stock.loading)}
        rows={pager.pageRows}
        rowKey={(p: any) => p.id}
        empty="No products found"
        columns={[
          {
            key: 'name',
            header: 'Product name',
            cell: (p: any) => (
              <div className="flex items-center gap-3">
                <ProductThumb src={p.image_url} name={p.name} />
                <span>{p.name}</span>
              </div>
            ),
          },
          { key: 'code', header: 'Product code', cell: (p: any) => p.code },
          { key: 'price', header: 'Price', align: 'right', cell: (p: any) => formatCurrency(p.price) },
          { key: 'cost', header: 'Cost', align: 'right', cell: (p: any) => formatCurrency(p.cost) },
          {
            key: 'stock',
            header: shop ? `Stock (${shopName ?? ''})` : 'In stock',
            align: 'center',
            cell: (p: any) => <Badge variant={p.qty > 50 ? 'default' : p.qty > 10 ? 'secondary' : 'destructive'}>{p.qty}</Badge>,
          },
          {
            key: 'actions',
            header: 'Actions',
            align: 'right',
            cell: (p: any) => (
              <div className="flex items-center gap-1 max-md:gap-2 max-md:border-t max-md:pt-2">
                <Button variant="ghost" size="icon" className="h-8 w-8 max-md:h-11 max-md:flex-1" aria-label="View" onClick={() => setView(p)}>
                  <Eye className="h-4 w-4" /> <span className="md:hidden">View</span>
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 max-md:h-11 max-md:flex-1" aria-label="Edit" onClick={() => setEdit({ ...p })}>
                  <SquarePen className="h-4 w-4" /> <span className="md:hidden">Edit</span>
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive max-md:h-11 max-md:flex-1" aria-label="Delete" onClick={() => remove(p.id)} disabled={deleting === p.id}>
                  {deleting === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} <span className="md:hidden">Delete</span>
                </Button>
              </div>
            ),
          },
        ]}
      />
      {!products.loading && rows.length > 0 && <Pager {...pager} />}

      <ViewProduct product={view} shops={shops.data ?? []} onClose={() => setView(null)} />
      <EditProduct
        product={edit}
        categories={cats.data ?? []}
        onClose={() => setEdit(null)}
        onSaved={() => {
          setEdit(null);
          products.reload();
        }}
      />
    </>
  );
}

function ViewProduct({ product: p, shops, onClose }: { product: any; shops: any[]; onClose: () => void }) {
  const id = p?.id;
  const stock = useData(
    async () => {
      if (!id) return [];
      const { data, error } = await supabase.from('product_shop_stock').select('product_id, shop_id, in_stock').eq('product_id', id);
      if (error) throw error;
      return data ?? [];
    },
    [id],
    ['product_shop_stock'],
  );
  const lines = (stock.data ?? []).filter((s: any) => s.product_id === id);
  return (
    <Dialog open={!!p} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>View Product</DialogTitle>
          <DialogDescription>Product details and information</DialogDescription>
        </DialogHeader>
        {p && (
          <div className="space-y-6 py-4">
            <Card className="p-6 max-md:p-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="flex justify-center">
                  {p.image_url ? (
                    <img src={p.image_url} alt={p.name} className="w-48 h-48 object-cover rounded-lg border-2 border-muted" />
                  ) : (
                    <div className="w-48 h-48 rounded-lg border-2 border-dashed border-muted-foreground/30 flex items-center justify-center bg-muted/50">
                      <span className="text-muted-foreground text-sm">No image</span>
                    </div>
                  )}
                </div>
                <div className="md:col-span-2 space-y-4">
                  <div>
                    <h3 className="text-2xl font-bold">{p.name}</h3>
                    <p className="text-muted-foreground">{p.code}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    {[
                      ['Category', p.category || '—'],
                      ['Barcode', p.barcode || '—'],
                      ['Price', formatCurrency(p.price)],
                      ['Cost', formatCurrency(p.cost)],
                      ['In stock', p.in_stock],
                      ['Reorder level', p.reorder_level ?? '—'],
                      ['Status', p.status],
                      ['Allow negative stock', p.allow_negative_stock ? 'Yes' : 'No'],
                    ].map(([k, v]) => (
                      <div key={k as string}>
                        <p className="text-muted-foreground">{k}</p>
                        <p className="font-medium capitalize">{v as any}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
            <Card className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead>Shop</TableHead>
                    <TableHead className="text-right">In stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l: any) => (
                    <TableRow key={l.shop_id}>
                      <TableCell>{shops.find((s) => s.id === l.shop_id)?.name ?? '—'}</TableCell>
                      <TableCell className="text-right">{l.in_stock}</TableCell>
                    </TableRow>
                  ))}
                  {lines.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={2} className="text-center text-muted-foreground h-16">
                        {stock.loading ? 'Loading...' : stock.error ? 'Could not load the stock.' : 'No stock recorded in any shop.'}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Card>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditProduct({ product, categories, onClose, onSaved }: { product: any; categories: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>(product);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(product), [product]);
  if (!product || !f) return null;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });

  const save = async () => {
    if (!f.name?.trim() || !f.code?.trim()) return toast.error('Product name and code are required');
    setBusy(true);
    const row = {
      code: f.code.trim(),
      name: f.name.trim(),
      category: f.category || null,
      price: Number(f.price || 0),
      cost: Number(f.cost || 0),
      reorder_level: Number(f.reorder_level || 0),
      barcode: f.barcode || null,
      status: f.status,
      allow_negative_stock: !!f.allow_negative_stock,
      updated_at: new Date().toISOString(),
    };
    const { error } = f.id ? await supabase.from('products').update(row).eq('id', f.id) : await supabase.from('products').insert({ ...row, in_stock: 0 });
    // The tills sell at each shop's own price, so a new price must reach every shop too.
    if (!error && f.id && Number(product.price) !== row.price) {
      const { error: e2 } = await supabase.rpc('set_product_prices', { p_items: [{ id: f.id, price: row.price }] });
      if (e2) toast.error(`Saved, but the shops' prices were not updated: ${e2.message}`);
    }
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(f.id ? 'Product updated successfully' : 'Product added successfully');
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{f.id ? 'Edit Product' : 'Add New Product'}</DialogTitle>
          <DialogDescription>{f.id ? 'Update the product details' : 'Fill in the details for the new product'}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 py-2">
          <div className="space-y-2 col-span-2">
            <Label>Product name *</Label>
            <Input value={f.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Product code *</Label>
            <Input value={f.code} onChange={(e) => set('code', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Barcode</Label>
            <Input value={f.barcode ?? ''} onChange={(e) => set('barcode', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <SimpleSelect
              value={f.category ?? ''}
              onChange={(v) => set('category', v)}
              options={[{ value: '', label: 'None' }, ...categories.map((c) => ({ value: c.name, label: c.name }))]}
            />
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <SimpleSelect
              value={f.status}
              onChange={(v) => set('status', v || 'active')}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
          </div>
          <div className="space-y-2">
            <Label>Price</Label>
            <Input type="number" inputMode="decimal" step="0.01" value={f.price} onChange={(e) => set('price', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Cost</Label>
            <Input type="number" inputMode="decimal" step="0.01" value={f.cost} onChange={(e) => set('cost', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Reorder level</Label>
            <Input type="number" value={f.reorder_level ?? ''} onChange={(e) => set('reorder_level', e.target.value)} />
          </div>
          <div className="flex items-center gap-3 pt-7">
            <Switch checked={!!f.allow_negative_stock} onCheckedChange={(v) => set('allow_negative_stock', v)} />
            <Label>Allow negative stock</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {f.id ? 'Save Changes' : 'Add Product'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Categories() {
  const { data, loading, error, reload } = useData(loadCategories, [], ['categories']);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = (data ?? []).filter((c: any) => !q || `${c.name} ${c.description ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const allChecked = rows.length > 0 && rows.every((r: any) => selected.includes(r.id));

  const save = async () => {
    if (!edit.name?.trim()) return toast.error('Category name is required');
    setBusy(true);
    const row = { name: edit.name.trim().toUpperCase(), description: edit.description || null, is_active: edit.is_active ?? true };
    const { error } = edit.id
      ? await supabase.from('categories').update({ ...row, updated_at: new Date().toISOString() }).eq('id', edit.id)
      : await supabase.from('categories').insert([row]);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(edit.id ? 'Category updated' : 'Category added');
    setEdit(null);
    reload();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this category?')) return;
    const { error } = await supabase.from('categories').delete().eq('id', id);
    if (error) return toast.error(error.message);
    toast.success('Category deleted');
    reload();
  };

  return (
    <>
      <PageHeader title="Categories" description="Manage your product categories" />
      <ErrorNote error={error} />
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-4 p-4 max-md:flex-col max-md:items-stretch max-md:gap-3">
          <Button onClick={() => setEdit({ name: '', description: '', is_active: true })}>
            <Plus className="h-4 w-4" /> ADD CATEGORY
          </Button>
          <div className="flex items-center gap-2">
            <div className="relative w-48 max-md:w-auto max-md:flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9" placeholder="Search..." value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Button variant="ghost" size="icon" className="topbar-btn" onClick={reload}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="w-12">
                <Checkbox checked={allChecked} onCheckedChange={(v) => setSelected(v ? rows.map((r: any) => r.id) : [])} />
              </TableHead>
              <TableHead>Product category</TableHead>
              <TableHead className="max-md:hidden">Description</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Loading...
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                  No categories found
                </TableCell>
              </TableRow>
            ) : (
              rows.map((c: any) => (
                <TableRow key={c.id} className="cursor-pointer" onClick={() => setEdit({ ...c })}>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected.includes(c.id)}
                      onCheckedChange={(v) => setSelected(v ? [...selected, c.id] : selected.filter((x) => x !== c.id))}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-base">
                    {c.name}
                    {c.description && <p className="text-sm font-normal text-muted-foreground md:hidden">{c.description}</p>}
                  </TableCell>
                  <TableCell className="text-muted-foreground max-md:hidden">{c.description || '-'}</TableCell>
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive max-md:h-11 max-md:w-11" aria-label="Delete" onClick={() => remove(c.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{edit?.id ? 'Edit Category' : 'Add Category'}</DialogTitle>
          </DialogHeader>
          {edit && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Category name</Label>
                <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
