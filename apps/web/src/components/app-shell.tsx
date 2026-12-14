"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Clock,
  Database,
  FileSpreadsheet,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Moon,
  ScrollText,
  Settings,
  Shield,
  Sun,
  UserCircle,
  Users,
  Wallet,
  Workflow,
} from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import { Button, StatusPill, cn } from "@hrms/ui";
import { apiFetch } from "@/lib/api-client";

interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  section: "workspace" | "lifecycle" | "governance";
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    mobileLabel: "Home",
    section: "workspace",
    icon: LayoutDashboard,
  },
  {
    href: "/me",
    label: "My Profile & Letters",
    mobileLabel: "Profile",
    section: "workspace",
    icon: UserCircle,
    permission: "self.profile:read",
  },
  {
    href: "/hr/org-chart",
    label: "Org Chart",
    mobileLabel: "Chart",
    section: "workspace",
    icon: GitBranch,
    permission: "self.profile:read",
  },
  {
    href: "/hr/employees",
    label: "Employees",
    mobileLabel: "Team",
    section: "lifecycle",
    icon: Users,
    permission: "hr.employees:read",
  },
  {
    href: "/hr/lifecycle",
    label: "HR Lifecycle",
    mobileLabel: "Lifecycle",
    section: "lifecycle",
    icon: Workflow,
    permission: "hr.employees:read",
  },
  {
    href: "/masters",
    label: "Org Masters",
    mobileLabel: "Masters",
    section: "governance",
    icon: Database,
    permission: "core.masters:read",
  },
  {
    href: "/admin/roles",
    label: "Roles & RBAC",
    mobileLabel: "Roles",
    section: "governance",
    icon: Shield,
    permission: "core.roles:read",
  },
  {
    href: "/admin/users",
    label: "Users & Scopes",
    mobileLabel: "Users",
    section: "governance",
    icon: Users,
    permission: "core.users:read",
  },
  {
    href: "/admin/audit",
    label: "Security Audit",
    mobileLabel: "Audit",
    section: "governance",
    icon: ScrollText,
    permission: "core.audit:read",
  },
  {
    href: "/admin/settings",
    label: "Tenant Settings",
    mobileLabel: "Settings",
    section: "governance",
    icon: Settings,
    permission: "core.org:manage",
  },
];

const UPCOMING_MODULES = [
  { label: "Attendance & PWA Punch (M2)", icon: Clock, phase: "Phase 2" },
  { label: "Payroll & Reimbursements (M3)", icon: Wallet, phase: "Phase 3" },
  { label: "Income Tax Engine (M4)", icon: FileSpreadsheet, phase: "Phase 4" },
  { label: "Recruitment & ATS (M5)", icon: Building2, phase: "Phase 5" },
];

function isNavActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/dashboard") return false;
  return pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [dark, setDark] = React.useState(false);
  const [idleWarningSec, setIdleWarningSec] = React.useState<number | null>(
    null
  );

  const { data, isLoading, isError } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });

  const user = data?.user;

  // Apply dynamic white-label tenant brand color token & dark mode
  React.useEffect(() => {
    if (user?.brandTheme?.primaryHex) {
      document.documentElement.style.setProperty(
        "--brand-primary",
        user.brandTheme.primaryHex
      );
    }
  }, [user?.brandTheme?.primaryHex]);

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  React.useEffect(() => {
    if (isError) {
      router.replace("/login");
    }
  }, [isError, router]);

  const handleLogout = React.useCallback(async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(
      () => undefined
    );
    queryClient.clear();
    router.replace("/login");
  }, [queryClient, router]);

  // Shared-terminal configurable idle timeout (default 15 mins + 60s countdown modal)
  React.useEffect(() => {
    const idleMins = user?.idleTimeoutMins ?? 15;
    const warnMs = Math.max(1, idleMins - 1) * 60_000;
    let warnTimer: ReturnType<typeof setTimeout> | null = null;
    let countdownTimer: ReturnType<typeof setInterval> | null = null;

    const reset = () => {
      if (warnTimer) clearTimeout(warnTimer);
      if (countdownTimer) clearInterval(countdownTimer);
      setIdleWarningSec(null);
      warnTimer = setTimeout(() => {
        setIdleWarningSec(60);
        countdownTimer = setInterval(() => {
          setIdleWarningSec((prev) => {
            if (prev === null) return null;
            if (prev <= 1) {
              void handleLogout();
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      }, warnMs);
    };

    const events = ["mousedown", "keydown", "touchstart", "scroll"];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, reset));
      if (warnTimer) clearTimeout(warnTimer);
      if (countdownTimer) clearInterval(countdownTimer);
    };
  }, [user?.idleTimeoutMins, handleLogout]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-secondary)]">
        Loading workspace...
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter(
    (item) =>
      !item.permission ||
      user.maxRank >= 7 ||
      user.permissions.includes(item.permission)
  );

  const workspaceNav = visibleNav.filter((i) => i.section === "workspace");
  const lifecycleNav = visibleNav.filter((i) => i.section === "lifecycle");
  const governanceNav = visibleNav.filter((i) => i.section === "governance");

  const activeNav = visibleNav.find((n) => isNavActive(pathname, n.href));

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row bg-[var(--bg-canvas)]">
      {/* Desktop Sidebar — viewport-locked so nav scrolls independently & Sign out stays permanently visible */}
      <aside className="hidden md:flex md:w-64 md:h-full md:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        <div className="h-14 shrink-0 flex items-center gap-2.5 px-5 border-b border-[var(--border-subtle)]">
          <div className="h-8 w-8 rounded-lg bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-sm shrink-0">
            {user.organizationName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {user.organizationName}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              HRMS Platform · Phase 1
            </p>
          </div>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
          <div className="space-y-1">
            <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Workspace
            </p>
            {workspaceNav.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-[var(--brand-primary)] text-white"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          {lifecycleNav.length > 0 ? (
            <div className="space-y-1">
              <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Employee Lifecycle (M1)
              </p>
              {lifecycleNav.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[var(--brand-primary)] text-white"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ) : null}

          {governanceNav.length > 0 ? (
            <div className="space-y-1">
              <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Core &amp; Masters (M0)
              </p>
              {governanceNav.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[var(--brand-primary)] text-white"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ) : null}

          <div className="pt-2">
            <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Roadmap Modules
            </p>
            {UPCOMING_MODULES.map((m) => {
              const Icon = m.icon;
              return (
                <div
                  key={m.label}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-[var(--text-secondary)] opacity-75"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{m.label}</span>
                  </span>
                  <span className="text-[10px] font-medium shrink-0">
                    {m.phase}
                  </span>
                </div>
              );
            })}
          </div>
        </nav>

        <div className="shrink-0 border-t border-[var(--border-subtle)] p-3 flex items-center justify-between gap-2 bg-[var(--bg-surface)]">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[var(--text-primary)]">
              {user.fullName}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              Rank L{user.maxRank} · {user.scopeType}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleLogout()}
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 md:h-full md:overflow-hidden pb-20 md:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 md:static z-30 h-14 shrink-0 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur px-4 md:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <span className="md:hidden inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--brand-primary)] text-white text-xs font-bold shrink-0">
              {user.organizationName.slice(0, 2).toUpperCase()}
            </span>
            <h1 className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {activeNav?.label ?? "Workspace"}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusPill label={`Rank L${user.maxRank}`} tone="info" />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDark((d) => !d)}
              aria-label="Toggle color theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main className="flex-1 min-h-0 md:overflow-hidden p-4 md:p-6 flex flex-col">
          <div className="max-w-7xl w-full mx-auto min-w-0 flex-1 min-h-0 flex flex-col">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-around px-1"
      >
        {visibleNav.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = isNavActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 min-w-[52px] min-h-[44px] rounded-lg px-1.5 text-[11px] font-medium",
                active
                  ? "text-[var(--brand-primary)]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[60px]">{item.mobileLabel}</span>
            </Link>
          );
        })}
      </nav>

      {/* Idle Timeout Countdown Modal */}
      {idleWarningSec !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 shadow-xl">
            <h2 className="text-base font-semibold">Session Idle Warning</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)] tabular-nums">
              For security on shared terminals, you will be signed out in{" "}
              <strong className="text-[var(--text-primary)]">
                {idleWarningSec}s
              </strong>
              .
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => void handleLogout()}>
                Sign out now
              </Button>
              <Button onClick={() => setIdleWarningSec(null)}>
                Stay signed in
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
