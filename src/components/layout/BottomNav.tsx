"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/store/useAppStore";

const DEFAULT_LINKS = [
  { href: "/orders", label: "Tickets" },
  { href: "/approvals", label: "Approvals" },
  { href: "/insights", label: "Insights" }
];

const SUPERVISOR_LINKS = [
  { href: "/supervisor", label: "Overview", exact: true },
  { href: "/supervisor/approvals", label: "Approvals", exact: false },
  { href: "/supervisor/team", label: "Team", exact: false }
];

export function BottomNav() {
  const pathname = usePathname();
  const role = useAppStore((s) => s.role);

  const links =
    role === "Supervisor"
      ? SUPERVISOR_LINKS.map((l) => ({ ...l }))
      : DEFAULT_LINKS.map((l) => ({ ...l, exact: false }));

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 shadow-[0_-2px_10px_rgba(0,0,0,0.05)] backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2.5 text-sm sm:px-6 lg:px-8">
        {links.map((link) => {
          const active =
            "exact" in link && link.exact
              ? pathname === link.href
              : pathname.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex min-h-11 flex-1 items-center justify-center text-center font-semibold ${
                active ? "text-brand-600" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span
                className={`inline-flex flex-col items-center gap-0.5 rounded-full px-4 py-2 ${
                  active ? "bg-brand-50" : ""
                }`}
              >
                <span>{link.label}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
