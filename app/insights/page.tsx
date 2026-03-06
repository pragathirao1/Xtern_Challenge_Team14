// /insights - Manager metrics
"use client";

import { useMemo } from "react";
import { Card } from "@/components/common/Card";
import { Badge } from "@/components/common/Badge";
import { useAppStore } from "@/store/useAppStore";

export default function InsightsPage() {
  const { orders, approvals, parts, exportAllLogs } = useAppStore(
    (state) => ({
      orders: state.orders,
      approvals: state.approvals,
      parts: state.parts,
      exportAllLogs: state.exportAllLogs
    })
  );

  const kpis = useMemo(() => {
    const byStatus: Record<string, number> = {};
    for (const o of orders) {
      byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
    }

    const approvalCounts: Record<string, number> = {};
    for (const a of approvals) {
      approvalCounts[a.status] = (approvalCounts[a.status] ?? 0) + 1;
    }

    const backorderParts = parts.filter(
      (p) => p.availability === "Backorder"
    ).length;

    return { byStatus, approvalCounts, backorderParts };
  }, [orders, approvals, parts]);

  const handleExportAll = () => {
    const data = exportAllLogs();
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "serviceflow-all-logs.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="page-container space-y-4">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="sf-display text-3xl font-semibold tracking-tight text-slate-900">
            Insights (Manager)
          </h1>
          <p className="mt-1 text-sm text-slate-700">
            Lightweight view of flow health and backorder risk.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportAll}
          className="min-h-11 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
        >
          Export All Logs
        </button>
      </header>

      {/* KPI cards */}
      <div className="grid gap-3 md:grid-cols-3">
        <Card title="Orders by Status">
          <div className="space-y-2 text-sm">
            {Object.entries(kpis.byStatus).map(([status, count]) => (
              <div
                key={status}
                className="flex items-center justify-between text-slate-800"
              >
                <span>{status}</span>
                <span className="font-mono text-sm text-slate-700">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Approvals">
          <div className="space-y-2 text-sm">
            {Object.entries(kpis.approvalCounts).map(([status, count]) => (
              <div
                key={status}
                className="flex items-center justify-between text-slate-800"
              >
                <span>{status}</span>
                <span className="font-mono text-sm text-slate-700">
                  {count}
                </span>
              </div>
            ))}
            {Object.keys(kpis.approvalCounts).length === 0 && (
              <p className="text-sm text-slate-700">
                No approvals yet – they will show as technicians request them.
              </p>
            )}
          </div>
        </Card>

        <Card title="Backorders">
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span>Parts on backorder</span>
              <Badge tone="danger">{kpis.backorderParts}</Badge>
            </div>
            <p className="text-sm text-slate-700">
              This is synthetic, but helps tell the story of supply risk.
            </p>
          </div>
        </Card>
      </div>

      {/* Simple orders table */}
      <Card title="Orders Overview">
        <div className="overflow-x-auto text-xs">
          <table className="min-w-full text-left">
            <thead className="border-b border-slate-300 bg-slate-100">
              <tr>
                <th className="px-2 py-1 font-medium text-slate-800">Order</th>
                <th className="px-2 py-1 font-medium text-slate-800">Vehicle</th>
                <th className="px-2 py-1 font-medium text-slate-800">Status</th>
                <th className="px-2 py-1 font-medium text-slate-800">Urgency</th>
                <th className="px-2 py-1 font-medium text-slate-800">Source</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {orders.map((o) => (
                <tr
                  key={o.id}
                  className="border-b border-slate-200 text-slate-900"
                >
                  <td className="px-2 py-1 font-mono text-sm text-slate-700">
                    {o.id}
                  </td>
                  <td className="px-2 py-1">
                    <div className="font-medium">{o.vehicleId}</div>
                    <div className="text-sm text-slate-600">
                      {o.engineModel}
                    </div>
                  </td>
                  <td className="px-2 py-1 text-sm text-slate-700">
                    {o.status}
                  </td>
                  <td className="px-2 py-1 text-sm text-slate-700">
                    {o.urgency}
                  </td>
                  <td className="px-2 py-1 text-sm text-slate-700">
                    {o.sourceMode}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </main>
  );
}

