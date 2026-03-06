// Supervisor Team Management page.
// Shows each technician's workload, certifications, and current assignments.
// Data comes from the store — no new data is generated here.
"use client";

import { useAppStore } from "@/store/useAppStore";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Border + background colour based on workload and status. */
function cardBorderClass(workloadScore: number, status: string): string {
  if (status === "OffShift") return "border-slate-200";
  if (workloadScore >= 75) return "border-rose-300";
  if (workloadScore >= 50) return "border-amber-300";
  return "border-emerald-300";
}

/** Header background tint for the avatar area. */
function avatarBgClass(workloadScore: number, status: string): string {
  if (status === "OffShift") return "bg-slate-700";
  if (workloadScore >= 75) return "bg-rose-700";
  if (workloadScore >= 50) return "bg-amber-600";
  return "bg-emerald-700";
}

/** Workload progress bar colour. */
function barColor(score: number): string {
  if (score >= 75) return "bg-rose-500";
  if (score >= 50) return "bg-amber-400";
  return "bg-emerald-500";
}

/** Status badge colour. */
function statusBadge(status: string) {
  if (status === "Busy")
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Busy
      </span>
    );
  if (status === "OffShift")
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
        Off Duty
      </span>
    );
  return (
    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
      Available
    </span>
  );
}

/** Order status label used in assignment list. */
function orderStatusLabel(status: string): string {
  const map: Record<string, string> = {
    "In Progress": "In Diagnostics",
    "Pending Approval": "Approved",
    "Needs More Evidence": "Needs More Evidence",
    Assigned: "Assigned",
    New: "New",
    Closed: "Completed"
  };
  return map[status] ?? status;
}

/** Colour class for the order status label. */
function orderStatusColor(status: string): string {
  if (status === "Closed") return "text-emerald-700";
  if (status === "Pending Approval") return "text-blue-700";
  if (status === "Needs More Evidence") return "text-amber-700";
  return "text-slate-500";
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function SupervisorTeamPage() {
  const { technicians, orders } = useAppStore((s) => ({
    technicians: s.technicians,
    orders: s.orders
  }));

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <h1 className="sf-display text-2xl font-semibold text-slate-900">
          Team Management
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Monitor technician availability and performance
        </p>
      </div>

      {/* Grid of technician cards */}
      <div className="grid gap-5 sm:grid-cols-2">
        {technicians.map((tech) => {
          // Derive assignment counts directly from service orders.
          const assigned = orders.filter(
            (o) => o.assignedTechnicianId === tech.id
          );
          const activeAssignments = assigned.filter((o) => o.status !== "Closed");
          const completedCount = assigned.filter(
            (o) => o.status === "Closed"
          ).length;

          const border = cardBorderClass(tech.workloadScore, tech.status);
          const avatarBg = avatarBgClass(tech.workloadScore, tech.status);

          // Avatar initials
          const initials = tech.name
            .split(" ")
            .map((n) => n[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();

          // Technician code: use the numeric part of the ID if available,
          // otherwise fall back to a short hash.
          const techCode = tech.id.replace("tech-", "T-").toUpperCase();

          return (
            <div
              key={tech.id}
              className={`rounded-2xl border-2 bg-white p-5 shadow-sm ${border}`}
            >
              {/* Card header — name + avatar */}
              <div className="flex items-center gap-3 mb-4">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarBg}`}
                >
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-semibold text-slate-900 truncate">
                      {tech.name}
                    </span>
                    {statusBadge(tech.status)}
                  </div>
                  <div className="text-xs text-slate-500">{techCode}</div>
                </div>
              </div>

              {/* KPI row */}
              <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-xl border border-slate-100 bg-slate-50 mb-4">
                <KpiCell label="Workload" value={`${tech.workloadScore}%`} />
                <KpiCell label="Active" value={activeAssignments.length} />
                <KpiCell label="Completed" value={completedCount} />
              </div>

              {/* Workload bar */}
              <div className="mb-4">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${barColor(tech.workloadScore)}`}
                    style={{ width: `${tech.workloadScore}%` }}
                  />
                </div>
              </div>

              {/* Certifications */}
              {tech.certifications.length > 0 && (
                <div className="mb-4">
                  <div className="mb-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    Certifications
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tech.certifications.map((cert) => (
                      <span
                        key={cert}
                        className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700"
                      >
                        {cert}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Current Assignments */}
              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Current Assignments
                </div>
                {activeAssignments.length === 0 ? (
                  <div className="text-sm text-slate-400 italic">No active assignments</div>
                ) : (
                  <div className="space-y-1.5">
                    {activeAssignments.map((order) => (
                      <div
                        key={order.id}
                        className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <span className="text-sm font-semibold text-slate-800">
                          {order.id}
                        </span>
                        <span className={`text-xs font-semibold ${orderStatusColor(order.status)}`}>
                          {orderStatusLabel(order.status)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function KpiCell({
  label,
  value
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="flex flex-col items-center py-2.5">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 text-base font-bold text-slate-900">{value}</div>
    </div>
  );
}
