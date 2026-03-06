"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/store/useAppStore";

// Navigation links per role.
const DEFAULT_LINKS = [
  { href: "/orders", label: "Tickets" },
  { href: "/approvals", label: "Approvals" },
  { href: "/insights", label: "Insights" }
];

const SUPERVISOR_LINKS = [
  {
    href: "/supervisor",
    label: "Overview",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
      </svg>
    )
  },
  {
    href: "/supervisor/approvals",
    label: "Approvals",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
      </svg>
    )
  },
  {
    href: "/supervisor/team",
    label: "Team",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/>
      </svg>
    )
  }
];

export function SidebarNav() {
  const pathname = usePathname();
  const { role, approvals } = useAppStore((s) => ({
    role: s.role,
    approvals: s.approvals
  }));

  const isSupervisor = role === "Supervisor";
  const pendingCount = approvals.filter((a) => a.status === "Pending").length;

  if (isSupervisor) {
    return (
      <aside className="hidden w-56 flex-shrink-0 flex-col border-r border-slate-200 bg-white shadow-sm md:flex">
        {/* Brand */}
        <div className="border-b border-slate-100 px-4 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white text-sm font-bold">
              SF
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">ServiceFlow</div>
              <div className="text-xs text-slate-500">AI-Assisted Diesel Service</div>
            </div>
          </div>
        </div>

        {/* Role badge */}
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2">
            <div className="h-2 w-2 rounded-full bg-emerald-300" />
            <span className="text-sm font-semibold text-white">Supervisor</span>
          </div>
        </div>

        {/* Supervisor nav */}
        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {SUPERVISOR_LINKS.map((link) => {
            const active =
              link.href === "/supervisor"
                ? pathname === "/supervisor"
                : pathname.startsWith(link.href);

            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {link.icon}
                  {link.label}
                </div>
                {link.label === "Approvals" && pendingCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800">
                    {pendingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </aside>
    );
  }

  // Default nav for non-supervisor roles (dashboard view).
  return (
    <aside className="hidden w-56 flex-shrink-0 border-r border-slate-200 bg-white p-4 shadow-sm md:block">
      <div className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Navigation
      </div>
      <div className="space-y-1 text-sm">
        {DEFAULT_LINKS.map((link) => {
          const active = pathname.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center justify-between rounded-lg px-3 py-2 font-medium ${
                active
                  ? "bg-brand-50 text-brand-700"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>{link.label}</span>
            </Link>
          );
        })}
      </div>
    </aside>
  );
}
