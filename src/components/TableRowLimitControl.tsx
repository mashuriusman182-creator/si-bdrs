import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export type RowLimitOption = 10 | 25 | 50 | 'all';

const ROW_LIMIT_OPTIONS: { value: RowLimitOption; label: string }[] = [
  { value: 10, label: '10 baris' },
  { value: 25, label: '25 baris' },
  { value: 50, label: '50 baris' },
  { value: 'all', label: 'Semua baris' },
];

export function useTablePagination<T>(items: T[], defaultLimit: RowLimitOption = 10) {
  const [limit, setLimitState] = useState<RowLimitOption>(defaultLimit);
  const [page, setPage] = useState(1);

  const totalItems = items.length;
  const totalPages = useMemo(() => {
    if (limit === 'all') return 1;
    return Math.max(1, Math.ceil(totalItems / limit));
  }, [totalItems, limit]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const setLimit = (next: RowLimitOption) => {
    setLimitState(next);
    setPage(1);
  };

  const visibleItems = useMemo(() => {
    if (limit === 'all') return items;
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    return items.slice(start, start + limit);
  }, [items, limit, page, totalPages]);

  const safePage = Math.min(page, totalPages);
  const startIndex = totalItems === 0 ? 0 : limit === 'all' ? 1 : (safePage - 1) * limit + 1;
  const endIndex = totalItems === 0 ? 0 : limit === 'all' ? totalItems : Math.min(totalItems, safePage * limit);

  return {
    limit,
    setLimit,
    page: safePage,
    setPage,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
    visibleItems,
  };
}

interface TableRowLimitBarProps {
  limit: RowLimitOption;
  onLimitChange: (next: RowLimitOption) => void;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  label?: string;
}

export function TableRowLimitBar({
  limit,
  onLimitChange,
  totalItems,
  startIndex,
  endIndex,
  page,
  totalPages,
  onPageChange,
  label = 'baris',
}: TableRowLimitBarProps) {
  return (
    <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-700">Tampilkan:</span>
        <select
          value={limit === 'all' ? 'all' : String(limit)}
          onChange={(e) => {
            const v = e.target.value;
            onLimitChange(v === 'all' ? 'all' : (Number(v) as 10 | 25 | 50));
          }}
          aria-label="Filter jumlah baris tabel"
          className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700 cursor-pointer"
        >
          {ROW_LIMIT_OPTIONS.map((opt) => (
            <option key={String(opt.value)} value={opt.value === 'all' ? 'all' : String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
        <span className="text-slate-500">
          Menampilkan{' '}
          <strong className="font-mono tabular-nums text-slate-800">
            {startIndex}–{endIndex}
          </strong>{' '}
          dari <strong className="font-mono tabular-nums text-slate-800">{totalItems}</strong> {label}
        </span>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            aria-label="Halaman sebelumnya"
            className="inline-flex items-center gap-0.5 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Sebelumnya
          </button>
          <span className="px-2 font-mono tabular-nums text-slate-700">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            aria-label="Halaman berikutnya"
            className="inline-flex items-center gap-0.5 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Berikutnya
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
