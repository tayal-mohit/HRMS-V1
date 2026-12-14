"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "../lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  searchable?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SelectProps["size"]>, string> = {
  sm: "h-9 px-2.5 text-xs",
  md: "h-10 px-3 text-sm",
  lg: "h-11 px-3.5 text-sm",
};

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Custom branded HRMS Select dropdown:
 * - Replaces inconsistent browser/OS native `<select>` popups with a theme-aware portal menu
 * - Crisp chevron spacing inside the border with smooth rotation
 * - Auto-flips upward near viewport bottom, never clipped by overflow-y-auto drawers/sheets
 * - Full keyboard navigation (Arrows, Enter, Escape, Home, End) & built-in search for long lists
 */
export function Select({
  value,
  onValueChange,
  options,
  placeholder = "Select an option",
  ariaLabel,
  id,
  required = false,
  disabled = false,
  searchable,
  size = "md",
  className,
}: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [pos, setPos] = React.useState<MenuPosition | null>(null);

  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const listboxId = React.useId();

  const showSearch = searchable ?? options.length >= 8;

  const selectedOption = React.useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q))
    );
  }, [options, search]);

  const updatePosition = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const gutter = 8;
    const gap = 6;

    const spaceBelow = viewportH - rect.bottom - gutter - gap;
    const spaceAbove = rect.top - gutter - gap;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    const desiredWidth = Math.min(Math.max(rect.width, 180), viewportW - gutter * 2);
    const left = Math.min(
      Math.max(rect.left, gutter),
      viewportW - desiredWidth - gutter
    );

    if (openUpward) {
      setPos({
        bottom: viewportH - rect.top + gap,
        left,
        width: desiredWidth,
        maxHeight: Math.min(280, Math.max(140, spaceAbove)),
      });
    } else {
      setPos({
        top: rect.bottom + gap,
        left,
        width: desiredWidth,
        maxHeight: Math.min(280, Math.max(140, spaceBelow)),
      });
    }
  }, []);

  const closeMenu = React.useCallback((returnFocus = false) => {
    setOpen(false);
    setSearch("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = React.useCallback(() => {
    if (disabled) return;
    updatePosition();
    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  }, [disabled, options, updatePosition, value]);

  // Reposition on window resize or ancestor scroll while open
  React.useEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, updatePosition]);

  // Focus search input when opening a searchable menu
  React.useEffect(() => {
    if (open && showSearch) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open, showSearch]);

  // Close on outside click or Escape
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return;
      }
      closeMenu(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closeMenu]);

  // Reset active highlight when filter changes
  React.useEffect(() => {
    setActiveIndex(0);
  }, [search]);

  const handleSelectOption = (opt: SelectOption) => {
    if (opt.disabled) return;
    onValueChange(opt.value);
    closeMenu(true);
  };

  const handleKeyNavigation = (ev: React.KeyboardEvent) => {
    if (!open) {
      if (
        ev.key === "ArrowDown" ||
        ev.key === "ArrowUp" ||
        ev.key === "Enter" ||
        ev.key === " "
      ) {
        ev.preventDefault();
        openMenu();
      }
      return;
    }

    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
      );
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (ev.key === "Home") {
      ev.preventDefault();
      setActiveIndex(0);
    } else if (ev.key === "End") {
      ev.preventDefault();
      setActiveIndex(Math.max(0, filteredOptions.length - 1));
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const chosen = filteredOptions[activeIndex];
      if (chosen) handleSelectOption(chosen);
    } else if (ev.key === "Tab") {
      closeMenu(false);
    }
  };

  const displayLabel = selectedOption?.label ?? placeholder;
  const isPlaceholder = !selectedOption || selectedOption.value === "";

  return (
    <div className="relative w-full">
      {/* Hidden input keeps native HTML5 <form required> constraint validation working */}
      {required ? (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => undefined}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      ) : null}

      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyNavigation}
        className={cn(
          "flex w-full items-center justify-between gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-left transition-colors cursor-pointer",
          "hover:border-[var(--text-secondary)]/50",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/35 focus-visible:border-[var(--brand-primary)]",
          open && "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/25",
          disabled && "cursor-not-allowed opacity-55",
          SIZE_CLASSES[size],
          className
        )}
      >
        <span
          className={cn(
            "truncate flex-1 min-w-0",
            isPlaceholder
              ? "text-[var(--text-secondary)]"
              : "text-[var(--text-primary)]"
          )}
        >
          {displayLabel}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-150",
            open && "rotate-180 text-[var(--brand-primary)]"
          )}
        />
      </button>

      {open && pos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              style={{
                position: "fixed",
                top: pos.top,
                bottom: pos.bottom,
                left: pos.left,
                width: pos.width,
              }}
              className="z-[70] flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl ring-1 ring-black/5 dark:ring-white/10 overflow-hidden"
            >
              {showSearch ? (
                <div className="border-b border-[var(--border-subtle)] p-1.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={handleKeyNavigation}
                      placeholder="Search..."
                      className="h-8 w-full rounded-lg bg-[var(--bg-canvas)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                    />
                  </div>
                </div>
              ) : null}

              <div
                id={listboxId}
                role="listbox"
                style={{ maxHeight: pos.maxHeight }}
                className="overflow-y-auto p-1"
              >
                {filteredOptions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                    No matching options
                  </p>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelectOption(opt)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer",
                          isSelected
                            ? "bg-[var(--brand-primary)]/12 text-[var(--brand-primary)] font-medium"
                            : isActive
                              ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                              : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                          opt.disabled && "cursor-not-allowed opacity-45"
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate leading-snug">{opt.label}</p>
                          {opt.description ? (
                            <p className="truncate text-[11px] text-[var(--text-secondary)]">
                              {opt.description}
                            </p>
                          ) : null}
                        </div>
                        {isSelected ? (
                          <Check className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
