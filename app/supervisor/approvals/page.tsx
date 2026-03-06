// Supervisor Approval Queue — shows only pending approvals.
// Clicking a row opens the Approval Review page.
"use client";

import Link from "next/link";
import { useAppStore } from "@/store/useAppStore";

export default function SupervisorApprovalsPage() {
  const { approvals, orders, technicians } = useAppStore((s) => ({
    approvals: s.approvals,
    orders: s.orders,
    technicians: s.technicians
  }));

  const pending = approvals.filter((a) => a.status === "Pending");

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <h1 className="sf-display text-2xl font-semibold text-slate-900">
          Approval Queue
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Review escalated repair requests and diagnostic evidence
        </p>
      </div>

      {/* Pending section */}
      <div>
        <div className="mb-3 text-sm font-semibold text-slate-700">
          Pending ({pending.length})
        </div>

        {pending.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <div className="text-3xl">✓</div>
            <div className="mt-2 text-sm font-semibold text-slate-700">All caught up</div>
            <div className="mt-1 text-sm text-slate-400">No pending approvals right now.</div>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((approval) => {
              const order = orders.find((o) => o.id === approval.orderId);
              const tech = technicians.find(
                (t) => t.id === order?.assignedTechnicianId
              );
              const confidence =
                approval.packet.triage?.confidence ??
                order?.triage?.confidence ??
                null;
              const cost = approval.packet.costEstimate;

              return (
                <Link
                  key={approval.id}
                  href={`/supervisor/approvals/${approval.id}`}
                  className="block rounded-2xl border border-amber-200 bg-white px-5 py-4 shadow-sm transition hover:border-brand-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      {/* Order ID + status badge */}
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {approval.orderId}
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                          Pending
                        </span>
                      </div>

                      {/* Vehicle + tech */}
                      <div className="mt-0.5 text-xs text-slate-500">
                        {order
                          ? `${order.vehicleId} · ${order.engineModel} · Tech: ${tech?.name ?? "Unassigned"}`
                          : approval.packet.orderSummary}
                      </div>

                      {/* Escalation reason */}
                      <div className="mt-2 text-sm text-slate-700">
                        {approval.reason}
                      </div>
                    </div>

                    {/* Cost + confidence */}
                    <div className="shrink-0 text-right">
                      <div className="text-lg font-bold text-slate-900">
                        {cost > 0 ? `$ ${cost.toLocaleString()}` : "—"}
                      </div>
                      {confidence !== null && (
                        <div className="mt-1 flex items-center justify-end gap-1">
                          <svg className="h-3.5 w-3.5 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
                          </svg>
                          <span className={`text-xs font-semibold ${confidence < 0.7 ? "text-amber-700" : "text-emerald-700"}`}>
                            {Math.round(confidence * 100)}%
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Resolved section — compact list */}
      {(() => {
        const resolved = approvals.filter((a) => a.status !== "Pending");
        if (resolved.length === 0) return null;
        return (
          <div>
            <div className="mb-3 text-sm font-semibold text-slate-500">
              Resolved ({resolved.length})
            </div>
            <div className="space-y-2">
              {resolved.map((approval) => {
                const order = orders.find((o) => o.id === approval.orderId);
                const tone =
                  approval.status === "Approved"
                    ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                    : approval.status === "Rejected"
                    ? "text-rose-700 bg-rose-50 border-rose-200"
                    : "text-slate-700 bg-slate-50 border-slate-200";

                return (
                  <div
                    key={approval.id}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 ${tone}`}
                  >
                    <div>
                      <div className="text-sm font-semibold">{approval.orderId}</div>
                      <div className="text-xs opacity-75">
                        {order?.vehicleId ?? "—"} · {order?.engineModel ?? "—"}
                      </div>
                    </div>
                    <span className="rounded-full border px-2 py-0.5 text-xs font-semibold">
                      {approval.status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
