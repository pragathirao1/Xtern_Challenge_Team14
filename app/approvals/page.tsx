// /approvals — Technician view: track approval requests sent to the supervisor.
// Technicians can see the status, send a reminder, or open a chat thread.
"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "@/components/common/Card";
import { Badge } from "@/components/common/Badge";
import { useAppStore } from "@/store/useAppStore";

export default function ApprovalsPage() {
  const { approvals } = useAppStore((state) => ({
    approvals: state.approvals
  }));

  const [selectedId, setSelectedId] = useState(approvals[0]?.id ?? null);

  // Mock "reminder sent" and "chat open" per approval id.
  const [remindedIds, setRemindedIds] = useState<Set<string>>(new Set());
  const [chatOpen, setChatOpen] = useState<string | null>(null);
  const [chatMessage, setChatMessage] = useState("");
  const [chatThreads, setChatThreads] = useState<Record<string, string[]>>({});

  const sortedApprovals = [...approvals].sort((a, b) => {
    if (a.status === "Pending" && b.status !== "Pending") return -1;
    if (a.status !== "Pending" && b.status === "Pending") return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const selected =
    sortedApprovals.find((a) => a.id === selectedId) ??
    sortedApprovals[0] ??
    null;

  const handleRemind = (id: string) => {
    setRemindedIds((prev) => new Set([...prev, id]));
    // In a real app this would call an API/push notification.
  };

  const handleSendChatMessage = (id: string) => {
    if (!chatMessage.trim()) return;
    setChatThreads((prev) => ({
      ...prev,
      [id]: [...(prev[id] ?? []), chatMessage.trim()]
    }));
    setChatMessage("");
  };

  const statusTone = (status: string) => {
    if (status === "Approved") return "success" as const;
    if (status === "Rejected") return "danger" as const;
    if (status === "Pending") return "warning" as const;
    return "default" as const;
  };

  return (
    <main className="page-container space-y-4">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="sf-display text-3xl font-semibold tracking-tight text-slate-900">
            Approval Requests
          </h1>
          <p className="mt-1 text-sm text-slate-700">
            Orders you have sent for supervisor approval. Track status, send reminders, or message the supervisor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="warning">
            Pending: {approvals.filter((a) => a.status === "Pending").length}
          </Badge>
          <Badge tone="success">
            Approved: {approvals.filter((a) => a.status === "Approved").length}
          </Badge>
        </div>
      </header>

      {sortedApprovals.length === 0 ? (
        <Card title="No Requests Yet">
          <p className="text-sm text-slate-500">
            When you request supervisor approval from a service order, it will appear here.
          </p>
          <Link
            href="/orders"
            className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline"
          >
            ← Back to Orders
          </Link>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {/* Request list */}
          <Card title="Sent Requests">
            <div className="space-y-2 text-xs">
              {sortedApprovals.map((a) => {
                const active = selected?.id === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedId(a.id)}
                    className="block w-full text-left"
                  >
                    <div
                      className={`rounded-xl border px-3 py-2.5 transition ${
                        active
                          ? "border-brand-300 bg-brand-50"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-xs text-slate-500">
                            {a.orderId}
                          </div>
                          <div className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                            {a.reason}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {new Date(a.createdAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit"
                            })}
                          </div>
                        </div>
                        <Badge tone={statusTone(a.status)}>{a.status}</Badge>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Detail panel */}
          {selected ? (
            <div className="space-y-4">
              {/* Status card */}
              <Card title="Request Details" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Order ID
                    </div>
                    <Link
                      href={`/workspace/${selected.orderId}`}
                      className="mt-0.5 font-mono text-sm font-semibold text-brand-700 hover:underline"
                    >
                      {selected.orderId}
                    </Link>
                  </div>
                  <Badge tone={statusTone(selected.status)}>
                    {selected.status}
                  </Badge>
                </div>

                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Reason Submitted
                  </div>
                  <p className="mt-1 text-sm text-slate-800">
                    {selected.packet.approvalReason ?? selected.reason}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Order Summary
                    </div>
                    <p className="mt-1 text-sm text-slate-800">
                      {selected.packet.orderSummary}
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Estimated Cost
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      ${selected.packet.costEstimate.toFixed(0)}
                    </p>
                  </div>
                </div>

                {selected.supervisorComment && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                      Supervisor Comment
                    </div>
                    <p className="mt-1 text-sm text-slate-800">
                      {selected.supervisorComment}
                    </p>
                  </div>
                )}

                {/* Technician actions */}
                {selected.status === "Pending" && (
                  <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                    <button
                      type="button"
                      onClick={() => handleRemind(selected.id)}
                      disabled={remindedIds.has(selected.id)}
                      className={`min-h-11 rounded-full px-5 py-2 text-sm font-semibold transition ${
                        remindedIds.has(selected.id)
                          ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                          : "border border-brand-300 bg-white text-brand-700 hover:bg-brand-50"
                      }`}
                    >
                      {remindedIds.has(selected.id) ? "Reminder Sent ✓" : "Send Reminder"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setChatOpen(chatOpen === selected.id ? null : selected.id)
                      }
                      className="min-h-11 rounded-full bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-500"
                    >
                      {chatOpen === selected.id ? "Close Chat" : "Chat with Supervisor"}
                    </button>
                  </div>
                )}

                {/* Approved — prominent CTA to continue the repair */}
                {selected.status === "Approved" && (
                  <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <div className="flex items-center gap-2 text-sm text-emerald-800">
                      <svg className="h-4 w-4 shrink-0 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/>
                      </svg>
                      <span className="font-semibold">Approved.</span> Supervisor has signed off. You can now proceed with the repair.
                    </div>
                    <Link
                      href={`/workspace/${selected.orderId}`}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 transition"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 4.5l7.5 7.5-7.5 7.5m-6-15l7.5 7.5-7.5 7.5"/>
                      </svg>
                      Continue Repair
                    </Link>
                  </div>
                )}

                {/* Rejected */}
                {selected.status === "Rejected" && (
                  <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
                    <div className="flex items-center gap-2 text-sm text-rose-800">
                      <svg className="h-4 w-4 shrink-0 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
                      </svg>
                      <span className="font-semibold">Not approved.</span> Review the supervisor comment and update your findings.
                    </div>
                    <Link
                      href={`/workspace/${selected.orderId}`}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-rose-300 bg-white px-5 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 transition"
                    >
                      Review Order
                    </Link>
                  </div>
                )}

                {/* More evidence requested */}
                {selected.status === "More Evidence" && (
                  <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="flex items-start gap-2 text-sm text-amber-900">
                      <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
                      </svg>
                      <span><span className="font-semibold">More evidence needed.</span> Supervisor wants additional checks before approving. Return to the order and complete the evidence checklist.</span>
                    </div>
                    <Link
                      href={`/workspace/${selected.orderId}`}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-amber-500 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-400 transition"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"/>
                      </svg>
                      Add More Evidence
                    </Link>
                  </div>
                )}
              </Card>

              {/* Chat panel */}
              {chatOpen === selected.id && (
                <Card title="Chat with Supervisor" className="space-y-3">
                  <div className="min-h-[120px] space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    {(chatThreads[selected.id] ?? []).length === 0 ? (
                      <p className="text-xs text-slate-400 italic">
                        No messages yet. Send a message to the supervisor below.
                      </p>
                    ) : (
                      (chatThreads[selected.id] ?? []).map((msg, i) => (
                        <div
                          key={i}
                          className="flex justify-end"
                        >
                          <div className="max-w-[80%] rounded-xl rounded-br-sm bg-brand-600 px-3 py-2 text-sm text-white">
                            {msg}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatMessage}
                      onChange={(e) => setChatMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSendChatMessage(selected.id);
                        }
                      }}
                      placeholder="Type a message…"
                      className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                    />
                    <button
                      type="button"
                      onClick={() => handleSendChatMessage(selected.id)}
                      disabled={!chatMessage.trim()}
                      className="min-h-11 rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50"
                    >
                      Send
                    </button>
                  </div>
                </Card>
              )}
            </div>
          ) : (
            <Card title="Details">
              <p className="text-xs text-slate-500">
                Select a request on the left to view details.
              </p>
            </Card>
          )}
        </div>
      )}
    </main>
  );
}
