"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "../lib/utils";

export interface AdaptiveColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => React.ReactNode;
}

export interface AdaptiveDataViewProps<T> {
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: readonly AdaptiveColumn<T>[];
  renderMobileCard: (row: T) => React.ReactNode;
  emptyMessage?: string;
}

/**
 * Core HRMS adaptive list pattern:
 * - Desktop (>= 768px): High-density tabular-nums table
 * - Mobile (< 768px): Touch-friendly stacked summary cards (zero horizontal scroll!)
 */
export function AdaptiveDataView<T>({
  rows,
  rowKey,
  columns,
  renderMobileCard,
  emptyMessage = "No records found.",
}: AdaptiveDataViewProps<T>) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center text-sm text-[var(--text-secondary)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <>
      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    "px-4 py-3 whitespace-nowrap",
                    col.align === "right" && "text-right"
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className="transition-colors hover:bg-[var(--bg-subtle)]/60"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      "px-4 py-3 tabular-nums text-[var(--text-primary)]",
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

      {/* Mobile Card Stream */}
      <div className="flex flex-col gap-3 md:hidden">
        {rows.map((row) => (
          <div
            key={rowKey(row)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
          >
            {renderMobileCard(row)}
          </div>
        ))}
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
