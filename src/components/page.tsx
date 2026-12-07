import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Search, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader } from './ui/card';
import { Input } from './ui/input';
import { SimpleSelect } from './ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Skeleton } from './ui/misc';

/** Title row used at the top of every page on the live site. */
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-6">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-shrink-0 max-sm:mt-2 max-sm:[&>*]:flex-1">{actions}</div>}
    </div>
  );
}

export function ExportButton({ onClick, label = 'Export CSV', upper }: { onClick: () => void; label?: string; upper?: boolean }) {
  return (
    <Button variant="outline" className="gap-2" onClick={onClick}>
      <Download className="h-4 w-4" />
      {upper ? label.toUpperCase() : label}
    </Button>
  );
}

const TONES = {
  blue: { card: 'from-blue-500/10 to-blue-600/5 border-blue-500/20', title: 'text-blue-600', value: '' },
  orange: { card: 'from-orange-500/10 to-orange-600/5 border-orange-500/20', title: 'text-orange-600', value: 'text-orange-600' },
  red: { card: 'from-red-500/10 to-red-600/5 border-red-500/20', title: 'text-red-600', value: 'text-red-600' },
  emerald: { card: 'from-emerald-500/10 to-emerald-600/5 border-emerald-500/20', title: 'text-emerald-600', value: 'text-emerald-600' },
  purple: { card: 'from-purple-500/10 to-purple-600/5 border-purple-500/20', title: 'text-purple-600', value: 'text-purple-600' },
} as const;

/** Tinted card with a large faded icon in the corner (Available Inventory style). */
export function GradientStat({
  title,
  value,
  note,
  icon: Icon,
  tone,
}: {
  title: string;
  value: ReactNode;
  note?: string;
  icon: LucideIcon;
  tone: keyof typeof TONES;
}) {
  const t = TONES[tone];
  return (
    <div className={cn('rounded-lg border bg-card text-card-foreground bg-gradient-to-br shadow-sm overflow-hidden relative', t.card)}>
      <div className="absolute right-[-10px] top-[-10px] opacity-10">
        <Icon className="h-24 w-24" />
      </div>
      <div className="flex flex-col space-y-1.5 p-6 pb-2">
        <h3 className={cn('tracking-tight text-sm font-medium', t.title)}>{title}</h3>
      </div>
      <div className="p-6 pt-0">
        <div className={cn('text-3xl font-bold', t.value)}>{value}</div>
        {note && <p className="text-xs text-muted-foreground mt-1">{note}</p>}
      </div>
    </div>
  );
}

/** Plain white stat card with a small icon at the top right (Dashboard / Suppliers style). */
export function StatCard({
  title,
  value,
  note,
  noteClass,
  icon: Icon,
  className,
}: {
  title: string;
  value: ReactNode;
  note?: ReactNode;
  noteClass?: string;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 max-md:p-4 max-md:pb-1">
        <h3 className="tracking-tight text-sm font-medium text-muted-foreground">{title}</h3>
        {Icon && <Icon className="h-4 w-4 text-muted-foreground" />}
      </CardHeader>
      <CardContent className="max-md:p-4 max-md:pt-0">
        <div className="text-2xl font-bold max-md:text-xl">{value}</div>
        {note && <p className={cn('text-xs text-muted-foreground mt-1', noteClass)}>{note}</p>}
      </CardContent>
    </Card>
  );
}

export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-6', className)}>{children}</div>;
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input className="pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** "Label: [select]" pair used inside filter bars. */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  width = 'w-[160px]',
  stacked,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  width?: string;
  stacked?: boolean;
}) {
  return (
    <div className={cn('min-w-0', stacked ? 'flex flex-col gap-1' : 'flex items-center gap-2 max-md:flex-col max-md:items-stretch max-md:gap-1')}>
      <label className="text-sm font-medium text-muted-foreground whitespace-nowrap">{label}</label>
      <SimpleSelect value={value} onChange={onChange} options={options} className={cn(width, 'max-md:w-full')} />
    </div>
  );
}

export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-4 p-4 bg-card rounded-lg border mb-6 max-md:grid max-md:grid-cols-2 max-md:gap-3', className)}>{children}</div>;
}

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'right' | 'center';
  className?: string;
  headClassName?: string;
};

/** Table inside a card, as on the live site, with loading and empty states. */
export function DataTable<T>({
  columns,
  rows,
  loading,
  empty = 'No records found.',
  rowKey,
  onRowClick,
  className,
  bare,
}: {
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  empty?: string;
  rowKey: (row: T, i: number) => string;
  onRowClick?: (row: T) => void;
  className?: string;
  bare?: boolean;
}) {
  const table = (
    <Table className="m-cards">
      <TableHeader>
        <TableRow className="bg-muted/50">
          {columns.map((c) => (
            <TableHead
              key={c.key}
              className={cn(c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.headClassName)}
            >
              {c.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <TableRow key={i}>
              {columns.map((c) => (
                <TableCell key={c.key}>
                  <Skeleton className="h-4 w-full max-w-[140px]" />
                </TableCell>
              ))}
            </TableRow>
          ))
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
              {empty}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((r, i) => (
            <TableRow key={rowKey(r, i)} className={onRowClick ? 'cursor-pointer' : undefined} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map((c, ci) => (
                <TableCell
                  key={c.key}
                  data-label={ci > 0 && c.key !== 'actions' && typeof c.header === 'string' ? c.header : undefined}
                  className={cn(ci === 0 && 'm-title', c.key === 'actions' && 'm-full', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.className)}
                >
                  {c.cell(r)}
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
  if (bare) return <div className={cn('rounded-md border', className)}>{table}</div>;
  return <div className={cn('rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden', className)}>{table}</div>;
}

/** Client-side paging state shared by every list page. */
export function usePager<T>(rows: T[], initial = 10) {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(initial);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  useEffect(() => {
    if (page > pages) setPage(1);
  }, [page, pages]);
  const p = Math.min(page, pages);
  return {
    pageRows: rows.slice((p - 1) * perPage, p * perPage),
    page: p,
    pages,
    perPage,
    setPage,
    setPerPage: (n: number) => {
      setPerPage(n);
      setPage(1);
    },
  };
}

/** "‹ ›   Page 1 of N   Per Page [10]" bar under the tables. */
export function Pager({
  page,
  pages,
  perPage,
  setPage,
  setPerPage,
  className,
}: {
  page: number;
  pages: number;
  perPage: number;
  setPage: (n: number) => void;
  setPerPage: (n: number) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between mt-4 bg-card p-4 rounded-lg border shadow-sm', className)}>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="icon" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="text-sm text-muted-foreground font-medium whitespace-nowrap">
        Page {page} of {pages}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground font-medium max-md:hidden">Per Page</span>
        <SimpleSelect
          value={String(perPage)}
          onChange={(v) => setPerPage(Number(v))}
          options={[5, 10, 20, 50].map((n) => ({ value: String(n), label: String(n) }))}
          className="w-[75px]"
        />
      </div>
    </div>
  );
}

/** Coloured pill used for statuses across the site. */
export function Pill({ tone, children }: { tone: 'green' | 'orange' | 'red' | 'blue' | 'gray' | 'yellow' | 'purple'; children: ReactNode }) {
  const map = {
    green: 'bg-green-100 text-green-700 hover:bg-green-100 border-green-200',
    orange: 'bg-orange-100 text-orange-700 hover:bg-orange-100 border-orange-200',
    yellow: 'bg-yellow-100 text-yellow-700 hover:bg-yellow-100 border-yellow-200',
    red: 'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
    blue: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
    purple: 'bg-purple-100 text-purple-700 hover:bg-purple-100 border-purple-200',
    gray: 'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
  };
  return (
    <div
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
        map[tone],
      )}
    >
      {children}
    </div>
  );
}

/** Blue "Active" / grey "Inactive" pill as used on Suppliers, Employees, Shops… */
export function ActivePill({ value }: { value: any }) {
  const v = String(value ?? '').toLowerCase();
  const on = value === true || v === 'active' || v === 'true';
  return <Pill tone={on ? 'blue' : 'gray'}>{on ? 'Active' : value === false ? 'Inactive' : String(value || 'Inactive').replace(/^\w/, (c) => c.toUpperCase())}</Pill>;
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">Could not load data: {error}</div>;
}
