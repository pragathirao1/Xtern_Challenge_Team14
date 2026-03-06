// Supervisor Overview — KPIs, pending approvals, team workload, decision log.
// All data is read from the Zustand store — no data is generated here.
"use client";

import Link from "next/link";
import { useAppStore } from "@/store/useAppStore";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Format ISO timestamp as a short relative string, e.g. "2h ago". */
function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** Pick a colour class for the workload progress bar. */
function workloadColor(score: number): string {
  if (score >= 80) return "bg-rose-500";
  if (score >= 60) return "bg-amber-400";
  return "bg-emerald-500";
}

/** Map actor role to a small coloured avatar. */
function actorAvatar(role: string) {
  const map: Record<string, { bg: string; initials: string }> = {
    Technician: { bg: "bg-amber-500", initials: "T" },
    Supervisor: { bg: "bg-brand-600", initials: "SV" },
    "Service Rep": { bg: "bg-slate-500", initials: "SR" },
    "AI Triage Agent": { bg: "bg-sky-500", initials: "AI" },
    "AI Approval Agent": { bg: "bg-indigo-500", initials: "AA" },
    "AI Documentation Agent": { bg: "bg-violet-500", initials: "AD" }
  };
  const entry = map[role] ?? { bg: "bg-slate-400", initials: "??" };
  return (
    <div
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${entry.bg}`}
    >
      {entry.initials}
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SupervisorOverviewPage() {
  const { approvals, orders, technicians, logs } = useAppStore((s) => ({
    approvals: s.approvals,
    orders: s.orders,
    technicians: s.technicians,
    logs: s.logs
  }));

  // ── KPI calculations ────────────────────────────────────────────────────────
  const pendingApprovals = approvals.filter((a) => a.status === "Pending");
  const activeOrders = orders.filter((o) => o.status !== "Closed");
  const activeTechnicians = technicians.filter((t) => t.status === "Busy");

  // Average resolution time from closed orders that have a timeSpentMinutes value.
  const closedWithTime = orders.filter(
    (o) => o.status === "Closed" && (o.closeout?.timeSpentMinutes ?? 0) > 0
  );
  const avgResolutionHrs =
    closedWithTime.length > 0
      ? (
          closedWithTime.reduce(
            (sum, o) => sum + (o.closeout?.timeSpentMinutes ?? 0),
            0
          ) /
          closedWithTime.length /
          60
        ).toFixed(1)
      : "—";

  // ── Sorted decision log (newest first, cap at 10 for overview) ──────────────
  const recentLogs = [...logs]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 10);

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <h1 className="sf-display text-2xl font-semibold text-slate-900">
          Supervisor Overview
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Monitor operations, approve escalations, and review team performance
        </p>
      </div>

      {/* ── KPI cards ─────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          label="Pending Approvals"
          value={pendingApprovals.length}
          tone="warning"
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
            </svg>
          }
        />
        <KpiCard
          label="Active Orders"
          value={activeOrders.length}
          tone="brand"
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"/>
            </svg>
          }
        />
        <KpiCard
          label="Active Technicians"
          value={activeTechnicians.length}
          tone="emerald"
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/>
            </svg>
          }
        />
        <KpiCard
          label="Avg Resolution"
          value={`${avgResolutionHrs}h`}
          tone="violet"
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
            </svg>
          }
        />
      </div>

      {/* ── Pending Approvals panel ────────────────────────────────────────── */}
      <Section
        title="Pending Approvals"
        icon={<span className="text-amber-500">⚠</span>}
        action={<Link href="/supervisor/approvals" className="text-sm font-semibold text-brand-700 hover:underline">View All</Link>}
      >
        {pendingApprovals.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No pending approvals.</p>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((approval) => {
              const order = orders.find((o) => o.id === approval.orderId);
              const tech = technicians.find(
                (t) => t.id === order?.assignedTechnicianId
              );
              const confidence = approval.packet.triage?.confidence
                ?? order?.triage?.confidence
                ?? null;
              const cost = approval.packet.costEstimate;

              return (
                <Link
                  key={approval.id}
                  href={`/supervisor/approvals/${approval.id}`}
                  className="block rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 transition hover:border-amber-300 hover:bg-amber-50"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {approval.orderId}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {order
                          ? `${order.vehicleId} · ${order.engineModel} · Tech: ${tech?.name ?? "Unassigned"}`
                          : approval.packet.orderSummary}
                      </div>
                      <div className="mt-1.5 text-sm text-slate-700">
                        {approval.reason}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-base font-bold text-slate-900">
                        {cost > 0 ? `$${cost.toLocaleString()}` : "—"}
                      </div>
                      {cost > 0 && <div className="text-xs text-slate-500">Est. Cost</div>}
                      {confidence !== null && (
                        <div className={`mt-1 text-xs font-semibold ${confidence < 0.7 ? "text-amber-700" : "text-emerald-700"}`}>
                          {Math.round(confidence * 100)}% confidence
                        </div>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Section>

      {/* ── Team Workload ──────────────────────────────────────────────────── */}
      <Section
        title="Team Workload"
        icon={
          <svg className="h-4 w-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/>
          </svg>
        }
      >
        <div className="space-y-3">
          {technicians.map((tech) => {
            const activeCount = orders.filter(
              (o) => o.assignedTechnicianId === tech.id && o.status !== "Closed"
            ).length;

            const statusLabel =
              tech.status === "Busy"
                ? "Busy"
                : tech.status === "OffShift"
                ? "Off Duty"
                : "Available";

            const statusColor =
              tech.status === "Busy"
                ? "bg-amber-100 text-amber-800"
                : tech.status === "OffShift"
                ? "bg-slate-100 text-slate-500"
                : "bg-emerald-100 text-emerald-800";

            // Avatar initials
            const initials = tech.name
              .split(" ")
              .map((n) => n[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();

            return (
              <div key={tech.id} className="flex items-center gap-3">
                {/* Avatar */}
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">
                  {initials}
                </div>

                {/* Name + bar */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800 truncate">{tech.name}</span>
                    <span className="ml-2 shrink-0 font-semibold text-slate-700">
                      {tech.workloadScore}%
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${workloadColor(tech.workloadScore)}`}
                      style={{ width: `${tech.workloadScore}%` }}
                    />
                  </div>
                </div>

                {/* Status badge */}
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${statusColor}`}>
                  {statusLabel}
                </span>
              </div>
            );
          })}
        </div>
      </Section>

      {/* ── Decision Log ──────────────────────────────────────────────────── */}
      <Section
        title="Decision Log"
        icon={
          <svg className="h-4 w-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"/>
          </svg>
        }
        subtitle="Append-only audit trail of all actions"
      >
        {recentLogs.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No log entries yet.</p>
        ) : (
          <div className="space-y-3">
            {recentLogs.map((log) => (
              <div key={log.id} className="flex items-start gap-3">
                {actorAvatar(log.actorRole)}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900">
                      {log.action}
                    </span>
                    <span className="text-xs text-slate-400">
                      {relativeTime(log.timestamp)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{log.actorRole}</div>
                  {log.outputs != null ? (
                    <div className="mt-0.5 text-xs text-slate-600">
                      {Object.entries(log.outputs as Record<string, unknown>)
                        .slice(0, 2)
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(" · ")}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function KpiCard({
  label,
  value,
  tone,
  icon
}: {
  label: string;
  value: string | number;
  tone: "warning" | "brand" | "emerald" | "violet";
  icon: React.ReactNode;
}) {
  const colors: Record<string, string> = {
    warning: "bg-amber-50 border-amber-200 text-amber-600",
    brand: "bg-blue-50 border-blue-200 text-blue-600",
    emerald: "bg-emerald-50 border-emerald-200 text-emerald-600",
    violet: "bg-violet-50 border-violet-200 text-violet-600"
  };
  return (
    <div className={`rounded-2xl border bg-white p-4 shadow-sm`}>
      <div className={`mb-2 flex h-9 w-9 items-center justify-center rounded-xl border ${colors[tone]}`}>
        {icon}
      </div>
      <div className="text-2xl font-bold text-slate-900">{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{label}</div>
    </div>
  );
}

function Section({
  title,
  subtitle,
  icon,
  action,
  children
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <div>
            <div className="text-base font-semibold text-slate-900">{title}</div>
            {subtitle && <div className="text-xs text-slate-500">{subtitle}</div>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
