import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

export function Status({ value }: { value: any }) {
  const v = String(value ?? '').toLowerCase();
  const color =
    v === 'active' || v === 'completed' || v === 'true' || v === 'received' || v === 'approved'
      ? 'green'
      : v === 'inactive' || v === 'cancelled' || v === 'false' || v === 'deleted'
        ? 'red'
        : v === 'pending' || v === 'draft'
          ? 'amber'
          : 'gray';
  const label = value === true ? 'Active' : value === false ? 'Inactive' : String(value ?? '—');
  return <span className={`badge ${color}`}>{label}</span>;
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Loading({ error, loading }: { error?: string | null; loading?: boolean }) {
  if (error) return <div className="error-box" style={{ margin: 16 }}>Could not load data: {error}</div>;
  if (loading) return <div className="loading">Loading…</div>;
  return null;
}

let toastSetter: ((t: { msg: string; err?: boolean } | null) => void) | null = null;
export function toast(msg: string, err = false) {
  toastSetter?.({ msg, err });
}
export function ToastHost() {
  const [t, setT] = useState<{ msg: string; err?: boolean } | null>(null);
  useEffect(() => {
    toastSetter = setT;
    return () => {
      toastSetter = null;
    };
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), 3500);
    return () => clearTimeout(id);
  }, [t]);
  return t ? <div className={`toast ${t.err ? 'err' : ''}`}>{t.msg}</div> : null;
}

/** Client-side paging for long tables. */
export function usePaged<T>(rows: T[], size = 50) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(page, pages - 1);
  const slice = rows.slice(p * size, p * size + size);
  const pager =
    rows.length > size ? (
      <div className="pager">
        <span>
          Showing {p * size + 1}–{Math.min(rows.length, p * size + size)} of {rows.length}
        </span>
        <div className="actions">
          <button className="btn btn-outline" disabled={p === 0} onClick={() => setPage(p - 1)}>
            Previous
          </button>
          <button className="btn btn-outline" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>
            Next
          </button>
        </div>
      </div>
    ) : null;
  return { slice, pager, reset: () => setPage(0) };
}

export function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  return (
    <>
      <input type="date" value={from} max={to} onChange={(e) => onChange(e.target.value, to)} />
      <span className="muted">to</span>
      <input type="date" value={to} min={from} onChange={(e) => onChange(from, e.target.value)} />
    </>
  );
}
