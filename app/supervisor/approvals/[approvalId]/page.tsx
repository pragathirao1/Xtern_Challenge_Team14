// Approval Review — the most important supervisor page.
// Reads the frozen snapshot from approval.packet, falling back to
// order.triage / order.evidence when packet fields are missing.
// The supervisor makes a decision (Approve / More Info / Reject) from here.
"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useAppStore } from "@/store/useAppStore";
import type { EvidenceChecklistItem } from "@/types/domain";

// ── Helpers ───────────────────────────────────────────────────────────────────

function confidenceBadge(c: number) {
  const pct = Math.round(c * 100);
  const cls =
    c >= 0.85
      ? "text-emerald-700"
      : c >= 0.70
      ? "text-sky-700"
      : c >= 0.50
      ? "text-amber-700"
      : "text-rose-700";
  return <span className={`text-2xl font-bold ${cls}`}>{pct}%</span>;
}

function observationBadge(status: string) {
  if (status === "abnormal")
    return (
      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
        Abnormal
      </span>
    );
  if (status === "normal")
    return (
      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
        Normal
      </span>
    );
  if (status === "inconclusive")
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Inconclusive
      </span>
    );
  return (
    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
      Pending
    </span>
  );
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function ApprovalReviewPage({
  params
}: {
  params: Promise<{ approvalId: string }>;
}) {
  const { approvalId } = use(params);

  const { approvals, orders, technicians, logs, supervisorDecision } = useAppStore(
    (s) => ({
      approvals: s.approvals,
      orders: s.orders,
      technicians: s.technicians,
      logs: s.logs,
      supervisorDecision: s.supervisorDecision
    })
  );

  const [comment, setComment] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const approval = approvals.find((a) => a.id === approvalId);
  if (!approval) {
    return (
      <div className="p-6">
        <Link href="/supervisor/approvals" className="text-sm font-semibold text-brand-700 hover:underline">
          ← Back to Queue
        </Link>
        <p className="mt-4 text-sm text-slate-500">Approval not found.</p>
      </div>
    );
  }

  const order = orders.find((o) => o.id === approval.orderId);
  const tech = technicians.find((t) => t.id === order?.assignedTechnicianId);

  // Prefer packet data (frozen snapshot); fall back to live order data.
  const confidence =
    approval.packet.triage?.confidence ??
    order?.triage?.confidence ??
    0;

  const cost = approval.packet.costEstimate;

  // Full hypothesis objects come from the order's triage (for evidence details).
  // Labels come from the frozen packet to preserve the escalation snapshot.
  const frozenHypothesisLabels: string[] =
    approval.packet.triage?.hypotheses ?? [];

  // Get full triage data from order for evidence checklist details.
  const orderTriage = order?.triage;
  const evidenceChecklist: EvidenceChecklistItem[] =
    orderTriage?.evidenceChecklist ?? [];

  // Merge observation statuses from order.evidence into the checklist defs.
  const evidenceObservations = order?.evidence?.checklist ?? [];
  const mergedChecklist = evidenceChecklist.map((def) => {
    const obs = evidenceObservations.find((c) => c.id === def.id);
    return {
      ...def,
      observationStatus: obs?.observationStatus ?? def.observationStatus ?? "pending",
      technicianNote: obs?.technicianNote ?? def.technicianNote ?? ""
    };
  });

  // Decision log entries for this order (escalation-related, newest first).
  const orderLogs = logs
    .filter((l) => l.orderId === approval.orderId)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  const isPending = approval.status === "Pending";

  // ── Generate AI Summary ────────────────────────────────────────────────────
  const handleGenerateAiSummary = async () => {
    setAiLoading(true);
    setAiSummary(null);

    const packet = approval.packet;
    const prompt = [
      "Generate a concise supervisor review summary for the following diesel engine repair approval request.",
      "Use ONLY the data provided. Do not invent any new facts.",
      "",
      `Order: ${approval.orderId} | ${packet.orderSummary}`,
      `Escalation reason: ${approval.reason}`,
      `Estimated cost: $${cost.toLocaleString()}`,
      `Diagnostic confidence: ${Math.round(confidence * 100)}%`,
      `Fault family: ${packet.triage?.faultFamily ?? order?.triage?.faultFamily ?? "Unknown"}`,
      `Severity: ${packet.triage?.severity ?? order?.triage?.severity ?? "Unknown"}`,
      `Hypotheses: ${frozenHypothesisLabels.join("; ")}`,
      packet.triage?.summary ? `Triage summary: ${packet.triage.summary}` : "",
      `Evidence completion: ${packet.evidence?.completionPct ?? 0}% (${packet.evidence?.abnormalCount ?? 0} abnormal findings)`,
      `Parts: ${packet.parts?.candidateCount ?? 0} candidate parts, backorder risk: ${packet.parts?.backorderRisk ?? "Unknown"}`,
      "",
      "Provide: (1) a one-sentence situation summary, (2) key evidence findings, (3) a clear recommendation for the supervisor."
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const res = await fetch("/api/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemPrompt:
            "You are a senior diesel service supervisor assistant. Summarise repair approval requests clearly and concisely. Never invent facts.",
          prompt
        })
      });
      if (res.ok) {
        const data = (await res.json()) as { content?: string };
        setAiSummary(data.content ?? "Summary unavailable.");
      } else {
        setAiSummary("AI summary unavailable — review packet data directly.");
      }
    } catch {
      setAiSummary("AI summary unavailable — review packet data directly.");
    } finally {
      setAiLoading(false);
    }
  };

  // ── Supervisor Decision ────────────────────────────────────────────────────
  const handleDecision = async (
    decision: "Approved" | "Rejected" | "More Evidence"
  ) => {
    setDeciding(true);
    await supervisorDecision(approval.id, decision, comment.trim());
    setDeciding(false);
  };

  // ── Status badge ───────────────────────────────────────────────────────────
  const statusBadge = isPending ? (
    <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">
      Pending
    </span>
  ) : approval.status === "Approved" ? (
    <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">
      Approved
    </span>
  ) : approval.status === "Rejected" ? (
    <span className="rounded-full bg-rose-100 px-3 py-1 text-sm font-semibold text-rose-800">
      Rejected
    </span>
  ) : (
    <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">
      {approval.status}
    </span>
  );

  return (
    <div className="p-6">
      {/* Back */}
      <Link
        href="/supervisor/approvals"
        className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
        </svg>
        Back to Queue
      </Link>

      {/* Title row */}
      <div className="mt-4 flex items-center justify-between gap-4">
        <div>
          <h1 className="sf-display text-2xl font-semibold text-slate-900">
            Approval Review
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {approval.orderId} · {order?.vehicleId ?? "—"} · {order?.engineModel ?? "—"}
          </p>
        </div>
        {statusBadge}
      </div>

      {/* AI Summary button */}
      <div className="mt-4">
        <button
          type="button"
          onClick={handleGenerateAiSummary}
          disabled={aiLoading}
          className="inline-flex items-center gap-2 min-h-10 rounded-full border border-brand-300 bg-white px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/>
          </svg>
          {aiLoading ? "Generating…" : "Generate AI Summary"}
        </button>

        {aiSummary && (
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-slate-800 whitespace-pre-wrap">
            {aiSummary}
          </div>
        )}
      </div>

      {/* Main two-column layout */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* Left — diagnostic details */}
        <div className="space-y-5">
          {/* KPI cards */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm text-center">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Confidence
              </div>
              {confidenceBadge(confidence)}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm text-center">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Est. Cost
              </div>
              <div className="text-2xl font-bold text-slate-900">
                {cost > 0 ? `$${cost.toLocaleString()}` : "—"}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm text-center">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Technician
              </div>
              <div className="text-sm font-bold text-slate-900 leading-tight">
                {tech?.name ?? "—"}
              </div>
            </div>
          </div>

          {/* Diagnostic Hypotheses */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <svg className="h-4 w-4 text-brand-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
              </svg>
              Diagnostic Hypotheses
            </div>

            {frozenHypothesisLabels.length === 0 ? (
              <p className="text-sm text-slate-400">No hypotheses recorded.</p>
            ) : (
              frozenHypothesisLabels.map((label, idx) => {
                // Derive % from confidence: primary = confidence, secondary = remaining split
                const pct =
                  idx === 0
                    ? Math.round(confidence * 100)
                    : idx === 1
                    ? Math.round((1 - confidence) * 60)
                    : Math.round((1 - confidence) * 40);

                // Show evidence items under the primary hypothesis only
                const showEvidence = idx === 0 && mergedChecklist.length > 0;
                const faultFamily =
                  approval.packet.triage?.faultFamily ??
                  order?.triage?.faultFamily ??
                  "System";

                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                  >
                    {/* Hypothesis header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-brand-600 uppercase tracking-wide">
                          {faultFamily}
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-slate-900">
                          {label}
                        </div>
                      </div>
                      <span className={`shrink-0 text-sm font-bold ${idx === 0 ? "text-amber-600" : "text-slate-500"}`}>
                        {pct}%
                      </span>
                    </div>

                    {/* Evidence checklist items under primary hypothesis */}
                    {showEvidence && (
                      <div className="space-y-2">
                        {mergedChecklist.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <svg
                                  className={`h-4 w-4 shrink-0 ${item.observationStatus === "abnormal" ? "text-rose-500" : item.observationStatus === "normal" ? "text-emerald-500" : "text-slate-300"}`}
                                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                                >
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                                </svg>
                                <span className="text-sm font-medium text-slate-800">
                                  {item.title}
                                </span>
                              </div>
                              {observationBadge(item.observationStatus)}
                            </div>
                            {item.technicianNote && (
                              <div className="mt-1 ml-6 text-xs text-slate-500 italic">
                                {item.technicianNote}
                              </div>
                            )}
                            {item.whyItMatters && item.observationStatus === "pending" && (
                              <div className="mt-1 ml-6 text-xs text-slate-400">
                                {item.whyItMatters}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Decision log for this order */}
          {orderLogs.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-3 text-sm font-semibold text-slate-900">
                <svg className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7"/>
                </svg>
                Decision Log
              </div>
              <div className="text-xs text-slate-400 mb-3">Append-only audit trail of all actions</div>
              <div className="space-y-3">
                {orderLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                      {log.actorRole === "Supervisor"
                        ? "SV"
                        : log.actorRole === "Technician"
                        ? "T"
                        : "AI"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{log.action}</span>
                        <span className="text-xs text-slate-400">{relativeTime(log.timestamp)}</span>
                      </div>
                      <div className="text-xs text-slate-500">{log.actorRole}</div>
                      {log.outputs != null ? (
                        <div className="mt-0.5 text-xs text-slate-600">
                          {Object.values(log.outputs as Record<string, unknown>)
                            .slice(0, 2)
                            .map(String)
                            .join(" · ")}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right — Supervisor Decision panel */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sticky top-6">
            <div className="text-base font-semibold text-slate-900 mb-4">
              Supervisor Decision
            </div>

            {!isPending ? (
              // Already resolved
              <div className="space-y-3">
                <div className={`rounded-xl border p-3 text-sm font-semibold ${
                  approval.status === "Approved"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : approval.status === "Rejected"
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}>
                  Decision recorded: {approval.status}
                </div>
                {approval.supervisorComment && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <div className="text-xs font-semibold text-slate-500 mb-1">Comment</div>
                    <p className="text-sm text-slate-800">{approval.supervisorComment}</p>
                  </div>
                )}
                <Link
                  href="/supervisor/approvals"
                  className="block text-center text-sm font-semibold text-brand-700 hover:underline"
                >
                  ← Back to queue
                </Link>
              </div>
            ) : (
              // Pending — show decision form
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Comment <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    rows={3}
                    placeholder="Add notes for the technician… (not required)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleDecision("Approved")}
                  disabled={deciding}
                  className="flex w-full items-center justify-center gap-2 min-h-11 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/>
                  </svg>
                  Approve Repair
                </button>

                <button
                  type="button"
                  onClick={() => handleDecision("More Evidence")}
                  disabled={deciding}
                  className="flex w-full items-center justify-center gap-2 min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
                  </svg>
                  Request More Information
                </button>

                <button
                  type="button"
                  onClick={() => handleDecision("Rejected")}
                  disabled={deciding}
                  className="flex w-full items-center justify-center gap-2 min-h-11 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
                  </svg>
                  Reject
                </button>

                <p className="text-xs text-slate-400">
                  All decisions are logged and sent to the technician.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
