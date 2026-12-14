"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";
import { Select } from "./select";

export type SortPrimitive = string | number | boolean | Date | null | undefined;

export interface AdaptiveColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => React.ReactNode;
  /** Enables interactive ascending/descending sorting on this column */
  sortValue?: (row: T) => SortPrimitive;
}

export interface AdaptiveDataViewProps<T> {
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: readonly AdaptiveColumn<T>[];
  renderMobileCard: (row: T) => React.ReactNode;
  emptyMessage?: string;
  /** Default rows per page (default: 10) */
  initialPageSize?: number;
  /** Selectable rows-per-page choices (default: [10, 25, 50, 100]) */
  pageSizeOptions?: readonly number[];
  /** Disable pagination bar (default: false) */
  disablePagination?: boolean;
  /** Optional initial column sort */
  defaultSort?: { key: string; direction: "asc" | "desc" };
  /** Optional Tailwind height classes overriding flex-1 desktop fill */
  maxHeightClassName?: string;
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function compareSortValues(a: SortPrimitive, b: SortPrimitive): number {
  const aEmpty = a === null || a === undefined || a === "";
  const bEmpty = b === null || b === undefined || b === "";
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  if (typeof a === "boolean" && typeof b === "boolean") {
    return Number(a) - Number(b);
  }
  return naturalCollator.compare(String(a), String(b));
}

/**
 * Core HRMS adaptive list pattern:
 * - Desktop (>= 768px): High-density tabular-nums table with:
 *   - Sticky <thead> header
 *   - Independently scrollable <tbody> viewport (page chrome stays fixed!)
 *   - Interactive column sorting (asc / desc / reset)
 *   - Pinned pagination footer with custom Select page-size picker
 * - Mobile (< 768px): Touch-friendly stacked summary cards + compact pagination (zero horizontal scroll!)
 */
export function AdaptiveDataView<T>({
  rows,
  rowKey,
  columns,
  renderMobileCard,
  emptyMessage = "No records found.",
  initialPageSize = 10,
  pageSizeOptions = [10, 25, 50, 100],
  disablePagination = false,
  defaultSort,
  maxHeightClassName,
}: AdaptiveDataViewProps<T>) {
  const [sortState, setSortState] = React.useState<{
    key: string;
    direction: "asc" | "desc";
  } | null>(defaultSort ?? null);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(initialPageSize);

  const sortedRows = React.useMemo(() => {
    if (!sortState) return rows;
    const col = columns.find((c) => c.key === sortState.key);
    if (!col?.sortValue) return rows;
    const getVal = col.sortValue;
    const mult = sortState.direction === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => compareSortValues(getVal(a), getVal(b)) * mult);
  }, [rows, columns, sortState]);

  const totalRows = sortedRows.length;
  const totalPages = disablePagination
    ? 1
    : Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(page, totalPages);

  React.useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const visibleRows = React.useMemo(() => {
    if (disablePagination) return sortedRows;
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, disablePagination, safePage, pageSize]);

  const handleToggleSort = (colKey: string) => {
    setPage(1);
    setSortState((prev) => {
      if (!prev || prev.key !== colKey) {
        return { key: colKey, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { key: colKey, direction: "desc" };
      }
      return null;
    });
  };

  if (rows.length === 0) {
    return (
      <div className="md:flex-1 md:min-h-0 flex items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center text-sm text-[var(--text-secondary)]">
        {emptyMessage}
      </div>
    );
  }

  const startIdx = disablePagination ? 1 : (safePage - 1) * pageSize + 1;
  const endIdx = disablePagination
    ? totalRows
    : Math.min(safePage * pageSize, totalRows);

  const pageSizeSelectOptions = pageSizeOptions.map((n) => ({
    value: String(n),
    label: `${n} / page`,
  }));

  return (
    <>
      {/* Desktop Sticky-Header Scrollable Table + Fixed Pagination Footer */}
      <div className="hidden md:flex md:flex-col md:flex-1 md:min-h-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
        <div
          className={cn(
            "overflow-auto",
            maxHeightClassName ? maxHeightClassName : "flex-1 min-h-0"
          )}
        >
          <table className="w-full border-separate border-spacing-0 text-left text-sm">
            <thead className="sticky top-0 z-10 bg-[var(--bg-subtle)]">
              <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                {columns.map((col) => {
                  const sortable = Boolean(col.sortValue);
                  const isSorted = sortState?.key === col.key;
                  const ariaSort: "ascending" | "descending" | "none" | undefined =
                    sortable
                      ? isSorted
                        ? sortState.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                      : undefined;

                  return (
                    <th
                      key={col.key}
                      aria-sort={ariaSort}
                      className={cn(
                        "px-4 py-3 whitespace-nowrap bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] select-none",
                        col.align === "right" && "text-right"
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => handleToggleSort(col.key)}
                          className={cn(
                            "inline-flex items-center gap-1.5 uppercase tracking-wider font-semibold transition-colors hover:text-[var(--text-primary)] cursor-pointer",
                            col.align === "right" && "flex-row-reverse",
                            isSorted && "text-[var(--brand-primary)]"
                          )}
                        >
                          <span>{col.header}</span>
                          {isSorted ? (
                            sortState.direction === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0 opacity-45" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="transition-colors hover:bg-[var(--bg-subtle)]/60"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        "px-4 py-3 tabular-nums text-[var(--text-primary)] border-b border-[var(--border-subtle)]",
                        col.align === "right" && "text-right"
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Fixed Pagination Footer */}
        {!disablePagination ? (
          <div className="shrink-0 flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                Showing{" "}
                <strong className="font-semibold text-[var(--text-primary)]">
                  {startIdx}–{endIdx}
                </strong>{" "}
                of{" "}
                <strong className="font-semibold text-[var(--text-primary)]">
                  {totalRows}
                </strong>
              </span>
              <div className="w-28">
                <Select
                  size="sm"
                  ariaLabel="Rows per page"
                  searchable={false}
                  value={String(pageSize)}
                  onValueChange={(v) => {
                    setPageSize(Number(v));
                    setPage(1);
                  }}
                  options={pageSizeSelectOptions}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="First page"
                disabled={safePage <= 1}
                onClick={() => setPage(1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 tabular-nums font-medium text-[var(--text-primary)]">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Last page"
                disabled={safePage >= totalPages}
                onClick={() => setPage(totalPages)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Mobile Card Stream + Compact Pagination */}
      <div className="flex flex-col gap-3 md:hidden">
        {visibleRows.map((row) => (
          <div
            key={rowKey(row)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
          >
            {renderMobileCard(row)}
          </div>
        ))}

        {!disablePagination && totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <span className="tabular-nums">
              {startIdx}–{endIdx} of {totalRows}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 px-2.5 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] disabled:opacity-40"
              >
                Prev
              </button>
              <span className="tabular-nums font-medium text-[var(--text-primary)]">
                {safePage}/{totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-8 px-2.5 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

/**
 * Eliminates legacy 1000px fixed modals:
 * Right Slide-Over Sheet on desktop -> Bottom Sheet Drawer on mobile.
 */
export function ResponsiveSheet({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-slate-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-h-[90vh] md:max-h-none md:w-[520px] flex flex-col rounded-t-2xl md:rounded-none md:rounded-l-2xl bg-[var(--bg-surface)] border-t md:border-l border-[var(--border-subtle)] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
