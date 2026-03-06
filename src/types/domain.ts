// Domain models for the ServiceFlow demo app.

export type TechnicianStatus = "Available" | "Busy" | "OffShift";

export type TechnicianProfile = {
  id: string;
  name: string;
  status: TechnicianStatus;
  nextAvailableMinutes: number;
  certifications: string[];
  experienceTags: string[];
  casesResolvedByFamily: {
    noStart: number;
    derate: number;
    aftertreatment: number;
  };
  workloadScore: number; // 0–100, higher means more loaded
};

export type SourceMode = "Online" | "Telematics" | "Call" | "Voice" | "Manual";

export type MobilityStatus = "At Shop" | "Roadside" | "Drivable" | "Not Drivable";

export type Urgency = "Low" | "Medium" | "High" | "Critical";

export type ServiceOrderStatus =
  | "New"
  | "Assigned"
  | "In Progress"
  | "Pending Approval"
  | "Needs More Evidence"
  | "Closed";

export type FaultFamily =
  | "No Start"
  | "Derate"
  | "Aftertreatment"
  | "Fuel System"
  | "Air Intake / Turbo"
  | "Exhaust Aftertreatment"
  | "Cooling System"
  | "Engine Protection"
  | "Electrical Sensors"
  | "Other";

export type SymptomCode = {
  spn: string;
  fmi: string;
  activeStatus: "Active" | "Inactive";
};

export type TriageHypothesis = {
  id: string;
  label: string;
  likelihood: "Low" | "Medium" | "High";
  ruledOut?: boolean;
};

// How the triage was sourced — drives confidence starting point and UI warnings.
export type TriageSource =
  | "exact_match"    // exact fault_code + sub_code hit in knowledge table
  | "partial_match"  // fault_code-only hit (no sub_code match)
  | "symptom_fallback"; // no code match; derived from symptom keywords

// Per-evidence-check impact on the running confidence score.
// Stored inside each evidence_checks entry in the knowledge table.
export type EvidenceImpactRules = {
  normal: number;       // e.g. -0.08  (reduces confidence if this check is normal)
  abnormal: number;     // e.g. +0.12  (increases confidence if abnormal finding)
  inconclusive: number; // e.g. -0.03
  not_checked: number;  // e.g. -0.05  (penalises skipped checks)
};

// Structured evidence check definition loaded from the knowledge table.
export type EvidenceCheckDef = {
  id: string;
  title: string;
  description: string;
  why_it_matters: string;
  expected_input_type: "select_with_note";
  expected_normal_hint: string;
  expected_abnormal_hint: string;
  impact_rules?: EvidenceImpactRules;
};

// The 4 observation statuses a technician can record for a checklist item.
export type ObservationStatus =
  | "pending"       // not yet addressed
  | "normal"        // check performed; finding is within expected range
  | "abnormal"      // check performed; finding is outside expected range
  | "inconclusive"  // check performed; result is ambiguous
  | "not_checked";  // technician explicitly skipped this check

// A single item in the evidence checklist as stored in service_orders.
export type EvidenceChecklistItem = {
  id: string;
  title: string;          // human-readable check title
  description: string;    // what to do
  whyItMatters: string;   // why this check is relevant to the hypothesis
  expectedNormalHint: string;
  expectedAbnormalHint: string;
  observationStatus: ObservationStatus;
  technicianNote?: string;
  impactRules?: EvidenceImpactRules;
};

export type TriageInfo = {
  faultFamily: FaultFamily;
  description?: string;          // plain-English fault description from knowledge base
  hypotheses: TriageHypothesis[];
  confidence: number;             // 0–1
  severity: "Low" | "Moderate" | "Severe" | "Critical";
  evidenceChecklist: EvidenceChecklistItem[];
  triageSource: TriageSource;
  summary?: string;               // human-readable triage summary
  approvalRequired?: boolean;     // pre-set true if severity = critical at triage time
  approvalReason?: string | null;
  conflictingEvidence?: boolean;
};

export type EvidenceRecord = {
  notes: string;
  checklist?: Pick<
    EvidenceChecklistItem,
    "id" | "observationStatus" | "technicianNote"
  >[];
  findings?: { id: string; label: string; value: string; createdAt: string }[];
  completedCount?: number;
  updatedAt: string;
};

export type RecommendationLevel =
  | "possible"        // confidence < 0.50
  | "likely"          // 0.50–0.69
  | "recommended"     // 0.70–0.84
  | "high_confidence"; // ≥ 0.85

export type PartsCandidate = {
  partId: string;
  rationale: string;
};

export type PartsInfo = {
  candidates: PartsCandidate[];
  backorderRisk: "Low" | "Medium" | "High";
  recommendationLevel?: RecommendationLevel;
  escalationNote?: string;
  /** Part IDs the technician explicitly selected on the Parts step — persisted so the
   *  workspace can restore the selection when reopened (e.g. after supervisor approval). */
  selectedPartIds?: string[];
};

export type CloseoutInfo = {
  // Core CCC fields — each generated deterministically then optionally LLM-polished.
  complaint: string;
  cause: string;
  correction: string;

  // Supporting evidence summary (used in approval packet and internal view).
  evidenceSummary?: string;

  // Full formatted CCC text (Complaint: … Cause: … Correction: …).
  cccDraft: string;

  // Logistics
  partsUsedIds: string[];
  timeSpentMinutes: number;
  finalRepairAction?: string;
  technicianFinalNotes?: string;

  // Audit fields
  generatedAt?: string;
  finalizedAt?: string;
  wasEditedByTechnician?: boolean;

  // System-generated draft preserved separately even if technician edits.
  systemGeneratedComplaint?: string;
  systemGeneratedCause?: string;
  systemGeneratedCorrection?: string;
};

export type DispatchType = "Shop" | "Field" | "Remote";

export type ServiceOrder = {
  id: string;
  createdAt: string;
  sourceMode: SourceMode;
  vehicleId: string;
  engineModel: string;
  location: string;
  mobilityStatus: MobilityStatus;
  urgency: Urgency;
  symptomSummary: string;
  codes?: SymptomCode;
  dispatchType?: DispatchType;
  status: ServiceOrderStatus;
  assignedTechnicianId?: string;
  triage?: TriageInfo;
  evidence?: EvidenceRecord;
  parts?: PartsInfo;
  closeout?: CloseoutInfo;
};

export type ApprovalStatus =
  | "Pending"
  | "Approved"
  | "Rejected"
  | "More Evidence";

export type ApprovalPacketSummary = {
  orderSummary: string;
  triage: {
    faultFamily: string;
    severity: string;
    confidence: number;
    triageSource: string;
    hypotheses: string[];
    summary?: string;
  };
  evidence: {
    completedCount: number;
    totalChecks: number;
    completionPct: number;
    abnormalCount: number;
  };
  parts: {
    candidateCount: number;
    backorderRisk: string;
    recommendationLevel?: string;
  };
  approvalReason: string;
  recommendedAction: string;
  costEstimate: number;
};

export type Approval = {
  id: string;
  orderId: string;
  createdAt: string;
  requestedBy: string;
  reason: string;
  packet: ApprovalPacketSummary;
  status: ApprovalStatus;
  supervisorComment?: string;
};

export type PartAvailability = "In Stock" | "Limited" | "Backorder";

export type Part = {
  id: string;
  name: string;
  relatedFaultFamily: FaultFamily;
  availability: PartAvailability;
  etaDays: number;
  alternatives: string[];
};

export type ActorRole = "Service Rep" | "Technician" | "Supervisor" | "Manager";

export type DecisionLogEntry = {
  id: string;
  orderId: string;
  timestamp: string;
  actorRole: ActorRole;
  action: string;
  inputs?: unknown;
  outputs?: unknown;
  confidence?: number;
};

export type TechnicianRecommendation = {
  technicianId: string;
  score: number;
  explanation: string;
  flags: string[];
};
