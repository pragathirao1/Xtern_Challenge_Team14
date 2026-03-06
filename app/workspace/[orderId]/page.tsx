"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/common/Card";
import { Badge } from "@/components/common/Badge";
import { useAppStore } from "@/store/useAppStore";
import type { CloseoutInfo, ServiceOrder } from "@/types/domain";

type WorkspacePageProps = {
  params: Promise<{ orderId: string }>;
};

type WorkflowStep = "diagnostics" | "evidence" | "parts" | "review" | "complete";

type AdditionalMeasurement = {
  id: string;
  type: string;
  reading: string;
  createdAt: string;
};

type EvidenceStatus = "pending" | "normal" | "abnormal" | "inconclusive" | "not_checked";

type EvidenceChecklistState = {
  id: string;
  status: EvidenceStatus;
  technicianNote: string;
};

function buildInitialCloseout(order: ServiceOrder | null): CloseoutInfo {
  if (order?.closeout) return order.closeout;
  return {
    complaint: order?.symptomSummary ?? "",
    cause: "",
    correction: "",
    partsUsedIds: [],
    timeSpentMinutes: 0,
    cccDraft: ""
  };
}

function likelihoodToPercent(likelihood: "Low" | "Medium" | "High"): number {
  if (likelihood === "High") return 75;
  if (likelihood === "Medium") return 45;
  return 25;
}

function clampInt(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export default function WorkspacePage({ params }: WorkspacePageProps) {
  const { orderId } = use(params);

  const router = useRouter();

  const {
    role,
    offline,
    orders,
    partsCatalog,
    runTriage,
    updateEvidence,
    checkParts,
    saveSelectedParts,
    requestApproval,
    queueApprovalOffline,
    generateCccDraft,
    closeOrder
  } = useAppStore((state) => ({
    role: state.role,
    offline: state.offline,
    orders: state.orders,
    partsCatalog: state.parts,
    runTriage: state.runTriage,
    updateEvidence: state.updateEvidence,
    checkParts: state.checkParts,
    saveSelectedParts: state.saveSelectedParts,
    requestApproval: state.requestApproval,
    queueApprovalOffline: state.queueApprovalOffline,
    generateCccDraft: state.generateCccDraft,
    closeOrder: state.closeOrder
  }));

  const order = orders.find((o) => o.id === orderId) ?? null;

  const [currentStep, setCurrentStep] = useState<WorkflowStep>("diagnostics");

  // Diagnostics inputs (matches screenshot UX)
  const [spnCode, setSpnCode] = useState(order?.codes?.spn ?? "");
  const [fmiCode, setFmiCode] = useState(order?.codes?.fmi ?? "");
  const [observations, setObservations] = useState("");

  // Evidence
  const [evidenceNotes, setEvidenceNotes] = useState("");
  const [evidenceChecklist, setEvidenceChecklist] = useState<
    EvidenceChecklistState[]
  >([]);
  const [additionalMeasurements, setAdditionalMeasurements] = useState<
    AdditionalMeasurement[]
  >([]);
  const [measurementType, setMeasurementType] = useState("");
  const [measurementReading, setMeasurementReading] = useState("");

  // Parts
  const [selectedPartIds, setSelectedPartIds] = useState<string[]>([]);
  const [partsSearch, setPartsSearch] = useState("");

  // Complete
  const [repairTimeHours, setRepairTimeHours] = useState<number>(2.5);
  const [closeoutDraft, setCloseoutDraft] = useState<CloseoutInfo>(
    buildInitialCloseout(order)
  );
  const [cccPolishing, setCccPolishing] = useState(false);
  const [technicianNotes, setTechnicianNotes] = useState(
    order?.closeout?.technicianFinalNotes ?? ""
  );
  const [finalRepairAction, setFinalRepairAction] = useState(
    order?.closeout?.finalRepairAction ?? ""
  );

  // Optional assistant (kept as a helper, but UI mirrors screenshots)
  const [llmSuggestion, setLlmSuggestion] = useState<string | null>(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  // Per-item LLM explanations for the evidence checklist (keyed by checklist item id)
  const [checklistExplanations, setChecklistExplanations] = useState<
    Record<string, string>
  >({});
  const [checklistEnriching, setChecklistEnriching] = useState(false);

  // Loading state while runTriage is awaited
  const [triageLoading, setTriageLoading] = useState(false);

  // Loading state while escalation request is being submitted
  const [escalating, setEscalating] = useState(false);

  // Tracks whether the initial step has been restored from the order's persisted
  // state. After the first restore we leave navigation entirely to user actions
  // so that running diagnosis doesn't auto-jump away from the diagnostics page.
  const stepRestoredRef = useRef(false);

  useEffect(() => {
    if (stepRestoredRef.current) return; // only run once on mount
    if (!order) return;

    stepRestoredRef.current = true;

    if (!order.triage) {
      setCurrentStep("diagnostics");
      return;
    }
    if (!order.evidence) {
      setCurrentStep("evidence");
      return;
    }
    if (!order.parts) {
      setCurrentStep("parts");
      return;
    }
    if (order.status === "Closed" || order.closeout) {
      setCurrentStep("complete");
      return;
    }
    // When the supervisor requests more evidence, send the technician straight
    // back to the Evidence step so they can fill in additional checks.
    if (order.status === "Needs More Evidence") {
      setCurrentStep("evidence");
      return;
    }
    // Default: land on Review (covers "In Progress" after supervisor approval,
    // "Pending Approval" if the technician re-opens the ticket, etc.)
    setCurrentStep("review");
  }, [order]);

  // Restore the technician's part selections that were persisted to the order.
  // This runs once after mount so that the selections survive a page reload or
  // re-open from the Approvals page after supervisor approval.
  const partsRestoredRef = useRef(false);
  useEffect(() => {
    if (partsRestoredRef.current) return;
    if (!order?.parts?.selectedPartIds?.length) return;
    partsRestoredRef.current = true;
    setSelectedPartIds(order.parts.selectedPartIds);
  }, [order?.parts?.selectedPartIds]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!order?.triage) return;
    const existing = order.evidence?.checklist;
    if (existing && existing.length > 0) {
      setEvidenceChecklist(
        existing.map((c) => ({
          id: c.id,
          // Support both old field name (status/observationStatus) gracefully
          status: ((c as any).observationStatus ?? (c as any).status ?? "pending") as EvidenceStatus,
          technicianNote: (c as any).technicianNote ?? (c as any).finding ?? ""
        }))
      );
      return;
    }

    setEvidenceChecklist(
      order.triage.evidenceChecklist.map((i) => ({
        id: i.id,
        status: (i.observationStatus ?? "pending") as EvidenceStatus,
        technicianNote: i.technicianNote ?? ""
      }))
    );
  }, [order?.triage]);

  // When entering Parts, ensure parts candidates exist
  useEffect(() => {
    if (!order) return;
    if (currentStep !== "parts") return;
    if (order.parts) return;
    checkParts(order.id);
  }, [checkParts, currentStep, order]);

  const triage = order?.triage ?? null;
  const evidenceCounts = useMemo(() => {
    const normal = evidenceChecklist.filter((c) => c.status === "normal").length;
    const abnormal = evidenceChecklist.filter((c) => c.status === "abnormal").length;
    const inconclusive = evidenceChecklist.filter((c) => c.status === "inconclusive").length;
    const notChecked = evidenceChecklist.filter((c) => c.status === "not_checked").length;
    const completed = normal + abnormal + inconclusive; // "addressed" items
    return { normal, abnormal, inconclusive, notChecked, completed };
  }, [evidenceChecklist]);

  // Live confidence preview using impact_rules from the checklist items.
  const previewConfidence = useMemo(() => {
    if (!triage) return null;
    let conf = triage.confidence;
    for (const localItem of evidenceChecklist) {
      if (localItem.status === "pending") continue;
      // Find the corresponding checklist def for its impact_rules
      const def = triage.evidenceChecklist.find((i) => i.id === localItem.id);
      const rules = def?.impactRules ?? { normal: -0.05, abnormal: 0.09, inconclusive: -0.02, not_checked: -0.04 };
      const key = localItem.status as keyof typeof rules;
      conf += (rules[key] ?? 0);
    }
    // Consistency bonus
    if (evidenceCounts.abnormal >= 3) conf += 0.05;
    else if (evidenceCounts.abnormal >= 2) conf += 0.03;
    return Math.max(0.10, Math.min(0.95, parseFloat(conf.toFixed(2))));
  }, [evidenceChecklist, evidenceCounts.abnormal, triage]);

  const effectiveConfidence =
    triage && currentStep === "evidence" && previewConfidence !== null
      ? previewConfidence
      : triage?.confidence ?? null;

  const confidencePct =
    effectiveConfidence !== null ? Math.round(effectiveConfidence * 100) : null;
  const topHypothesis = triage?.hypotheses?.find((h) => !h.ruledOut) ?? triage?.hypotheses?.[0] ?? null;
  const hypothesisCards =
    triage?.hypotheses?.slice(0, 3).map((h) => ({
      ...h,
      percent: likelihoodToPercent(h.likelihood)
    })) ?? [];

  const evidenceCount = useMemo(
    () => evidenceCounts.completed + additionalMeasurements.length,
    [additionalMeasurements.length, evidenceCounts.completed]
  );

  const lowConfidence = effectiveConfidence ? effectiveConfidence < 0.7 : false;
  const partsSelectedCount = selectedPartIds.length;

  // Auto-enrich evidence checklist with per-item LLM explanations when entering
  // the Evidence step with a knowledge-based triage.
  // Placed here (after triage is declared) to avoid the TDZ error.
  useEffect(() => {
    if (currentStep !== "evidence") return;
    if (!triage?.description) return;
    if (triage.evidenceChecklist.length === 0) return;
    if (checklistEnriching) return;
    if (Object.keys(checklistExplanations).length > 0) return;

    setChecklistEnriching(true);

    const itemLines = triage.evidenceChecklist
      .map((item, i) => `${i + 1}. [id: ${item.id}] ${item.title}`)
      .join("\n");

    const prompt = [
      `Fault code: SPN ${spnCode} / FMI ${fmiCode}`,
      `Description: ${triage.description}`,
      `Fault family: ${triage.faultFamily}`,
      `Severity: ${triage.severity}`,
      `Likely causes: ${triage.hypotheses.map((h) => h.label).join("; ")}`,
      "",
      "For each evidence check below, write a single sentence (max 20 words) explaining to a junior technician WHY this specific check helps diagnose this fault.",
      "Respond with ONLY a JSON array — no markdown, no explanation outside the array.",
      `Format: [{"id": "<item id>", "why": "<explanation>"}, ...]`,
      "",
      "Evidence checks:",
      itemLines
    ].join("\n");

    fetch("/api/llm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemPrompt:
          "You are a diesel engine diagnostic assistant. Return ONLY valid JSON with no markdown or extra text.",
        prompt
      })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { content?: string } | null) => {
        if (!data?.content) return;
        try {
          const raw = data.content;
          const cleaned = raw
            .replace(/^```[a-z]*\n?/i, "")
            .replace(/\n?```$/i, "")
            .trim();
          const match = cleaned.match(/\[[\s\S]*\]/);
          if (!match) return;
          const items = JSON.parse(match[0]) as { id: string; why: string }[];
          const map: Record<string, string> = {};
          items.forEach((item) => {
            if (item.id && item.why) map[item.id] = item.why;
          });
          if (Object.keys(map).length > 0) setChecklistExplanations(map);
        } catch {
          // Silently fall back to static whyItMatters
        }
      })
      .catch(() => {
        // Network failure — static whyItMatters will be shown
      })
      .finally(() => setChecklistEnriching(false));
  }, [
    currentStep,
    triage?.description,
    triage?.faultFamily,
    triage?.severity,
    triage?.hypotheses,
    triage?.evidenceChecklist,
    checklistEnriching,
    checklistExplanations,
    spnCode,
    fmiCode
  ]);

  const steps: { id: WorkflowStep; label: string }[] = [
    { id: "diagnostics", label: "Diagnostics" },
    { id: "evidence", label: "Evidence" },
    { id: "parts", label: "Parts" },
    { id: "review", label: "Review" },
    { id: "complete", label: "Complete" }
  ];

  const canEnterStep = (step: WorkflowStep): boolean => {
    if (!order) return false;
    if (step === "diagnostics") return true;
    if (step === "evidence") return !!order.triage;
    if (step === "parts") return !!order.triage && !!order.evidence;
    if (step === "review") return !!order.triage && !!order.evidence && !!order.parts;
    return true;
  };

  const statusChip =
    order?.status === "Closed"
      ? "Complete"
      : currentStep === "complete"
      ? "In Repair"
      : currentStep === "review"
      ? "In Review"
      : "In Diagnostics";

  // Ref used to scroll down to diagnosis results after Run Diagnosis completes.
  // Must be declared before any early returns to satisfy the Rules of Hooks.
  const diagnosisResultsRef = useRef<HTMLDivElement>(null);

  if (!order) {
    return (
      <main className="page-container">
        <p className="text-slate-600">Order not found.</p>
        <Link href="/orders" className="text-brand-700">
          Back to Orders
        </Link>
      </main>
    );
  }

  const handleRunDiagnosis = async () => {
    if (!spnCode.trim() && !fmiCode.trim() && !observations.trim()) {
      alert("Enter SPN/FMI codes or observations before running diagnosis.");
      return;
    }

    setTriageLoading(true);
    setChecklistExplanations({});
    setLlmSuggestion(null);
    setLlmError(null);

    try {
      // Step 1 — run structured triage (deterministic, knowledge-table-backed).
      await runTriage(order.id, {
        spn: spnCode.trim(),
        fmi: fmiCode.trim(),
        notes: observations.trim(),
        codes: order.codes
      });

      // Step 2 — scroll to results so the technician sees the output immediately.
      setTimeout(() => {
        diagnosisResultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);

      // Step 3 — run AI summary in parallel (knowledge-grounded if codes present).
      setLlmLoading(true);
      try {
        const spnNum =
          spnCode.trim() && /^\d+$/.test(spnCode.trim()) ? Number(spnCode.trim()) : null;
        const fmiNum =
          fmiCode.trim() && /^\d+$/.test(fmiCode.trim()) ? Number(fmiCode.trim()) : null;

        let knowledgeContext = "";
        if (spnNum !== null && fmiNum !== null) {
          try {
            const kRes = await fetch(
              `/api/fault-knowledge?fault_code=${spnNum}&sub_code=${fmiNum}`
            );
            if (kRes.ok) {
              const k = (await kRes.json()) as {
                description: string;
                fault_family: string;
                severity: string;
                common_causes: string[];
                evidence_checks: { title: string }[] | string[];
                related_parts: string[];
              };
              const checkTitles = (k.evidence_checks ?? []).map((c) =>
                typeof c === "string" ? c : (c as { title: string }).title
              );
              knowledgeContext = [
                "--- Structured Fault Knowledge ---",
                `Code: SPN ${spnNum} / FMI ${fmiNum}`,
                `Description: ${k.description}`,
                `Fault family: ${k.fault_family}`,
                `Severity: ${k.severity}`,
                `Common causes:\n${k.common_causes.map((c) => `  - ${c}`).join("\n")}`,
                `Evidence checks:\n${checkTitles.map((c) => `  - ${c}`).join("\n")}`,
                `Related parts: ${k.related_parts.join(", ")}`,
                "---"
              ].join("\n");
            }
          } catch {
            // knowledge lookup failed; continue without it
          }
        }

        const hasKnowledge = knowledgeContext.length > 0;
        const systemPrompt = hasKnowledge
          ? "You are a diesel engine service workflow assistant. Use ONLY the provided fault knowledge. Do NOT invent diagnostic steps. Explain the fault, summarise likely causes, and clarify evidence checks for a junior technician. Keep the response concise and practical."
          : "You are a diesel engine service workflow assistant helping technicians with diagnostics.";

        const prompt = [
          knowledgeContext,
          `Ticket symptom summary: ${order.symptomSummary ?? ""}`,
          spnCode.trim() ? `SPN: ${spnCode.trim()}` : "",
          fmiCode.trim() ? `FMI: ${fmiCode.trim()}` : "",
          observations.trim() ? `Technician observations: ${observations.trim()}` : ""
        ]
          .filter(Boolean)
          .join("\n");

        const response = await fetch("/api/llm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, systemPrompt })
        });

        if (response.ok) {
          const data = await response.json();
          setLlmSuggestion(
            typeof data.content === "string" ? data.content : JSON.stringify(data.content)
          );
        } else {
          setLlmError("AI summary unavailable — review the deterministic results below.");
        }
      } catch {
        setLlmError("AI summary unavailable — review the deterministic results below.");
      } finally {
        setLlmLoading(false);
      }
    } finally {
      setTriageLoading(false);
    }
  };

  const handleUpdateEvidence = () => {
    const measurementsText =
      additionalMeasurements.length > 0
        ? [
            "",
            "Additional measurements:",
            ...additionalMeasurements.map((m) => `- ${m.type}: ${m.reading}`)
          ].join("\n")
        : "";

    updateEvidence(order.id, {
      notes: `${evidenceNotes}${measurementsText}`.trim(),
      checklist: evidenceChecklist.map((c) => ({
        id: c.id,
        observationStatus: c.status,
        technicianNote: c.technicianNote.trim() || undefined
      })),
      findings: additionalMeasurements.map((m) => ({
        id: m.id,
        label: m.type,
        value: m.reading,
        createdAt: m.createdAt
      }))
    });
    setCurrentStep("parts");
  };

  const handleEscalateToSupervisor = async () => {
    setEscalating(true);
    // Save current part selections before freezing the approval snapshot so the
    // technician can resume exactly where they left off after supervisor approval.
    if (selectedPartIds.length > 0) {
      await saveSelectedParts(order.id, selectedPartIds);
    }
    if (offline) {
      queueApprovalOffline(order.id);
    } else {
      await requestApproval(order.id);
    }
    // Navigate to the approvals page so the technician can track the request.
    router.push("/approvals");
  };

  const handleBeginRepair = () => {
    setCloseoutDraft((prev) => ({
      ...prev,
      partsUsedIds: prev.partsUsedIds.length > 0 ? prev.partsUsedIds : selectedPartIds,
      timeSpentMinutes: clampInt(repairTimeHours * 60, 0, 24 * 60)
    }));
    setCurrentStep("complete");
  };

  const handleGenerateCcc = async (polish = false) => {
    setCccPolishing(true);

    // Pass all current form values explicitly so the CCC builder and LLM
    // both see finalRepairAction and technicianNotes even before finalization.
    const cccInput = {
      repairTimeHours,
      partsUsedIds: selectedPartIds.length > 0 ? selectedPartIds : (order.closeout?.partsUsedIds ?? []),
      technicianFinalNotes: technicianNotes.trim() || undefined,
      finalRepairAction: finalRepairAction.trim() || undefined
    };

    await generateCccDraft(order.id, cccInput, polish);

    // Sync the editable fields from the newly generated closeout.
    const refreshed = useAppStore
      .getState()
      .orders.find((o) => o.id === order.id);
    if (refreshed?.closeout) {
      setCloseoutDraft((prev) => ({
        ...prev,
        complaint: refreshed.closeout!.complaint,
        cause: refreshed.closeout!.cause,
        correction: refreshed.closeout!.correction,
        evidenceSummary: refreshed.closeout!.evidenceSummary,
        timeSpentMinutes: clampInt(repairTimeHours * 60, 0, 24 * 60)
      }));
    }
    setCccPolishing(false);
  };

  const handleFinalize = () => {
    closeOrder(order.id, {
      ...closeoutDraft,
      wasEditedByTechnician:
        closeoutDraft.complaint !== order.closeout?.systemGeneratedComplaint ||
        closeoutDraft.cause !== order.closeout?.systemGeneratedCause ||
        closeoutDraft.correction !== order.closeout?.systemGeneratedCorrection,
      technicianFinalNotes: technicianNotes.trim() || undefined,
      finalRepairAction: finalRepairAction.trim() || undefined,
      partsUsedIds: selectedPartIds,
      timeSpentMinutes: clampInt(repairTimeHours * 60, 0, 24 * 60)
    });
    // Navigate to orders list; pass the completed order ID so the orders page
    // can show a completion snackbar.
    router.push(`/orders?completed=${encodeURIComponent(order.id)}`);
  };

  return (
    <main className="page-container">
      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Sidebar (desktop) */}
        <aside className="hidden lg:block">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="sf-display text-lg font-semibold text-slate-900">
              ServiceFlow
            </div>
            <div className="mt-1 text-sm text-slate-600">
              AI-Assisted Diesel Service
            </div>

            <div className="mt-4 space-y-1">
              <div className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white">
                Technician
              </div>
              <Link
                href="/orders"
                className="block rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                My Orders
              </Link>
              <button
                type="button"
                onClick={() => setCurrentStep("diagnostics")}
                className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Diagnostics
              </button>
              <button
                type="button"
                disabled={!canEnterStep("parts")}
                onClick={() => setCurrentStep("parts")}
                className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Parts
              </button>
            </div>

            <div className="mt-6 border-t border-slate-200 pt-3 text-sm text-slate-600">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Online
              </div>
              <button
                type="button"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Switch Role
              </button>
            </div>
          </div>
        </aside>

        {/* Main */}
        <section className="space-y-4">
          <div className="space-y-2">
            <Link
              href="/orders"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-900"
            >
              ← Back to My Orders
            </Link>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="sf-display text-3xl font-semibold tracking-tight text-slate-900">
                  Diagnostic Workspace
                </h1>
                <div className="mt-1 text-sm text-slate-600">
                  {order.id} • {order.vehicleId} • {order.engineModel}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="default">{statusChip}</Badge>
                <Badge tone={order.urgency === "Critical" ? "danger" : "warning"}>
                  {order.urgency}
                </Badge>
              </div>
            </div>
          </div>

          {/* Stepper */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {steps.map((s) => {
                const active = s.id === currentStep;
                const enabled = canEnterStep(s.id);
                const done =
                  (s.id === "diagnostics" && !!order.triage) ||
                  (s.id === "evidence" && !!order.evidence) ||
                  (s.id === "parts" && !!order.parts) ||
                  (s.id === "review" && (order.status === "Closed" || !!order.closeout)) ||
                  (s.id === "complete" && order.status === "Closed");

                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!enabled}
                    onClick={() => setCurrentStep(s.id)}
                    className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold transition flex items-center gap-1.5 ${
                      active
                        ? "bg-brand-600 text-white shadow-sm"
                        : done && !active
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-slate-100 text-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
                    }`}
                  >
                    {done && !active && (
                      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd"/>
                      </svg>
                    )}
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Diagnostics */}
          {currentStep === "diagnostics" && (
            <div className="space-y-4">
              <Card title="Diagnostic Input" className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <div className="text-sm font-semibold text-slate-800">
                      SPN Code
                    </div>
                    <input
                      value={spnCode}
                      onChange={(e) => setSpnCode(e.target.value)}
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      placeholder="e.g. 3242"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="text-sm font-semibold text-slate-800">
                      FMI Code
                    </div>
                    <input
                      value={fmiCode}
                      onChange={(e) => setFmiCode(e.target.value)}
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      placeholder="e.g. 55"
                    />
                  </label>
                </div>

                <label className="space-y-1">
                  <div className="text-sm font-semibold text-slate-800">
                    Observations
                  </div>
                  <textarea
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    className="min-h-[120px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    placeholder="Enter your observations…"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleRunDiagnosis}
                    disabled={triageLoading || llmLoading}
                    className="min-h-11 rounded-full bg-brand-600 px-6 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-60"
                  >
                    {triageLoading ? "Running Diagnosis…" : "Run Diagnosis"}
                  </button>
                </div>
              </Card>

              {/* ── Diagnosis results — shown after Run Diagnosis completes ── */}
              {triage && (
                <div ref={diagnosisResultsRef} className="space-y-4 scroll-mt-4">
                  {/* 1 — Root Cause */}
                  <Card title="Root Cause" className="border border-sky-200 bg-sky-50">
                    <div className="space-y-3 text-sm text-slate-900">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800 uppercase tracking-wide">
                          {triage.faultFamily}
                        </span>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 uppercase tracking-wide">
                          {triage.severity}
                        </span>
                        {(spnCode || fmiCode) && (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-mono text-slate-700">
                            {spnCode ? `SPN ${spnCode}` : ""}
                            {spnCode && fmiCode ? " / " : ""}
                            {fmiCode ? `FMI ${fmiCode}` : ""}
                          </span>
                        )}
                      </div>

                      {triage.description && (
                        <div className="rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm font-medium text-slate-800">
                          {triage.description}
                        </div>
                      )}

                      <div className="text-slate-700 text-sm">
                        Primary cause:{" "}
                        <span className="font-semibold">{topHypothesis?.label}</span>
                      </div>

                      {/* Confidence bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-slate-600">Initial confidence</span>
                          <span className="font-bold text-slate-900">
                            {confidencePct ?? "—"}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              (confidencePct ?? 0) >= 80
                                ? "bg-emerald-500"
                                : (confidencePct ?? 0) >= 65
                                ? "bg-amber-400"
                                : "bg-rose-400"
                            }`}
                            style={{ width: `${confidencePct ?? 0}%` }}
                          />
                        </div>
                        <div className="text-xs text-slate-500">
                          Increases as you complete evidence checks.
                        </div>
                      </div>
                    </div>
                  </Card>

                  {/* 2 — AI Summary */}
                  <Card title="AI Summary" className="border border-indigo-200 bg-indigo-50/60">
                    {llmLoading && (
                      <div className="flex items-center gap-2 text-sm text-indigo-700">
                        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                        </svg>
                        Generating AI summary…
                      </div>
                    )}
                    {!llmLoading && llmError && (
                      <p className="text-sm text-rose-700">{llmError}</p>
                    )}
                    {!llmLoading && llmSuggestion && (
                      <pre className="whitespace-pre-wrap text-sm text-slate-900 leading-relaxed">
                        {llmSuggestion}
                      </pre>
                    )}
                    {!llmLoading && !llmSuggestion && !llmError && (
                      <p className="text-sm text-slate-500 italic">AI summary will appear here after diagnosis runs.</p>
                    )}
                  </Card>

                  {/* 3 — Diagnosis Summary */}
                  <Card title="Diagnosis Summary" className="space-y-2">
                    {hypothesisCards.map((h, idx) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-800">
                            {idx + 1}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {h.label}
                            </div>
                            <div className="text-sm text-slate-600">
                              {h.likelihood} likelihood
                            </div>
                          </div>
                        </div>
                        <div className="text-sm font-semibold text-emerald-700">
                          {h.percent}%
                        </div>
                      </div>
                    ))}

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => setCurrentStep("evidence")}
                        className="min-h-11 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                      >
                        Open Evidence Workbench →
                      </button>
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}

          {/* Evidence */}
          {currentStep === "evidence" && triage && (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Card title="Diagnostic Evidence Checklist" className="space-y-3">
                {/* Progress summary */}
                <div className="flex flex-wrap gap-2 text-xs font-medium">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">
                    {evidenceCounts.completed}/{triage.evidenceChecklist.length} addressed
                  </span>
                  {evidenceCounts.abnormal > 0 && (
                    <span className="rounded-full bg-rose-100 px-2.5 py-1 text-rose-700">
                      {evidenceCounts.abnormal} abnormal
                    </span>
                  )}
                  {evidenceCounts.inconclusive > 0 && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">
                      {evidenceCounts.inconclusive} inconclusive
                    </span>
                  )}
                  {evidenceCounts.notChecked > 0 && (
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-slate-600">
                      {evidenceCounts.notChecked} skipped
                    </span>
                  )}
                  {triage.conflictingEvidence && (
                    <span className="rounded-full bg-rose-200 px-2.5 py-1 text-rose-800 font-semibold">
                      ⚠ Conflicting evidence
                    </span>
                  )}
                </div>

                {triage.evidenceChecklist.map((item) => {
                  const local = evidenceChecklist.find((c) => c.id === item.id);
                  const status: EvidenceStatus = local?.status ?? "pending";
                  const technicianNote = local?.technicianNote ?? "";

                  const statusColor =
                    status === "normal" ? "border-emerald-300 bg-emerald-50"
                    : status === "abnormal" ? "border-rose-300 bg-rose-50"
                    : status === "inconclusive" ? "border-amber-300 bg-amber-50"
                    : status === "not_checked" ? "border-slate-300 bg-slate-50 opacity-70"
                    : "border-slate-200 bg-white";

                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3 transition-colors ${statusColor}`}
                    >
                      {/* Check title + what to do */}
                      <div className="text-sm font-semibold text-slate-900">
                        {item.title}
                      </div>
                      {item.description && (
                        <div className="mt-0.5 text-xs text-slate-600">
                          {item.description}
                        </div>
                      )}

                      {/* Why it matters */}
                      <div className="mt-1.5 text-xs italic text-slate-500">
                        {checklistEnriching ? (
                          <span className="inline-block h-3 w-52 animate-pulse rounded bg-slate-200" />
                        ) : (
                          checklistExplanations[item.id] || item.whyItMatters
                        )}
                      </div>

                      {/* Expected outcome hints */}
                      {status !== "pending" && (
                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg bg-emerald-100 px-2 py-1 text-emerald-800">
                            ✓ Normal: {item.expectedNormalHint}
                          </div>
                          <div className="rounded-lg bg-rose-100 px-2 py-1 text-rose-800">
                            ✗ Abnormal: {item.expectedAbnormalHint}
                          </div>
                        </div>
                      )}

                      {/* Observation status select */}
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                        <select
                          className="min-h-11 flex-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          value={status}
                          onChange={(e) => {
                            const next = e.target.value as EvidenceStatus;
                            setEvidenceChecklist((prev) => {
                              const exists = prev.some((c) => c.id === item.id);
                              if (!exists) return [...prev, { id: item.id, status: next, technicianNote: "" }];
                              return prev.map((c) => c.id === item.id ? { ...c, status: next } : c);
                            });
                          }}
                        >
                          <option value="pending">— Pending —</option>
                          <option value="normal">✓ Normal</option>
                          <option value="abnormal">✗ Abnormal</option>
                          <option value="inconclusive">? Inconclusive</option>
                          <option value="not_checked">⊘ Not Checked</option>
                        </select>

                        <input
                          value={technicianNote}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEvidenceChecklist((prev) => {
                              const exists = prev.some((c) => c.id === item.id);
                              if (!exists) return [...prev, { id: item.id, status: "pending", technicianNote: v }];
                              return prev.map((c) => c.id === item.id ? { ...c, technicianNote: v } : c);
                            });
                          }}
                          className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          placeholder="Technician note (optional)"
                        />
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2">
                  <div className="text-sm font-semibold text-slate-800">
                    Additional observations
                  </div>
                  <textarea
                    value={evidenceNotes}
                    onChange={(e) => setEvidenceNotes(e.target.value)}
                    className="mt-2 min-h-[120px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    placeholder="Details, results, observations…"
                  />
                </div>

                <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() => setCurrentStep("diagnostics")}
                    className="min-h-11 rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleUpdateEvidence}
                    className="min-h-11 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                  >
                    Proceed to Parts Check →
                  </button>
                </div>
              </Card>

              <div className="space-y-4">
                <Card title="Additional Measurement" className="space-y-3">
                  <input
                    value={measurementType}
                    onChange={(e) => setMeasurementType(e.target.value)}
                    className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    placeholder="Measurement type (e.g. Boost Pressure)"
                  />
                  <input
                    value={measurementReading}
                    onChange={(e) => setMeasurementReading(e.target.value)}
                    className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    placeholder="Reading (e.g. 18 PSI at idle)"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!measurementType.trim() || !measurementReading.trim()) return;
                      setAdditionalMeasurements((prev) => [
                        ...prev,
                        {
                          id: `m-${prev.length + 1}`,
                          type: measurementType.trim(),
                          reading: measurementReading.trim(),
                          createdAt: new Date().toISOString()
                        }
                      ]);
                      setMeasurementType("");
                      setMeasurementReading("");
                    }}
                    className="min-h-11 w-full rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-200"
                  >
                    + Add Evidence
                  </button>
                </Card>

                <Card title="Live Confidence" className="space-y-3">
                  {/* Overall confidence bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-700">Overall confidence</span>
                      <span className="text-lg font-bold text-slate-900">
                        {confidencePct ?? 0}%
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all duration-400 ${
                          (confidencePct ?? 0) >= 80 ? "bg-emerald-500"
                          : (confidencePct ?? 0) >= 65 ? "bg-amber-400"
                          : "bg-rose-400"
                        }`}
                        style={{ width: `${confidencePct ?? 0}%` }}
                      />
                    </div>
                    <div className="text-xs text-slate-500">
                      {(confidencePct ?? 0) >= 85
                        ? "High confidence — ready for parts recommendation."
                        : (confidencePct ?? 0) >= 70
                        ? "Sufficient to proceed. More checks will refine."
                        : (confidencePct ?? 0) >= 50
                        ? "Moderate — supervisor review will be required."
                        : "Low — escalation required before proceeding."}
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Hypotheses
                  </div>

                  {hypothesisCards.map((h) => {
                    const scaledPct = triage && effectiveConfidence !== null
                      ? Math.max(5, Math.min(95, Math.round(h.percent * (effectiveConfidence / Math.max(0.01, triage.confidence)))))
                      : h.percent;
                    return (
                      <div key={h.id} className={`space-y-1 ${h.ruledOut ? "opacity-40 line-through" : ""}`}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-slate-800 leading-tight">{h.label}</span>
                          <span className="ml-2 flex-none font-semibold text-slate-800">{scaledPct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full transition-all duration-400 ${
                              h.likelihood === "High" ? "bg-emerald-500"
                              : h.likelihood === "Medium" ? "bg-amber-500"
                              : "bg-slate-400"
                            }`}
                            style={{ width: `${scaledPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}

                  {triage.triageSource === "partial_match" && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      ⚠ Partial code match — confidence starts lower. Verify sub-code when possible.
                    </div>
                  )}
                  {triage.triageSource === "symptom_fallback" && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      Symptom-based triage — no code match found. Complete the checklist to raise confidence.
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {/* Parts */}
          {currentStep === "parts" && (
            <Card title="Parts Feasibility Check" className="space-y-4">
              <div className="text-sm text-slate-700">
                Select parts needed for the repair. Availability is checked in real-time.
              </div>

              {/* Search bar */}
              <div className="relative">
                <svg
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round"
                    d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
                </svg>
                <input
                  type="search"
                  value={partsSearch}
                  onChange={(e) => setPartsSearch(e.target.value)}
                  placeholder="Search parts by name or description…"
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                />
              </div>

              {!order.parts ? (
                <div className="text-sm text-slate-600">Loading parts…</div>
              ) : (() => {
                const query = partsSearch.toLowerCase().trim();
                const filtered = order.parts.candidates.filter((c) => {
                  const part = partsCatalog.find((p) => p.id === c.partId);
                  if (!part) return false;
                  if (!query) return true;
                  return (
                    part.name.toLowerCase().includes(query) ||
                    c.rationale.toLowerCase().includes(query)
                  );
                });

                // Detect if any SELECTED part is not available same-day.
                const selectedNotAvailable = selectedPartIds.some((id) => {
                  const part = partsCatalog.find((p) => p.id === id);
                  return part && (part.etaDays > 0 || part.availability === "Backorder");
                });

                return (
                  <>
                    {/* Reschedule CTA — shown when a selected part can't arrive today */}
                    {selectedNotAvailable && (
                      <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                        <svg className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
                        </svg>
                        <div className="flex-1">
                          <div className="text-sm font-semibold text-amber-900">
                            Selected part(s) not available today
                          </div>
                          <div className="mt-0.5 text-xs text-amber-800">
                            One or more parts you selected have a lead time. Consider rescheduling this order for when parts arrive.
                          </div>
                          <button
                            type="button"
                            className="mt-2 min-h-9 rounded-full border border-amber-400 bg-white px-4 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                            onClick={() => alert("Reschedule request noted. Supervisor will be notified to arrange a new service date once parts are confirmed in stock.")}
                          >
                            Reschedule Order
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      {filtered.length === 0 ? (
                        <p className="py-4 text-center text-sm text-slate-500">
                          No parts match "{partsSearch}". Try a different search term.
                        </p>
                      ) : (
                        filtered.map((c) => {
                          const part = partsCatalog.find((p) => p.id === c.partId);
                          if (!part) return null;
                          const checked = selectedPartIds.includes(part.id);
                          const notToday = part.etaDays > 0 || part.availability === "Backorder";
                          const tone =
                            part.availability === "Backorder"
                              ? "danger"
                              : part.availability === "Limited"
                              ? "warning"
                              : "success";

                          return (
                            <label
                              key={part.id}
                              className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${
                                checked
                                  ? notToday
                                    ? "border-amber-300 bg-amber-50"
                                    : "border-brand-300 bg-brand-50"
                                  : "border-slate-200 bg-white hover:bg-slate-50"
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <input
                                  type="checkbox"
                                  className="h-5 w-5 rounded border-slate-400"
                                  checked={checked}
                                  onChange={(e) => {
                                    setSelectedPartIds((prev) =>
                                      e.target.checked
                                        ? [...prev, part.id]
                                        : prev.filter((id) => id !== part.id)
                                    );
                                  }}
                                />
                                <div>
                                  <div className="text-sm font-semibold text-slate-900">
                                    {part.name}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {c.rationale}
                                  </div>
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                <Badge tone={tone}>{part.availability}</Badge>
                                <div className={`text-xs font-medium ${notToday ? "text-amber-700" : "text-emerald-700"}`}>
                                  {part.etaDays === 0 ? "Available today" : `${part.etaDays}d lead time`}
                                </div>
                              </div>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </>
                );
              })()}

              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => setCurrentStep("evidence")}
                  className="min-h-11 rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!order.parts}
                  onClick={async () => {
                    // Persist selections before navigating so they survive a reload.
                    if (selectedPartIds.length > 0) {
                      await saveSelectedParts(order.id, selectedPartIds);
                    }
                    setCurrentStep("review");
                  }}
                  className="min-h-11 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Review & Finalize →
                </button>
              </div>
            </Card>
          )}

          {/* Review */}
          {currentStep === "review" && (
            <Card title="Repair Plan Review" className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-sm text-slate-600">Top Hypothesis</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {topHypothesis?.label ?? "—"}
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-amber-700">
                    {confidencePct ?? 0}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-sm text-slate-600">Evidence Collected</div>
                  <div className="mt-2 text-2xl font-semibold text-slate-900">
                    {evidenceCount}
                  </div>
                  <div className="text-sm text-slate-600">measurements</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-sm text-slate-600">Parts Selected</div>
                  <div className="mt-2 text-2xl font-semibold text-slate-900">
                    {partsSelectedCount}
                  </div>
                  <div className="text-sm text-slate-600">components</div>
                </div>
              </div>

              {lowConfidence && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <div className="font-semibold">
                    Low Confidence — Supervisor Approval Recommended
                  </div>
                  <div className="mt-1">
                    Diagnostic confidence is below 70%. Consider escalating to a supervisor for review before proceeding.
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => setCurrentStep("parts")}
                  className="min-h-11 rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  Back
                </button>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={handleEscalateToSupervisor}
                    disabled={escalating}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                  >
                    {escalating ? (
                      <>
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                        </svg>
                        Escalating…
                      </>
                    ) : (
                      "Escalate to Supervisor"
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleBeginRepair}
                    className="min-h-11 rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                  >
                    Begin Repair
                  </button>
                </div>
              </div>
            </Card>
          )}

          {/* Complete */}
          {currentStep === "complete" && (
            <Card title="Repair Completion & CCC Documentation" className="space-y-4">

              {/* Logistics inputs */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <div className="text-sm font-semibold text-slate-800">Repair time (hours)</div>
                  <input
                    type="number"
                    min={0}
                    step={0.25}
                    value={repairTimeHours}
                    onChange={(e) => setRepairTimeHours(Number(e.target.value) || 0)}
                    className="min-h-11 w-full max-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <div className="text-sm font-semibold text-slate-800">
                  Final repair action <span className="font-normal text-slate-500">(optional — what was physically done)</span>
                </div>
                <input
                  value={finalRepairAction}
                  onChange={(e) => setFinalRepairAction(e.target.value)}
                  placeholder="e.g. Replaced thermostat and pressure-tested cooling system."
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <div className="text-sm font-semibold text-slate-800">
                  Technician notes <span className="font-normal text-slate-500">(optional)</span>
                </div>
                <textarea
                  value={technicianNotes}
                  onChange={(e) => setTechnicianNotes(e.target.value)}
                  placeholder="Any additional observations or context for the record…"
                  className="min-h-[80px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              {/* Single generate button — always uses LLM polish */}
              <button
                type="button"
                onClick={() => handleGenerateCcc(true)}
                disabled={cccPolishing}
                className="min-h-11 rounded-full bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-60"
              >
                {cccPolishing ? "Generating CCC…" : "Generate CCC Documentation"}
              </button>

              {/* CCC editor — shown once a draft exists */}
              {order.closeout?.cccDraft && (
                <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50 p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-900">
                      CCC Documentation Draft
                    </div>
                    {order.closeout.wasEditedByTechnician && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                        Edited by technician
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    Review each field and edit if needed. Changes will be recorded.
                  </div>

                  {/* Evidence summary — read-only context */}
                  {order.closeout.evidenceSummary && (
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 italic">
                      <span className="font-semibold not-italic text-slate-700">Evidence summary: </span>
                      {order.closeout.evidenceSummary}
                    </div>
                  )}

                  <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                    {/* Complaint */}
                    <label className="block space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-white">C</span>
                        <span className="text-sm font-semibold text-slate-800">Complaint</span>
                        <span className="text-xs text-slate-500">— what was reported</span>
                      </div>
                      <textarea
                        value={closeoutDraft.complaint}
                        onChange={(e) =>
                          setCloseoutDraft((prev) => ({ ...prev, complaint: e.target.value }))
                        }
                        className="min-h-[72px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </label>

                    {/* Cause */}
                    <label className="block space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-white">C</span>
                        <span className="text-sm font-semibold text-slate-800">Cause</span>
                        <span className="text-xs text-slate-500">— root cause (confidence-aware)</span>
                        {triage?.confidence !== undefined && (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            (triage.confidence) >= 0.85 ? "bg-emerald-100 text-emerald-800"
                            : (triage.confidence) >= 0.70 ? "bg-sky-100 text-sky-800"
                            : (triage.confidence) >= 0.50 ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-800"
                          }`}>
                            {Math.round((triage.confidence) * 100)}% confidence
                          </span>
                        )}
                      </div>
                      <textarea
                        value={closeoutDraft.cause}
                        onChange={(e) =>
                          setCloseoutDraft((prev) => ({ ...prev, cause: e.target.value }))
                        }
                        className="min-h-[88px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </label>

                    {/* Correction */}
                    <label className="block space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-white">C</span>
                        <span className="text-sm font-semibold text-slate-800">Correction</span>
                        <span className="text-xs text-slate-500">— what was done</span>
                      </div>
                      <textarea
                        value={closeoutDraft.correction}
                        onChange={(e) =>
                          setCloseoutDraft((prev) => ({ ...prev, correction: e.target.value }))
                        }
                        className="min-h-[96px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </label>
                  </div>

                  {/* Finalize button inside the CCC card */}
                  <button
                    type="button"
                    onClick={handleFinalize}
                    className="min-h-11 w-full rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                  >
                    Finalize & Close Order →
                  </button>
                </div>
              )}

              {/* Finalize without generating first */}
              {!order.closeout?.cccDraft && (
                <button
                  type="button"
                  onClick={handleFinalize}
                  className="min-h-11 rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Close Order without CCC
                </button>
              )}
            </Card>
          )}
        </section>
      </div>
    </main>
  );
}

