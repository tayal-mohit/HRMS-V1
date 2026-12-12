import * as React from "react";
import { cn } from "../lib/utils";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_STYLES: Record<StatusTone, string> = {
  success:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  warning:
    "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
  danger: "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25",
  info: "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25",
  neutral:
    "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20",
};

export function StatusPill({
  label,
  tone = "neutral",
  className,
}: {
  label: string;
  tone?: StatusTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-tight",
        TONE_STYLES[tone],
        className
      )}
    >
      {label}
    </span>
  );
}

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs",
        className
      )}
      {...props}
    />
  );
}
