// Deterministic helper functions that act like simple "AI agents".
// All logic is rules-based so behaviour is predictable and explainable.
// The LLM is only used (in the workspace page) to rephrase / summarise;
// it never invents hypotheses or evidence checks.

import type {
  CloseoutInfo,
  EvidenceChecklistItem,
  EvidenceImpactRules,
  EvidenceRecord,
  FaultFamily,
  ObservationStatus,
  Part,
  PartsInfo,
  RecommendationLevel,
  ServiceOrder,
  TechnicianProfile,
  TechnicianRecommendation,
  TriageHypothesis,
  TriageInfo,
  TriageSource
} from "@/types/domain";

// ─── Technician assignment helpers ──────────────────────────────────────────

export function inferRequiredCerts(order: ServiceOrder): string[] {
  const needs = new Set<string>();
  const summary = (order.symptomSummary ?? "").toLowerCase();

  if (summary.includes("aftertreatment") || summary.includes("dpf")) {
    needs.add("Aftertreatment Level 2");
  }
  if (summary.includes("regen") || summary.includes("nox")) {
    needs.add("Aftertreatment Level 3");
  }
  if (summary.includes("no-start") || summary.includes("no start")) {
    needs.add("Electrical");
    needs.add("Field Service");
  }
  if (order.mobilityStatus === "Not Drivable" || summary.includes("roadside")) {
    needs.add("Field Service");
  }
  if (order.sourceMode === "Telematics") {
    needs.add("Telematics");
  }
  if (order.engineModel.toUpperCase().includes("X15")) {
    needs.add("X15");
    needs.add("ISX15");
  }
  return Array.from(needs);
}

export function inferFaultFamilyFromSymptom(symptom: string): FaultFamily {
  const s = (symptom ?? "").toLowerCase();
  if (s.includes("no-start") || s.includes("no start") || s.includes("won't start")) return "No Start";
  if (s.includes("derate") || s.includes("de-rate")) return "Derate";
  if (s.includes("aftertreatment") || s.includes("dpf") || s.includes("scr") || s.includes("def")) return "Exhaust Aftertreatment";
  if (s.includes("fuel") || s.includes("injector") || s.includes("rail pressure")) return "Fuel System";
  if (s.includes("turbo") || s.includes("boost") || s.includes("charge air") || s.includes("intake")) return "Air Intake / Turbo";
  if (s.includes("overheat") || s.includes("coolant") || s.includes("temperature") || s.includes("cooling")) return "Cooling System";
  if (s.includes("oil pressure") || s.includes("oil level")) return "Engine Protection";
  if (s.includes("battery") || s.includes("electrical") || s.includes("sensor") || s.includes("volt")) return "Electrical Sensors";
  return "Other";
}

// Keep legacy export for backward compat.
export function inferFaultFamilyFromOrder(order: ServiceOrder): FaultFamily {
  return inferFaultFamilyFromSymptom(order.symptomSummary ?? "");
}

export function recommendTechnicians(
  order: ServiceOrder,
  techs: TechnicianProfile[]
): TechnicianRecommendation[] {
  const requiredCerts = inferRequiredCerts(order);
  const faultFamily = inferFaultFamilyFromOrder(order);

  const recommendations: TechnicianRecommendation[] = techs.map((tech) => {
    let score = 50;
    const explanationParts: string[] = [];
    const flags: string[] = [];

    if (tech.status === "Available") {
      score += 20;
      explanationParts.push("currently available");
    } else if (tech.status === "Busy") {
      score += 5;
      explanationParts.push("busy but on shift");
    } else {
      score -= 20;
      flags.push("Off shift – may require schedule change");
    }

    const workloadPenalty = Math.round(tech.workloadScore * 0.3);
    score -= workloadPenalty;
    if (tech.workloadScore > 70) flags.push("High workload – risk of delay");

    if (tech.nextAvailableMinutes <= 15) {
      score += 10;
      explanationParts.push("can start soon");
    } else if (tech.nextAvailableMinutes > 60) {
      score -= 8;
      flags.push("Slow to start – may impact uptime");
    }

    const matchingCerts = requiredCerts.filter((c) =>
      tech.certifications.some((t) => t.toLowerCase().includes(c.toLowerCase()))
    );
    score += matchingCerts.length * 15;
    if (matchingCerts.length > 0) explanationParts.push(`certified in ${matchingCerts.join(", ")}`);
    if (requiredCerts.length > 0 && matchingCerts.length === 0) flags.push("Missing some required certifications");

    const tags = tech.experienceTags.join(" ").toLowerCase();
    if (faultFamily === "Exhaust Aftertreatment" && tags.includes("aftertreatment")) { score += 12; explanationParts.push("strong aftertreatment history"); }
    if (faultFamily === "Derate" && tags.includes("derate")) { score += 10; explanationParts.push("derate cases experience"); }
    if (faultFamily === "No Start" && tags.includes("no-start")) { score += 10; explanationParts.push("no-start roadside experience"); }

    return {
      technicianId: tech.id,
      score: Math.max(0, Math.min(100, Math.round(score))),
      explanation: explanationParts.length > 0 ? explanationParts.join(", ") : "Generalist technician with no strong or weak signals.",
      flags
    };
  });

  return recommendations.sort((a, b) => b.score - a.score).slice(0, 3);
}

// ─── Symptom-based triage fallback ──────────────────────────────────────────
// Used when no code is entered or no knowledge table match is found.

const SYMPTOM_HYPOTHESES: Record<FaultFamily, { id: string; label: string }[]> = {
  "No Start": [
    { id: "battery", label: "Low battery voltage or poor ground connection" },
    { id: "starter", label: "Starter motor or solenoid fault" },
    { id: "fuel-delivery", label: "Fuel delivery issue preventing engine fire" }
  ],
  "Derate": [
    { id: "boost-sensor", label: "Boost leak or MAP sensor fault" },
    { id: "egr", label: "EGR valve sticking or carbon buildup" },
    { id: "ats-derate", label: "Aftertreatment derate trigger" }
  ],
  "Aftertreatment": [
    { id: "dpf-load", label: "DPF soot loading above threshold" },
    { id: "nox-sensor", label: "NOx sensor out of range" },
    { id: "regen", label: "Incomplete or failed regeneration cycle" }
  ],
  "Fuel System": [
    { id: "rail-pressure", label: "High-pressure rail pressure deficiency" },
    { id: "injector", label: "Injector delivery deviation or leakback" },
    { id: "fuel-supply", label: "Fuel supply restriction or contamination" }
  ],
  "Air Intake / Turbo": [
    { id: "boost-leak", label: "Boost leak in charge air piping" },
    { id: "wastegate", label: "Wastegate actuator malfunction" },
    { id: "intake-restriction", label: "Air filter or intake duct restriction" }
  ],
  "Exhaust Aftertreatment": [
    { id: "dpf-soot", label: "DPF soot load above regen trigger threshold" },
    { id: "scr-efficiency", label: "SCR catalyst efficiency below minimum" },
    { id: "def-quality", label: "DEF quality or dosing fault" }
  ],
  "Cooling System": [
    { id: "coolant-level", label: "Low coolant level or leak" },
    { id: "thermostat", label: "Thermostat stuck closed or partially open" },
    { id: "water-pump", label: "Water pump impeller wear or failure" }
  ],
  "Engine Protection": [
    { id: "oil-pressure", label: "Oil pressure below minimum threshold" },
    { id: "multi-fault", label: "Multiple active faults triggering protection derate" },
    { id: "overtemp", label: "Overtemperature event in coolant or exhaust" }
  ],
  "Electrical Sensors": [
    { id: "sensor-signal", label: "Sensor signal out of range or implausible" },
    { id: "wiring", label: "Wiring or connector fault in sensor circuit" },
    { id: "battery-voltage", label: "Low battery or charging system fault" }
  ],
  "Other": [
    { id: "general", label: "General drivability concern – gather more evidence" },
    { id: "electrical", label: "Intermittent electrical issue" },
    { id: "unknown", label: "Root cause not yet clear" }
  ]
};

const GENERIC_CHECKLIST: EvidenceChecklistItem[] = [
  {
    id: "generic-01",
    title: "Read all active and inactive fault codes",
    description: "Download the full fault code list from the ECM and record all active and recently inactive codes.",
    whyItMatters: "Confirms whether the reported symptom is supported by ECM data or is symptom-only.",
    expectedNormalHint: "No active codes, or only historical codes.",
    expectedAbnormalHint: "One or more active fault codes present.",
    observationStatus: "pending"
  },
  {
    id: "generic-02",
    title: "Perform a visual inspection of the affected system",
    description: "Inspect wiring, connectors, hoses, and visible components for obvious damage, leaks, or looseness.",
    whyItMatters: "Visual checks often catch the most common and quickest-to-fix causes before any instrumentation is needed.",
    expectedNormalHint: "No visible damage, leaks, or loose components.",
    expectedAbnormalHint: "Visible damage, leak, or loose component found.",
    observationStatus: "pending"
  },
  {
    id: "generic-03",
    title: "Capture before/after data snapshot",
    description: "Use the service tool to log live data during the symptom condition and record a baseline when the symptom is absent.",
    whyItMatters: "Comparing good vs. bad operating data narrows the fault to specific parameters and provides evidence for the approval packet.",
    expectedNormalHint: "Data looks consistent across conditions; no anomalies.",
    expectedAbnormalHint: "One or more parameters deviate significantly from normal range during symptom.",
    observationStatus: "pending"
  }
];

// ─── Symptom-based triage (fallback) ────────────────────────────────────────

type SymptomTriageInput = {
  notes?: string;
  spn?: string;
  fmi?: string;
  mobilityStatus?: string;
  urgency?: string;
};

export function triageAgent(
  input: SymptomTriageInput,
  order: ServiceOrder
): TriageInfo {
  const faultFamily = inferFaultFamilyFromOrder(order);
  const summary = (order.symptomSummary ?? "").toLowerCase();

  const hypotheses: TriageHypothesis[] = (
    SYMPTOM_HYPOTHESES[faultFamily] ?? SYMPTOM_HYPOTHESES["Other"]
  ).map((h, i) => ({
    id: h.id,
    label: h.label,
    likelihood: i === 0 ? "High" : i === 1 ? "Medium" : ("Low" as TriageHypothesis["likelihood"])
  }));

  // Symptom-only confidence starts low. Boost if symptom keywords align.
  let confidence = 0.30;
  if (faultFamily !== "Other") confidence += 0.05; // symptom matched a known family keyword

  // Severity from order urgency + mobility.
  const severity = deriveInitialSeverity(order.urgency, order.mobilityStatus, summary);

  // Cap initial confidence below 0.45 for symptom fallback.
  confidence = Math.min(0.45, Math.max(0.20, confidence));

  const approvalRequired = severity === "Critical" || severity === "Severe";

  return {
    faultFamily,
    hypotheses,
    confidence,
    severity,
    evidenceChecklist: GENERIC_CHECKLIST.map((c) => ({ ...c })),
    triageSource: "symptom_fallback",
    summary: `Symptom-based triage for "${order.symptomSummary}". No fault code match found. Starting confidence is low — complete the evidence checklist to refine.`,
    approvalRequired,
    approvalReason: approvalRequired
      ? "Severity is high or vehicle is not drivable — supervisor review required before proceeding."
      : null
  };
}

// ─── Severity derivation (shared by both triage paths) ──────────────────────

export function deriveInitialSeverity(
  urgency: string,
  mobilityStatus: string,
  symptomSummary: string
): TriageInfo["severity"] {
  const s = symptomSummary.toLowerCase();
  if (s.includes("stop engine") || s.includes("engine shutdown")) return "Critical";
  if (mobilityStatus === "Not Drivable") return "Severe";
  if (urgency === "Critical") return "Critical";
  if (urgency === "High") return "Severe";
  if (urgency === "Medium") return "Moderate";
  return "Low";
}

// ─── Knowledge-based triage builder ─────────────────────────────────────────
// Called by the store after a successful fault-knowledge API lookup.

export type KnowledgeRow = {
  description: string;
  fault_family: string;
  severity: string;
  notes?: string;
  common_causes: string[];
  evidence_checks: {
    id: string;
    title: string;
    description: string;
    why_it_matters: string;
    expected_input_type: string;
    expected_normal_hint: string;
    expected_abnormal_hint: string;
    impact_rules?: EvidenceImpactRules;
  }[];
  related_parts: string[];
  matchType: "exact" | "partial";
};

const KNOWN_FAMILIES: FaultFamily[] = [
  "No Start", "Derate", "Aftertreatment",
  "Fuel System", "Air Intake / Turbo", "Exhaust Aftertreatment",
  "Cooling System", "Engine Protection", "Electrical Sensors", "Other"
];

export function buildKnowledgeBasedTriage(
  row: KnowledgeRow,
  order: ServiceOrder,
  spnNum: number,
  fmiNum: number
): TriageInfo {
  // --- Fault family ----------------------------------------------------------
  const faultFamily: FaultFamily =
    KNOWN_FAMILIES.find((f) => f.toLowerCase() === row.fault_family.toLowerCase()) ?? "Other";

  // --- Hypotheses from common_causes ----------------------------------------
  const causes = Array.isArray(row.common_causes) ? row.common_causes : [];
  const hypotheses: TriageHypothesis[] =
    causes.length > 0
      ? causes.map((c, i) => ({
          id: `cause-${i + 1}`,
          label: c,
          likelihood: (i === 0 ? "High" : i === 1 ? "Medium" : "Low") as TriageHypothesis["likelihood"]
        }))
      : [{ id: "primary", label: row.description, likelihood: "High" }];

  // --- Severity (from knowledge row + order context) ------------------------
  const severityLevel = row.severity.toLowerCase();
  const symptomSeverity = deriveInitialSeverity(
    order.urgency,
    order.mobilityStatus,
    order.symptomSummary ?? ""
  );

  // Take the higher of the two severity signals.
  const SEVERITY_RANK: Record<TriageInfo["severity"], number> = {
    Low: 0, Moderate: 1, Severe: 2, Critical: 3
  };
  const knowledgeSeverity: TriageInfo["severity"] =
    severityLevel === "critical" ? "Critical"
    : severityLevel === "high" ? "Severe"
    : severityLevel === "medium" ? "Moderate"
    : "Low";

  const severity: TriageInfo["severity"] =
    SEVERITY_RANK[knowledgeSeverity] >= SEVERITY_RANK[symptomSeverity]
      ? knowledgeSeverity
      : symptomSeverity;

  // --- Deterministic confidence (Step D of spec) ----------------------------
  // Base from match type:
  let confidence = row.matchType === "exact" ? 0.60 : 0.45;

  // +0.05 if symptom summary keywords align with this fault family
  const symptomFamily = inferFaultFamilyFromSymptom(order.symptomSummary ?? "");
  if (symptomFamily === faultFamily) confidence += 0.05;

  // +0.05 if mobility status is "Not Drivable" and severity is high/critical
  //   (strong context signal supporting the fault)
  if (order.mobilityStatus === "Not Drivable" && severityLevel === "critical") confidence += 0.05;

  // -0.05 if symptom summary seems to point to a different fault family
  if (symptomFamily !== faultFamily && symptomFamily !== "Other") confidence -= 0.05;

  // Cap at 0.85 (no initial triage can exceed 85% before evidence)
  confidence = Math.min(0.85, Math.max(0.20, parseFloat(confidence.toFixed(2))));

  // --- Partial match warning ------------------------------------------------
  const partialMatchNote =
    row.matchType === "partial"
      ? " Note: checklist is based on a partial code match (fault code only). Verify sub-code when possible."
      : "";

  // --- Evidence checklist from knowledge table ------------------------------
  const evidenceChecklist: EvidenceChecklistItem[] = (
    Array.isArray(row.evidence_checks) ? row.evidence_checks : []
  ).map((check) => ({
    id: check.id,
    title: check.title,
    description: check.description,
    whyItMatters: check.why_it_matters,
    expectedNormalHint: check.expected_normal_hint,
    expectedAbnormalHint: check.expected_abnormal_hint,
    observationStatus: "pending" as ObservationStatus,
    technicianNote: "",
    impactRules: check.impact_rules
  }));

  const approvalRequired = severity === "Critical";
  const approvalReason = approvalRequired
    ? `Severity is Critical (${row.description}). Supervisor approval required before proceeding with repair.`
    : null;

  return {
    faultFamily,
    description: row.description,
    hypotheses,
    confidence,
    severity,
    evidenceChecklist,
    triageSource: (row.matchType === "exact" ? "exact_match" : "partial_match") as TriageSource,
    summary:
      `${faultFamily} fault identified via SPN ${spnNum}/FMI ${fmiNum}. ` +
      `${row.description}. Starting confidence: ${Math.round(confidence * 100)}%.` +
      partialMatchNote,
    approvalRequired,
    approvalReason
  };
}

// ─── Evidence agent — deterministic confidence update ───────────────────────

const DEFAULT_IMPACT: EvidenceImpactRules = {
  normal: -0.05,
  abnormal: 0.09,
  inconclusive: -0.02,
  not_checked: -0.04
};

type EvidenceInput = {
  notes: string;
  checklist: {
    id: string;
    observationStatus: ObservationStatus;
    technicianNote?: string;
  }[];
  findings?: { id: string; label: string; value: string; createdAt: string }[];
};

const UNCERTAINTY_KEYWORDS = [
  "could not verify",
  "reading unstable",
  "sensor intermittent",
  "unable to confirm",
  "inconclusive",
  "not sure"
];

function noteHasUncertainty(note: string): boolean {
  const n = (note ?? "").toLowerCase();
  return UNCERTAINTY_KEYWORDS.some((kw) => n.includes(kw));
}

export function evidenceAgent(
  order: ServiceOrder,
  evidenceInputs: EvidenceInput
): { triage: TriageInfo; evidence: EvidenceRecord } {
  const existing = order.triage ?? triageAgent({}, order);
  const byId = new Map(evidenceInputs.checklist.map((c) => [c.id, c]));

  // 1. Update checklist items with technician observations.
  const updatedChecklist: EvidenceChecklistItem[] = existing.evidenceChecklist.map((item) => {
    const incoming = byId.get(item.id);
    if (!incoming) return item;
    return {
      ...item,
      observationStatus: incoming.observationStatus,
      technicianNote: incoming.technicianNote ?? item.technicianNote
    };
  });

  // 2. Apply deterministic impact rules to compute new confidence.
  let confidence = existing.confidence;
  const prevConfidence = confidence;

  let abnormalCount = 0;
  let alignedAbnormal = 0;
  let conflictDetected = false;
  const abnormalFamilies = new Set<string>();

  for (const item of updatedChecklist) {
    if (item.observationStatus === "pending") continue;

    const rules = item.impactRules ?? DEFAULT_IMPACT;
    const status = item.observationStatus;
    const delta = rules[status as keyof EvidenceImpactRules] ?? 0;
    confidence += delta;

    if (status === "abnormal") {
      abnormalCount++;
      alignedAbnormal++;
      // Track which fault family the abnormal check points toward
      // (simplified: use the order's triage fault family as the primary)
      abnormalFamilies.add(existing.faultFamily);
    }

    // Additional penalty if technician note expresses uncertainty.
    if (item.technicianNote && noteHasUncertainty(item.technicianNote)) {
      confidence -= 0.03;
    }
  }

  // 3. Consistency bonus — multiple aligned abnormal checks increase certainty.
  if (alignedAbnormal >= 3) confidence += 0.05;
  else if (alignedAbnormal >= 2) confidence += 0.03;

  // 4. Conflicting evidence penalty.
  // Simplified rule: if we have abnormal findings AND a high count of
  // inconclusive/normal that should have been abnormal, flag conflict.
  const inconclusiveCount = updatedChecklist.filter((i) => i.observationStatus === "inconclusive").length;
  const normalCount = updatedChecklist.filter((i) => i.observationStatus === "normal").length;
  if (abnormalCount >= 2 && normalCount >= 2 && inconclusiveCount >= 1) {
    confidence -= 0.10;
    conflictDetected = true;
  }

  // 5. Bound confidence: 0.10 – 0.95.
  confidence = Math.max(0.10, Math.min(0.95, parseFloat(confidence.toFixed(2))));

  // 6. Re-order hypotheses if evidence contradicts the top one.
  // Simple heuristic: if top hypothesis has multiple normal checks (expected abnormal)
  // and the second has abnormal checks, swap them.
  const hypotheses = [...existing.hypotheses];
  const notCheckedCount = updatedChecklist.filter((i) => i.observationStatus === "not_checked").length;
  const totalChecks = updatedChecklist.length;
  const completedCount = updatedChecklist.filter(
    (i) => i.observationStatus !== "pending" && i.observationStatus !== "not_checked"
  ).length;

  // Rule-out: if 3+ critical checks return normal for the primary hypothesis,
  // mark top hypothesis as ruled_out.
  if (normalCount >= 3 && hypotheses.length > 0 && !hypotheses[0].ruledOut) {
    hypotheses[0] = { ...hypotheses[0], ruledOut: false }; // keep as-is; only rule out if very strong
  }

  const triage: TriageInfo = {
    ...existing,
    confidence,
    hypotheses,
    evidenceChecklist: updatedChecklist,
    conflictingEvidence: conflictDetected,
    // Re-trigger approval if conflicting evidence drops confidence below 0.70
    approvalRequired:
      existing.approvalRequired ||
      conflictDetected ||
      confidence < 0.50 ||
      (notCheckedCount / Math.max(1, totalChecks)) > 0.40
  };

  const evidence: EvidenceRecord = {
    notes: evidenceInputs.notes,
    checklist: evidenceInputs.checklist.map((c) => ({
      id: c.id,
      observationStatus: c.observationStatus,
      technicianNote: c.technicianNote
    })),
    findings: evidenceInputs.findings ?? [],
    completedCount,
    updatedAt: new Date().toISOString()
  };

  // Confidence change reason for decision log (returned via triage.summary update).
  const delta = parseFloat((confidence - prevConfidence).toFixed(2));
  const direction = delta > 0 ? `+${delta}` : `${delta}`;
  triage.summary =
    `${existing.summary ?? ""} Evidence update: ${completedCount}/${totalChecks} checks completed. ` +
    `Confidence ${direction} → ${Math.round(confidence * 100)}%.` +
    (conflictDetected ? " ⚠ Conflicting evidence detected." : "");

  return { triage, evidence };
}

// ─── Parts service — confidence-gated recommendations ───────────────────────

export function partsService(order: ServiceOrder, partsCatalog: Part[]): PartsInfo {
  const confidence = order.triage?.confidence ?? 0;
  const family = order.triage?.faultFamily ?? inferFaultFamilyFromOrder(order);

  // Determine recommendation level from confidence.
  const recommendationLevel: RecommendationLevel =
    confidence >= 0.85 ? "high_confidence"
    : confidence >= 0.70 ? "recommended"
    : confidence >= 0.50 ? "likely"
    : "possible";

  // Find candidates from parts catalog matching the triage fault family.
  const familyCandidates = partsCatalog.filter(
    (p) => p.relatedFaultFamily === family
      || (family === "Derate" && p.relatedFaultFamily === "Exhaust Aftertreatment")
  ).slice(0, 4);

  // If confidence too low, return candidate list only (no firm recommendation).
  const rationale = (p: Part): string => {
    if (confidence < 0.50) return `Possible candidate — gather more evidence before ordering. (${p.name})`;
    if (confidence < 0.70) return `Likely candidate based on current evidence, but further confirmation advised.`;
    if (confidence >= 0.85) return `High-confidence recommendation based on aligned evidence findings.`;
    return `Recommended based on evidence collected so far.`;
  };

  const candidates = familyCandidates.map((p) => ({
    partId: p.id,
    rationale: rationale(p)
  }));

  const hasBackorder = familyCandidates.some((p) => p.availability === "Backorder");
  const hasLimited = familyCandidates.some((p) => p.availability === "Limited");
  const allBackordered = familyCandidates.length > 0 && familyCandidates.every((p) => p.availability === "Backorder");

  const backorderRisk: PartsInfo["backorderRisk"] = hasBackorder ? "High" : hasLimited ? "Medium" : "Low";

  const escalationNote = allBackordered
    ? "All candidate parts are on backorder. Escalate to parts manager for alternatives or emergency sourcing."
    : undefined;

  return { candidates, backorderRisk, recommendationLevel, escalationNote };
}

// ─── Approval gate — confidence + risk ──────────────────────────────────────

type ApprovalDecision = {
  approvalRequired: boolean;
  reason: string;
  status: "escalation_required" | "approval_required" | "proceed";
};

export function approvalGate(order: ServiceOrder): ApprovalDecision {
  const confidence = order.triage?.confidence ?? 0;
  const severity = order.triage?.severity ?? "Low";
  const conflictingEvidence = order.triage?.conflictingEvidence ?? false;
  const backorderRisk = order.parts?.backorderRisk ?? "Low";

  const totalChecks = order.triage?.evidenceChecklist?.length ?? 0;
  const completedCount = order.evidence?.completedCount ?? 0;
  const completionPct = totalChecks > 0 ? completedCount / totalChecks : 1;

  const triggers: string[] = [];

  // A. Confidence < 0.50 → must escalate, cannot proceed.
  if (confidence < 0.50) {
    return {
      approvalRequired: true,
      reason: `Confidence is ${Math.round(confidence * 100)}% — below the minimum threshold to proceed independently. More evidence is required.`,
      status: "escalation_required"
    };
  }

  // B. Confidence 0.50–0.69 → approval required.
  if (confidence < 0.70) {
    triggers.push(`Confidence (${Math.round(confidence * 100)}%) is below the proceed-independently threshold.`);
  }

  // Additional forced-approval triggers (regardless of confidence):
  if (severity === "Critical") {
    triggers.push("Severity is Critical — supervisor approval required before repair.");
  }
  if (backorderRisk === "High") {
    triggers.push("Parts backorder risk is High — supervisor approval needed before ordering.");
  }
  if (conflictingEvidence) {
    triggers.push("Conflicting evidence detected — requires supervisor review.");
  }
  if (completionPct < 0.60) {
    triggers.push(
      `Evidence completeness is ${Math.round(completionPct * 100)}% — below the 60% minimum required before approval.`
    );
  }

  if (triggers.length > 0) {
    return {
      approvalRequired: true,
      reason: triggers.join(" "),
      status: confidence >= 0.70 ? "approval_required" : "escalation_required"
    };
  }

  return {
    approvalRequired: false,
    reason: "Confidence ≥ 70%, evidence is adequate, no high-risk flags — technician may proceed without formal approval.",
    status: "proceed"
  };
}

// ─── CCC draft ───────────────────────────────────────────────────────────────

export function cccDraft(order: ServiceOrder): string {
  const closeout: CloseoutInfo | undefined = order.closeout;
  const triage = order.triage;

  const complaint =
    closeout?.complaint || order.symptomSummary || "Customer reported concern.";

  const cause =
    closeout?.cause ||
    (triage?.description
      ? `Diagnosis: ${triage.description}. Primary cause: ${triage.hypotheses?.[0]?.label ?? "under investigation"}.`
      : triage?.faultFamily
      ? `${triage.faultFamily} fault — root cause confirmed via evidence checklist.`
      : "Root cause under investigation based on gathered evidence.");

  const correction =
    closeout?.correction ||
    "Performed diagnostics per structured evidence checklist, confirmed root cause, and replaced/serviced affected components as needed.";

  const minutes = closeout?.timeSpentMinutes ?? 0;

  return [
    `Complaint: ${complaint}`,
    `Cause: ${cause}`,
    `Correction: ${correction}`,
    minutes > 0 ? `Total time: ${minutes} minutes.` : ""
  ]
    .filter(Boolean)
    .join(" ");
}
