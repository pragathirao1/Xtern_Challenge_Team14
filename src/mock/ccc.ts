// CCC (Complaint / Cause / Correction) documentation logic for ServiceFlow.
//
// Design principles:
//   1. Everything is deterministic-first. Functions read only data already in
//      the order — they never invent facts.
//   2. LLM is called ONLY at the very end to rephrase for readability, and
//      receives a strict "preserve all facts exactly" instruction.
//   3. Confidence level controls the certainty language used in Cause.
//   4. Every call site should append a decision log entry (done in the store).
//
// Junior developer guide:
//   buildComplaint  → "what was reported"
//   buildCause      → "why it happened (confidence-aware)"
//   buildCorrection → "what was done"
//   buildEvidenceSummary → "what the technician found"
//   buildCccDraft   → assembles the above into one CloseoutInfo object
//   polishCccWithLlm → optional final pass for professional wording

import type { CloseoutInfo, ServiceOrder } from "@/types/domain";

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Formats SPN/FMI as a code reference string, e.g. "SPN 6133 / FMI 6". */
function formatCodeRef(order: ServiceOrder): string {
  const spn = order.codes?.spn;
  const fmi = order.codes?.fmi;
  if (spn && fmi) return `SPN ${spn} / FMI ${fmi}`;
  if (spn) return `SPN ${spn}`;
  return "";
}

/** Returns wording appropriate for the current confidence level. */
function confidenceLanguage(confidence: number): {
  verb: string;       // e.g. "confirmed", "likely", "suspected"
  qualifier: string;  // e.g. "Root cause confirmed", "Evidence indicates a likely"
} {
  if (confidence >= 0.85) {
    return { verb: "confirmed", qualifier: "Root cause confirmed to be" };
  }
  if (confidence >= 0.70) {
    return { verb: "likely", qualifier: "Evidence indicates a likely" };
  }
  if (confidence >= 0.50) {
    return {
      verb: "suspected",
      qualifier: "Preliminary evidence suggests a possible"
    };
  }
  return {
    verb: "unconfirmed",
    qualifier: "Root cause not fully confirmed;"
  };
}

// ─── 1. buildComplaint ───────────────────────────────────────────────────────
//
// Describes what was initially reported or observed.
// Sources: symptom_summary, SPN/FMI codes, source_mode.
// Does NOT include diagnosis or root cause.

export function buildComplaint(
  order: ServiceOrder,
  complaintOverride?: string
): string {
  // If technician has explicitly overridden the complaint, use it as-is.
  if (complaintOverride?.trim()) return complaintOverride.trim();

  const symptom = (order.symptomSummary ?? "").trim();
  const codeRef = formatCodeRef(order);

  // Fallback if symptom is completely missing.
  if (!symptom) return "Technician reported engine performance concern.";

  // Append code reference when codes are present.
  if (codeRef) {
    return `Vehicle reported ${symptom} with active diagnostic code ${codeRef}.`;
  }

  // Source-mode prefix for telematics / call-in orders.
  if (order.sourceMode === "Telematics") {
    return `Telematics alert: ${symptom}.`;
  }
  if (order.sourceMode === "Call") {
    return `Customer reported via phone: ${symptom}.`;
  }

  return `${symptom}.`;
}

// ─── 2. buildCause ──────────────────────────────────────────────────────────
//
// Describes the most likely root cause, using confidence-appropriate language.
// Sources: triage (faultFamily, confidence, hypotheses), abnormal evidence findings,
//          approval status, and optional technician override.

export function buildCause(
  order: ServiceOrder,
  causeOverride?: string
): string {
  // Technician override takes absolute priority.
  if (causeOverride?.trim()) return causeOverride.trim();

  const triage = order.triage;
  const confidence = triage?.confidence ?? 0;
  const approval = findLatestApproval(order);

  // Edge case: no triage at all.
  if (!triage) return "Cause not yet determined.";

  const { qualifier } = confidenceLanguage(confidence);
  const topHypothesis = triage.hypotheses?.find((h) => !h.ruledOut)
    ?? triage.hypotheses?.[0];

  // Build the core cause sentence from the top hypothesis.
  let causeSentence = "";
  if (confidence >= 0.85) {
    // High confidence — state as confirmed.
    causeSentence = topHypothesis
      ? `${qualifier} ${topHypothesis.label.toLowerCase()}.`
      : `${qualifier} ${triage.faultFamily} system failure.`;
  } else if (confidence >= 0.70) {
    // Likely — confident but not absolute.
    causeSentence = topHypothesis
      ? `${qualifier} ${triage.faultFamily} fault, most consistent with ${topHypothesis.label.toLowerCase()}.`
      : `${qualifier} ${triage.faultFamily} system issue supported by collected evidence.`;
  } else if (confidence >= 0.50) {
    // Suspected — include caveat.
    causeSentence = topHypothesis
      ? `${qualifier} ${triage.faultFamily} fault, possibly due to ${topHypothesis.label.toLowerCase()}.`
      : `${qualifier} ${triage.faultFamily} system concern pending further validation.`;
    // Mention supervisor review if it was required.
    if (approval) {
      causeSentence += ` Supervisor review was ${approval.status === "Approved" ? "completed and approved" : "requested"}.`;
    }
  } else {
    // Too uncertain to make a strong claim.
    causeSentence = triage.faultFamily !== "Other"
      ? `Root cause not fully confirmed; current evidence points toward a ${triage.faultFamily} system concern requiring additional investigation.`
      : "Root cause not fully confirmed; requires additional investigation.";
  }

  // Append a reference to abnormal evidence if present.
  const evidenceSentence = buildKeyAbnormalFindings(order);
  if (evidenceSentence) {
    causeSentence += ` ${evidenceSentence}`;
  }

  // Mention conflicting evidence if flagged.
  if (triage.conflictingEvidence) {
    causeSentence += " Note: conflicting evidence was detected during inspection.";
  }

  return causeSentence;
}

// ─── 3. buildCorrection ─────────────────────────────────────────────────────
//
// Describes what action was taken.
// Sources: finalRepairAction, partsUsedIds, approval outcome, parts backorder.

export function buildCorrection(
  order: ServiceOrder,
  correctionOverride?: string,
  finalRepairAction?: string,
  partsUsedIds?: string[],
  partsCatalog?: { id: string; name: string; availability: string }[]
): string {
  // Technician override takes absolute priority.
  if (correctionOverride?.trim()) return correctionOverride.trim();

  const approval = findLatestApproval(order);
  const confidence = order.triage?.confidence ?? 0;

  // If approval was required but NOT approved, repair cannot be claimed as done.
  if (approval) {
    if (approval.status === "Rejected") {
      return "Requested repair was not authorized at this stage. No corrective action performed.";
    }
    if (approval.status === "More Evidence") {
      return "Repair deferred pending additional evidence review as directed by supervisor.";
    }
    if (approval.status === "Pending") {
      return "Repair pending supervisor approval. No corrective action completed yet.";
    }
    // Approved — fall through to build the correction normally.
  }

  // Build parts-used description.
  const usedIds = partsUsedIds ?? order.closeout?.partsUsedIds ?? [];
  let partsDescription = "";

  if (usedIds.length > 0 && partsCatalog) {
    const names = usedIds
      .map((id) => partsCatalog.find((p) => p.id === id)?.name ?? id)
      .filter(Boolean);
    partsDescription = names.length > 0
      ? `Replaced: ${names.join(", ")}.`
      : "";
  } else if (usedIds.length > 0) {
    // No catalog provided — reference IDs.
    partsDescription = `Replaced part(s): ${usedIds.join(", ")}.`;
  }

  // Backorder note.
  const backorderRisk = order.parts?.backorderRisk;
  const escalationNote = order.parts?.escalationNote;
  let backorderNote = "";
  if (escalationNote) {
    backorderNote = escalationNote;
  } else if (backorderRisk === "High" && usedIds.length === 0) {
    // Identified but couldn't replace yet.
    const candidates = order.parts?.candidates ?? [];
    const candidateRef = candidates.length > 0
      ? `candidate part(s) identified for replacement`
      : "required parts";
    backorderNote = `${candidateRef.charAt(0).toUpperCase() + candidateRef.slice(1)} are on backorder; escalated for procurement.`;
  }

  // finalRepairAction is the free-text description of what was done.
  const repairAction = finalRepairAction?.trim() ?? order.closeout?.finalRepairAction?.trim();

  // Build correction sentence.
  const parts: string[] = [];

  if (repairAction) {
    parts.push(repairAction);
  } else if (usedIds.length > 0) {
    // No explicit action text — derive from parts used.
    parts.push(`Performed ${order.triage?.faultFamily ?? "system"} repair.`);
  } else if (confidence < 0.50) {
    // Too uncertain to claim repair.
    parts.push("Diagnostic evaluation performed; insufficient confidence to proceed with repair at this stage.");
  } else {
    parts.push(`Inspection and diagnostics performed on ${order.triage?.faultFamily ?? "engine"} system.`);
  }

  if (partsDescription) parts.push(partsDescription);
  if (backorderNote) parts.push(backorderNote);

  // Approval context.
  if (approval?.status === "Approved") {
    parts.push(`Repair approved by supervisor${approval.supervisorComment ? `: "${approval.supervisorComment}"` : "."}`);
  }

  return parts.join(" ");
}

// ─── 4. buildEvidenceSummary ────────────────────────────────────────────────
//
// Creates a short internal evidence summary from abnormal findings and notes.
// Used in the approval packet and appended to the CCC cause when relevant.

export function buildEvidenceSummary(
  order: ServiceOrder,
  technicianFinalNotes?: string
): string {
  const evidence = order.evidence;
  const triage = order.triage;
  const totalChecks = triage?.evidenceChecklist?.length ?? 0;
  const completedCount = evidence?.completedCount ?? 0;

  // No evidence at all.
  if (!evidence && !triage) {
    return "No diagnostic evidence captured.";
  }

  // Gather abnormal items from the checklist, including per-item technician notes.
  const checklist = evidence?.checklist ?? [];
  const abnormalItems = checklist
    .filter((c) => (c as any).observationStatus === "abnormal" || (c as any).status === "abnormal")
    .map((c) => {
      const def = triage?.evidenceChecklist?.find((i) => i.id === c.id);
      const title = def?.title ?? c.id;
      const note = (c as any).technicianNote ?? (c as any).finding ?? "";
      return note ? `${title} (note: ${note})` : title;
    });

  // Completeness check.
  const completionPct =
    totalChecks > 0 ? Math.round((completedCount / totalChecks) * 100) : 100;
  const incomplete = completionPct < 60;

  const parts: string[] = [];

  if (abnormalItems.length > 0) {
    parts.push(`Supporting evidence included: ${abnormalItems.join("; ")}.`);
  } else {
    parts.push("No conclusive abnormal evidence captured during initial inspection.");
  }

  if (incomplete) {
    parts.push(
      `Diagnostic evidence remains incomplete (${completionPct}% of checks addressed).`
    );
  }

  // Overall evidence notes from the Evidence step.
  const evidenceStepNotes = evidence?.notes?.trim();
  if (evidenceStepNotes && evidenceStepNotes.length > 5) {
    parts.push(`Evidence notes: "${evidenceStepNotes}".`);
  }

  // Technician's final notes from the Complete step.
  const finalNotes = (technicianFinalNotes ?? order.closeout?.technicianFinalNotes ?? "").trim();
  if (finalNotes && finalNotes.length > 5) {
    parts.push(`Technician final notes: "${finalNotes}".`);
  }

  return parts.join(" ");
}

// ─── 5. buildCccDraft ───────────────────────────────────────────────────────
//
// Assembles the full CloseoutInfo object from all sources.
// This is the main function called by the store action.

export type CccInput = {
  complaintOverride?: string;
  causeOverride?: string;
  correctionOverride?: string;
  finalRepairAction?: string;
  partsUsedIds?: string[];
  technicianFinalNotes?: string;
  repairTimeHours?: number;
  partsCatalog?: { id: string; name: string; availability: string }[];
};

export function buildCccDraft(
  order: ServiceOrder,
  input: CccInput = {}
): CloseoutInfo {
  const complaint = buildComplaint(order, input.complaintOverride);
  const cause = buildCause(order, input.causeOverride);
  const correction = buildCorrection(
    order,
    input.correctionOverride,
    input.finalRepairAction,
    input.partsUsedIds,
    input.partsCatalog
  );
  const evidenceSummary = buildEvidenceSummary(order, input.technicianFinalNotes);

  // Full formatted CCC text for display and storage.
  const cccDraftText = [
    `Complaint: ${complaint}`,
    `Cause: ${cause}`,
    `Correction: ${correction}`
  ].join("\n\n");

  // Determine whether any field was manually provided by the technician.
  const wasEdited = !!(
    input.complaintOverride?.trim() ||
    input.causeOverride?.trim() ||
    input.correctionOverride?.trim()
  );

  const now = new Date().toISOString();

  return {
    complaint,
    cause,
    correction,
    evidenceSummary,
    cccDraft: cccDraftText,
    partsUsedIds: input.partsUsedIds ?? order.closeout?.partsUsedIds ?? [],
    timeSpentMinutes: Math.round((input.repairTimeHours ?? 0) * 60),
    finalRepairAction: input.finalRepairAction ?? order.closeout?.finalRepairAction,
    technicianFinalNotes: input.technicianFinalNotes ?? order.closeout?.technicianFinalNotes,
    generatedAt: order.closeout?.generatedAt ?? now,
    wasEditedByTechnician: wasEdited,
    // Preserve the original system-generated versions even if technician edits.
    systemGeneratedComplaint: buildComplaint(order),
    systemGeneratedCause: buildCause(order),
    systemGeneratedCorrection: buildCorrection(order, undefined, input.finalRepairAction, input.partsUsedIds, input.partsCatalog)
  };
}

// ─── 6. polishCccWithLlm ────────────────────────────────────────────────────
//
// Optional: sends the deterministic draft to the LLM for professional wording.
// The LLM MUST NOT change any facts — it only rephrases for readability.
//
// Returns the polished text if successful, or the original draft if LLM fails.

export async function polishCccWithLlm(
  draft: Pick<CloseoutInfo, "complaint" | "cause" | "correction" | "evidenceSummary"> & {
    finalRepairAction?: string;
    technicianFinalNotes?: string;
  },
  confidenceBand: string,
  approvalStatus?: string
): Promise<{ complaint: string; cause: string; correction: string; polished: boolean }> {
  const prompt = [
    "You are a professional diesel engine service documentation writer.",
    "Rewrite the following Complaint, Cause, and Correction into clean, professional service documentation.",
    "",
    "STRICT RULES:",
    "- Preserve ALL facts exactly as given. Do not add, remove, or change any facts.",
    "- Do not invent root causes, parts replaced, or evidence not already stated.",
    `- The confidence level for this diagnosis is: ${confidenceBand}. Do not upgrade the certainty language beyond what is provided.`,
    approvalStatus ? `- The approval status is: ${approvalStatus}. Do not claim repair was completed unless status is Approved.` : "",
    "- If a Final Repair Action is provided, it MUST appear in the Correction field.",
    "- If Technician Notes are provided, incorporate them into the Correction or Cause where factually relevant.",
    "- Keep each field as a single clear paragraph.",
    "- Return ONLY valid JSON in this exact format: {\"complaint\": \"...\", \"cause\": \"...\", \"correction\": \"...\"}",
    "",
    `Complaint: ${draft.complaint}`,
    `Cause: ${draft.cause}`,
    `Correction: ${draft.correction}`,
    draft.evidenceSummary ? `Supporting evidence: ${draft.evidenceSummary}` : "",
    draft.finalRepairAction ? `Final repair action (technician-entered): ${draft.finalRepairAction}` : "",
    draft.technicianFinalNotes ? `Technician notes: ${draft.technicianFinalNotes}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await fetch("/api/llm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemPrompt:
          "You are a professional service documentation writer. Return ONLY valid JSON with no markdown or extra text.",
        prompt
      })
    });

    if (!res.ok) {
      // LLM unavailable — return original draft unchanged.
      return { complaint: draft.complaint, cause: draft.cause, correction: draft.correction, polished: false };
    }

    const data = (await res.json()) as { content?: string };
    if (!data.content) {
      return { complaint: draft.complaint, cause: draft.cause, correction: draft.correction, polished: false };
    }

    // Strip markdown code fences if the model wraps output.
    const cleaned = data.content
      .replace(/^```[a-z]*\n?/i, "")
      .replace(/\n?```$/i, "")
      .trim();

    const parsed = JSON.parse(cleaned) as {
      complaint?: string;
      cause?: string;
      correction?: string;
    };

    // Validate: only accept if all three fields are non-empty strings.
    if (parsed.complaint && parsed.cause && parsed.correction) {
      return {
        complaint: parsed.complaint,
        cause: parsed.cause,
        correction: parsed.correction,
        polished: true
      };
    }

    // Partial response — fall back to original.
    return { complaint: draft.complaint, cause: draft.cause, correction: draft.correction, polished: false };
  } catch {
    // Any error (network, parse) — return original unchanged.
    return { complaint: draft.complaint, cause: draft.cause, correction: draft.correction, polished: false };
  }
}

// ─── Internal helper — finds the latest approval for an order ───────────────
// (Approvals are stored in the Zustand store, not on the order itself.
//  The store passes them in where needed; here we check the order's parts/triage
//  for approval-relevant signals that were persisted back onto the order.)

function findLatestApproval(
  order: ServiceOrder
): { status: string; supervisorComment?: string } | null {
  // The approval object is not embedded on ServiceOrder directly.
  // The store injects approval context into the closeout or triage when needed.
  // Here we check for any approval context that was persisted via triage.approvalReason.
  if (order.triage?.approvalRequired) {
    // If approvalRequired is set but we have no approval record here,
    // return a synthetic pending object so Correction is worded correctly.
    return { status: "Pending" };
  }
  return null;
}

/** Extracts a short sentence summarising key abnormal findings for use in Cause. */
function buildKeyAbnormalFindings(order: ServiceOrder): string {
  const checklist = order.evidence?.checklist ?? [];
  const triage = order.triage;

  const abnormalTitles = checklist
    .filter((c) => (c as any).observationStatus === "abnormal" || (c as any).status === "abnormal")
    .map((c) => {
      const def = triage?.evidenceChecklist?.find((i) => i.id === c.id);
      return def?.title ?? null;
    })
    .filter(Boolean) as string[];

  if (abnormalTitles.length === 0) return "";

  if (abnormalTitles.length === 1) {
    return `Key finding: ${abnormalTitles[0].toLowerCase()}.`;
  }

  const last = abnormalTitles.pop();
  return `Key findings included ${abnormalTitles.map((t) => t.toLowerCase()).join(", ")} and ${last?.toLowerCase()}.`;
}
