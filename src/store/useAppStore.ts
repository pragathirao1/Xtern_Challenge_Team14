// Single global store for the ServiceFlow demo.
// Everything is client-side; actions just mutate in-memory state and logs.

"use client";

import { create } from "zustand";
import type {
  ActorRole,
  Approval,
  CloseoutInfo,
  DecisionLogEntry,
  ObservationStatus,
  Part,
  ServiceOrder,
  TechnicianProfile,
  TechnicianRecommendation
} from "@/types/domain";
import {
  approvalGate,
  buildKnowledgeBasedTriage,
  cccDraft,
  evidenceAgent,
  partsService,
  triageAgent,
  recommendTechnicians,
  type KnowledgeRow
} from "@/mock/agents";
import {
  buildCccDraft,
  polishCccWithLlm,
  type CccInput
} from "@/mock/ccc";

export type Role = ActorRole;
export type ViewMode = "app" | "dashboard";

export type IncomingSampleId =
  | "telematics-derate"
  | "aftertreatment-backorder"
  | "no-start-roadside-offline"
  | "manual-walk-in";

type OfflineApprovalRequest = {
  id: string;
  orderId: string;
  reason: string;
  requestedBy: string;
  createdAt: string;
};

type AppState = {
  // Global UI state
  role: Role;
  viewMode: ViewMode;
  offline: boolean;
  selectedOrderId: string | null;

  // Domain collections
  technicians: TechnicianProfile[];
  orders: ServiceOrder[];
  approvals: Approval[];
  parts: Part[];
  logs: DecisionLogEntry[];
  offlineApprovalQueue: OfflineApprovalRequest[];

  // Temporary AI results (per order)
  assignmentRecommendations: Record<string, TechnicianRecommendation[]>;

  // Actions
  seedIfEmpty: () => void;
  loadInitialData: () => Promise<void>;
  setRole: (role: Role) => void;
  setViewMode: (mode: ViewMode) => void;
  setOffline: (offline: boolean) => void;
  selectOrder: (orderId: string | null) => void;

  // Order creation
  createManualOrder: (payload: Partial<ServiceOrder>) => void | Promise<void>;
  createIncomingOrderFromSample: (sampleId: IncomingSampleId) => void | Promise<void>;

  // Assignment
  generateAssignmentRecommendation: (orderId: string) => void;
  assignTechnician: (
    orderId: string,
    technicianId: string,
    dispatchType: ServiceOrder["dispatchType"]
  ) => void | Promise<void>;

  // Workspace actions
  runTriage: (orderId: string, codesAndTelemetry: unknown) => void | Promise<void>;
  updateEvidence: (
    orderId: string,
    evidenceInputs: {
      notes: string;
      checklist: { id: string; observationStatus: ObservationStatus; technicianNote?: string }[];
      findings?: { id: string; label: string; value: string; createdAt: string }[];
    }
  ) => void | Promise<void>;
  checkParts: (orderId: string) => void | Promise<void>;
  /** Persist the technician's part selections so they survive a page reload. */
  saveSelectedParts: (orderId: string, selectedPartIds: string[]) => void | Promise<void>;

  // Approvals
  requestApproval: (orderId: string) => void | Promise<void>;
  queueApprovalOffline: (orderId: string) => void;
  syncOfflineQueue: () => void;
  supervisorDecision: (
    approvalId: string,
    decision: "Approved" | "Rejected" | "More Evidence",
    comment: string
  ) => void | Promise<void>;

  // Closeout
  generateCccDraft: (orderId: string, input?: CccInput, polish?: boolean) => void | Promise<void>;
  closeOrder: (orderId: string, closeoutPayload: CloseoutInfo) => void | Promise<void>;

  // Exports
  exportOrderLogs: (orderId: string) => DecisionLogEntry[];
  exportAllLogs: () => DecisionLogEntry[];
};

// --- Helpers ----------------------------------------------------------------

const ROLE_KEY = "serviceflow-role";
const VIEW_KEY = "serviceflow-view-mode";
const OFFLINE_KEY = "serviceflow-offline";

function safeLoadString(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSaveString(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in this demo.
  }
}

function nowIso() {
  return new Date().toISOString();
}

// Map raw database rows (snake_case) into the frontend's ServiceOrder shape (camelCase).
function mapDbOrder(row: Record<string, unknown>): ServiceOrder {
  return {
    id: (row.id as string) ?? "",
    createdAt: (row.created_at as string) ?? nowIso(),
    sourceMode: (row.source_mode as ServiceOrder["sourceMode"]) ?? "Manual",
    vehicleId: (row.vehicle_id as string) ?? "UNKNOWN",
    engineModel: (row.engine_model as string) ?? "UNKNOWN",
    location: (row.location as string) ?? "Shop",
    mobilityStatus: (row.mobility_status as ServiceOrder["mobilityStatus"]) ?? "At Shop",
    urgency: (row.urgency as ServiceOrder["urgency"]) ?? "Medium",
    symptomSummary: (row.symptom_summary as string) ?? "Manual order",
    codes: row.codes as ServiceOrder["codes"],
    dispatchType: row.dispatch_type as ServiceOrder["dispatchType"],
    status: (row.status as ServiceOrder["status"]) ?? "New",
    assignedTechnicianId: row.assigned_technician_id as string | undefined,
    triage: row.triage as ServiceOrder["triage"],
    evidence: row.evidence as ServiceOrder["evidence"],
    parts: row.parts as ServiceOrder["parts"],
    closeout: row.closeout as ServiceOrder["closeout"]
  };
}

// Map DB approval row to frontend Approval type.
function mapDbApproval(row: Record<string, unknown>): Approval {
  return {
    id: (row.id as string) ?? "",
    orderId: (row.order_id as string) ?? "",
    createdAt: (row.created_at as string) ?? nowIso(),
    requestedBy: (row.requested_by as string) ?? "",
    reason: (row.reason as string) ?? "",
    packet: (row.packet as Approval["packet"]) ?? { orderSummary: "", costEstimate: 0, reason: "" },
    status: (row.status as Approval["status"]) ?? "Pending",
    supervisorComment: row.supervisor_comment as string | undefined
  };
}

// Persist order update to backend; returns updated order or null on failure.
async function patchOrder(
  orderId: string,
  payload: Record<string, unknown>
): Promise<ServiceOrder | null> {
  try {
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    const row = (await res.json()) as Record<string, unknown>;
    return mapDbOrder(row);
  } catch {
    return null;
  }
}

// Simple deterministic ID helper for demo purposes.
let idCounter = 1;
function nextId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

// Maps an agent action string to the canonical agent_id used in decision logs.
function agentIdFor(action: string): string {
  if (action.includes("Triage") || action.includes("Diagnosis")) return "sub_agent_triage_v1";
  if (action.includes("Evidence") || action.includes("Checklist") || action.includes("Finding")) return "sub_agent_evidence_v1";
  if (action.includes("Parts")) return "sub_agent_parts_v1";
  if (action.includes("Escalat") || action.includes("Approval request")) return "sub_agent_escalation_v1";
  if (action.includes("CCC") || action.includes("Documentation")) return "sub_agent_ccc_v1";
  if (action.includes("Supervisor")) return "human_supervisor";
  if (action.includes("Repair Completed") || action.includes("Order closed")) return "sub_agent_closeout_v1";
  return "sub_agent_workflow_v1";
}

// Fire-and-forget: persist a decision log entry to the backend.
// Uses the same pattern as patchOrder — never throws, so the app
// continues even if the DB is unreachable (offline or not yet set up).
function persistLog(entry: DecisionLogEntry): void {
  fetch("/api/logs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...entry,
      agentId: agentIdFor(entry.action)
    })
  }).catch(() => { /* offline or DB not set up — in-memory entry still exists */ });
}

// Convenience: persist the log entry AND return it so it can be used
// directly inside set({ logs: [...state.logs, logEntry({...})] }).
function logEntry(entry: DecisionLogEntry): DecisionLogEntry {
  persistLog(entry);
  return entry;
}

// --- Seed data --------------------------------------------------------------

const seedTechnicians: TechnicianProfile[] = [
  {
    id: "tech-001",
    name: "Marcus Johnson",
    status: "Busy",
    nextAvailableMinutes: 120,
    certifications: ["ISX15 Specialist", "Advanced Diagnostics", "Aftertreatment Systems"],
    experienceTags: ["derate", "aftertreatment", "isx15"],
    casesResolvedByFamily: { noStart: 12, derate: 31, aftertreatment: 24 },
    workloadScore: 72
  },
  {
    id: "tech-002",
    name: "Sarah Chen",
    status: "Busy",
    nextAvailableMinutes: 180,
    certifications: ["ISB6.7 Specialist", "Fuel Systems", "Electrical Diagnostics"],
    experienceTags: ["fuel-system", "no-start", "electrical"],
    casesResolvedByFamily: { noStart: 18, derate: 14, aftertreatment: 6 },
    workloadScore: 85
  },
  {
    id: "tech-003",
    name: "David Martinez",
    status: "Available",
    nextAvailableMinutes: 10,
    certifications: ["ISX15 Specialist", "ISB6.7 Specialist", "Aftertreatment Systems"],
    experienceTags: ["derate", "aftertreatment", "roadside"],
    casesResolvedByFamily: { noStart: 9, derate: 22, aftertreatment: 19 },
    workloadScore: 35
  },
  {
    id: "tech-004",
    name: "Emily Rodriguez",
    status: "Available",
    nextAvailableMinutes: 5,
    certifications: ["ISL9 Specialist", "Cooling Systems", "Preventive Maintenance"],
    experienceTags: ["cooling", "inspection", "preventive"],
    casesResolvedByFamily: { noStart: 4, derate: 8, aftertreatment: 3 },
    workloadScore: 20
  },
  {
    id: "tech-005",
    name: "James Wilson",
    status: "OffShift",
    nextAvailableMinutes: 480,
    certifications: ["ISX15 Specialist", "Field Service"],
    experienceTags: ["roadside", "no-start"],
    casesResolvedByFamily: { noStart: 15, derate: 6, aftertreatment: 2 },
    workloadScore: 0
  }
];

const seedParts: Part[] = [
  {
    id: "part-dpf-core",
    name: "DPF Core Assembly",
    relatedFaultFamily: "Aftertreatment",
    availability: "Backorder",
    etaDays: 10,
    alternatives: ["part-dpf-clean", "part-dpf-used"]
  },
  {
    id: "part-dpf-clean",
    name: "DPF Clean & Reuse Kit",
    relatedFaultFamily: "Aftertreatment",
    availability: "Limited",
    etaDays: 2,
    alternatives: []
  },
  {
    id: "part-dpf-used",
    name: "Reman DPF Assembly",
    relatedFaultFamily: "Aftertreatment",
    availability: "In Stock",
    etaDays: 1,
    alternatives: []
  },
  {
    id: "part-nox-sensor",
    name: "NOx Sensor",
    relatedFaultFamily: "Aftertreatment",
    availability: "In Stock",
    etaDays: 1,
    alternatives: []
  },
  {
    id: "part-fuel-pump",
    name: "Fuel Pump Assembly",
    relatedFaultFamily: "No Start",
    availability: "Limited",
    etaDays: 3,
    alternatives: []
  },
  {
    id: "part-battery-pack",
    name: "Battery Pack (Heavy Duty)",
    relatedFaultFamily: "No Start",
    availability: "In Stock",
    etaDays: 1,
    alternatives: []
  },
  {
    id: "part-starter",
    name: "Starter Motor",
    relatedFaultFamily: "No Start",
    availability: "In Stock",
    etaDays: 1,
    alternatives: []
  },
  {
    id: "part-egr-valve",
    name: "EGR Valve",
    relatedFaultFamily: "Derate",
    availability: "Backorder",
    etaDays: 7,
    alternatives: ["part-egr-cleaning-kit"]
  },
  {
    id: "part-egr-cleaning-kit",
    name: "EGR Cleaning Kit",
    relatedFaultFamily: "Derate",
    availability: "Limited",
    etaDays: 2,
    alternatives: []
  },
  {
    id: "part-boost-sensor",
    name: "Boost Pressure Sensor",
    relatedFaultFamily: "Derate",
    availability: "In Stock",
    etaDays: 1,
    alternatives: []
  },
  {
    id: "part-harness-repair",
    name: "Electrical Harness Repair Kit",
    relatedFaultFamily: "Other",
    availability: "Backorder",
    etaDays: 14,
    alternatives: []
  },
  {
    id: "part-regen-kit",
    name: "Forced Regen Service Kit",
    relatedFaultFamily: "Aftertreatment",
    availability: "In Stock",
    etaDays: 0,
    alternatives: []
  }
];

// Seed orders reference the new technician IDs from seedTechnicians.
const seedOrders: ServiceOrder[] = [
  {
    id: "SO-2026-0041",
    createdAt: new Date(Date.now() - 5 * 3600_000).toISOString(),
    sourceMode: "Telematics",
    vehicleId: "VH-33109",
    engineModel: "ISX15 Cummins",
    location: "I-70 Mile 210",
    mobilityStatus: "Drivable",
    urgency: "High",
    symptomSummary: "Telematics derate — active NOx sensor fault, DPF efficiency low.",
    codes: { spn: "4094", fmi: "18", activeStatus: "Active" },
    status: "In Progress",
    assignedTechnicianId: "tech-001",
    dispatchType: "Remote"
  },
  {
    id: "SO-2026-0042",
    createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
    sourceMode: "Online",
    vehicleId: "VH-55209",
    engineModel: "ISB6.7 Cummins",
    location: "Columbus Shop 1",
    mobilityStatus: "At Shop",
    urgency: "High",
    symptomSummary: "Exhaust Aftertreatment fault, primary hypothesis: Exhaust Aftertreatment. Requesting supervisor review before proceeding with repair.",
    codes: { spn: "3251", fmi: "16", activeStatus: "Active" },
    status: "Pending Approval",
    assignedTechnicianId: "tech-003",
    dispatchType: "Shop",
    triage: {
      faultFamily: "Exhaust Aftertreatment",
      description: "DPF differential pressure above threshold — regeneration blocked",
      hypotheses: [
        { id: "hyp-1", label: "DPF soot overload preventing passive regen", likelihood: "High" },
        { id: "hyp-2", label: "DOC inlet temperature sensor fault skewing regen trigger", likelihood: "Medium" },
        { id: "hyp-3", label: "Exhaust back-pressure restriction from collapsed flex pipe", likelihood: "Low" }
      ],
      confidence: 0.64,
      severity: "Severe",
      triageSource: "exact_match",
      evidenceChecklist: [
        {
          id: "chk-1", title: "Check DPF soot load percentage",
          description: "Read DPF soot load from service tool at idle.",
          whyItMatters: "High soot load directly confirms blocked passive regen as primary cause.",
          expectedNormalHint: "Soot load < 70%", expectedAbnormalHint: "Soot load ≥ 100%",
          observationStatus: "normal", technicianNote: "Normal — 0",
          impactRules: { normal: -0.08, abnormal: 0.14, inconclusive: -0.03, not_checked: -0.05 }
        },
        {
          id: "chk-2", title: "Measure exhaust back-pressure",
          description: "Install pressure gauge upstream of DPF and record reading.",
          whyItMatters: "Elevated back-pressure confirms restriction in the exhaust path.",
          expectedNormalHint: "< 5 kPa at idle", expectedAbnormalHint: "> 10 kPa at idle",
          observationStatus: "pending",
          impactRules: { normal: -0.06, abnormal: 0.12, inconclusive: -0.02, not_checked: -0.04 }
        }
      ],
      approvalRequired: true,
      approvalReason: "Diagnostic confidence at 64%. Primary hypothesis: Exhaust Aftertreatment. Requesting supervisor review before proceeding with repair."
    },
    evidence: {
      notes: "Ran forced regen twice — did not complete. DPF soot at limit.",
      checklist: [
        { id: "chk-1", observationStatus: "normal", technicianNote: "Normal — 0" },
        { id: "chk-2", observationStatus: "pending" }
      ],
      completedCount: 1,
      updatedAt: new Date(Date.now() - 1 * 3600_000).toISOString()
    }
  },
  {
    id: "SO-2026-0043",
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    sourceMode: "Call",
    vehicleId: "VH-10482",
    engineModel: "ISX15 Cummins",
    location: "Roadside – US 31",
    mobilityStatus: "Not Drivable",
    urgency: "Critical",
    symptomSummary: "No-start roadside call, starter clicks only.",
    status: "In Progress",
    assignedTechnicianId: "tech-001",
    dispatchType: "Field"
  },
  {
    id: "SO-2026-0044",
    createdAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
    sourceMode: "Telematics",
    vehicleId: "VH-72001",
    engineModel: "X15 Efficiency Cummins",
    location: "Depot B",
    mobilityStatus: "Drivable",
    urgency: "High",
    symptomSummary: "Fuel system low rail pressure — pump failure suspected.",
    codes: { spn: "2147", fmi: "2", activeStatus: "Active" },
    status: "Pending Approval",
    assignedTechnicianId: "tech-001",
    dispatchType: "Shop",
    triage: {
      faultFamily: "Fuel System",
      description: "Rail pressure below minimum threshold at idle",
      hypotheses: [
        { id: "hyp-f1", label: "Fuel transfer pump failure causing zero rail pressure", likelihood: "High" },
        { id: "hyp-f2", label: "Fuel pressure regulator stuck closed preventing fuel to injectors", likelihood: "Medium" }
      ],
      confidence: 0.62,
      severity: "Severe",
      triageSource: "exact_match",
      evidenceChecklist: [
        {
          id: "chk-f1", title: "Measure fuel rail pressure at crank",
          description: "Connect service tool and crank engine while monitoring rail pressure.",
          whyItMatters: "Zero rail pressure at crank confirms pump is not building pressure.",
          expectedNormalHint: "> 5000 PSI during cranking", expectedAbnormalHint: "0 PSI or < 500 PSI",
          observationStatus: "abnormal", technicianNote: "0 PSI (expected >5000 PSI)",
          impactRules: { normal: -0.10, abnormal: 0.15, inconclusive: -0.04, not_checked: -0.06 }
        },
        {
          id: "chk-f2", title: "Check fuel supply line for restriction",
          description: "Inspect fuel supply lines from tank to pump for kinks or blockage.",
          whyItMatters: "Restricted supply starves the pump, mimicking pump failure.",
          expectedNormalHint: "No restriction, free flow", expectedAbnormalHint: "Kinked line or low flow",
          observationStatus: "normal", technicianNote: "No restriction found",
          impactRules: { normal: -0.06, abnormal: 0.10, inconclusive: -0.02, not_checked: -0.04 }
        },
        {
          id: "chk-f3", title: "Test fuel transfer pump output",
          description: "Use service tool to command pump and measure outlet flow rate.",
          whyItMatters: "The transfer pump must deliver 60+ GPH at spec pressure to the gear pump inlet.",
          expectedNormalHint: "> 60 GPH at spec pressure", expectedAbnormalHint: "Low or zero flow output",
          observationStatus: "pending",
          impactRules: { normal: -0.08, abnormal: 0.12, inconclusive: -0.03, not_checked: -0.05 }
        },
        {
          id: "chk-f4", title: "Inspect fuel filter for contamination",
          description: "Remove and inspect primary fuel filter for debris or contamination.",
          whyItMatters: "A blocked filter will starve the pump and drop rail pressure.",
          expectedNormalHint: "Clean filter, within service interval", expectedAbnormalHint: "Heavy contamination or metal debris",
          observationStatus: "normal", technicianNote: "Light contamination, within spec",
          impactRules: { normal: -0.05, abnormal: 0.09, inconclusive: -0.02, not_checked: -0.04 }
        }
      ],
      approvalRequired: true,
      approvalReason: "High-cost repair — fuel system overhaul with low diagnostic confidence."
    },
    evidence: {
      notes: "Fuel pressure zero at crank. Supply lines clear. Filter slightly dirty but within spec.",
      checklist: [
        { id: "chk-f1", observationStatus: "abnormal", technicianNote: "0 PSI (expected >5000 PSI)" },
        { id: "chk-f2", observationStatus: "normal", technicianNote: "No restriction found" },
        { id: "chk-f3", observationStatus: "pending" },
        { id: "chk-f4", observationStatus: "normal", technicianNote: "Light contamination, within spec" }
      ],
      completedCount: 3,
      updatedAt: new Date(Date.now() - 2 * 3600_000).toISOString()
    }
  },
  {
    id: "SO-2026-0045",
    createdAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
    sourceMode: "Manual",
    vehicleId: "VH-90034",
    engineModel: "ISL9 Cummins",
    location: "Columbus Shop 2",
    mobilityStatus: "At Shop",
    urgency: "Medium",
    symptomSummary: "Coolant temp high under load — possible thermostat or water pump.",
    status: "In Progress",
    assignedTechnicianId: "tech-004",
    dispatchType: "Shop"
  },
  {
    id: "SO-2026-0046",
    createdAt: new Date(Date.now() - 24 * 3600_000).toISOString(),
    sourceMode: "Voice",
    vehicleId: "VH-11200",
    engineModel: "ISL9 Cummins",
    location: "Remote quarry",
    mobilityStatus: "Not Drivable",
    urgency: "High",
    symptomSummary: "No-start after overnight freeze. Battery replaced, engine starts normally.",
    status: "Closed",
    assignedTechnicianId: "tech-003",
    closeout: {
      complaint: "Vehicle reported no-start after overnight freeze.",
      cause: "Root cause confirmed to be discharged batteries due to extreme cold.",
      correction: "Replaced both batteries. Verified cold-start operation.",
      cccDraft: "Complaint: ...\nCause: ...\nCorrection: ...",
      partsUsedIds: ["part-battery-pack"],
      timeSpentMinutes: 90,
      finalizedAt: new Date(Date.now() - 20 * 3600_000).toISOString()
    }
  }
];

const seedApprovals: Approval[] = [
  {
    id: "approval-044",
    orderId: "SO-2026-0044",
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    requestedBy: "Technician",
    reason: "High-cost repair — fuel system overhaul with low diagnostic confidence",
    packet: {
      orderSummary: "VH-72001 · X15 Efficiency Cummins · Tech: Marcus Johnson",
      triage: {
        faultFamily: "Fuel System",
        severity: "Severe",
        confidence: 0.62,
        triageSource: "exact_match",
        hypotheses: [
          "Fuel transfer pump failure causing zero rail pressure",
          "Fuel pressure regulator stuck closed preventing fuel to injectors"
        ],
        summary: "Rail pressure zero at crank. Primary cause: pump failure. Secondary: regulator fault."
      },
      evidence: { completedCount: 3, totalChecks: 4, completionPct: 75, abnormalCount: 1 },
      parts: { candidateCount: 2, backorderRisk: "Low", recommendationLevel: "likely" },
      approvalReason: "High-cost repair — fuel system overhaul with low diagnostic confidence",
      recommendedAction: "Review findings and approve or request additional evidence.",
      costEstimate: 8750
    },
    status: "Pending"
  },
  {
    id: "approval-042",
    orderId: "SO-2026-0042",
    createdAt: new Date(Date.now() - 1 * 3600_000).toISOString(),
    requestedBy: "Technician",
    reason: "Diagnostic confidence at 64%. Primary hypothesis: Exhaust Aftertreatment. Requesting supervisor review before proceeding with repair.",
    packet: {
      orderSummary: "VH-55209 · ISB6.7 Cummins · Tech: David Martinez",
      triage: {
        faultFamily: "Exhaust Aftertreatment",
        severity: "Severe",
        confidence: 0.64,
        triageSource: "exact_match",
        hypotheses: [
          "DPF soot overload preventing passive regen",
          "DOC inlet temperature sensor fault skewing regen trigger",
          "Exhaust back-pressure restriction from collapsed flex pipe"
        ],
        summary: "DPF differential pressure above threshold. Soot load at limit. Regen not completing."
      },
      evidence: { completedCount: 1, totalChecks: 2, completionPct: 50, abnormalCount: 0 },
      parts: { candidateCount: 1, backorderRisk: "High", recommendationLevel: "likely" },
      approvalReason: "Diagnostic confidence at 64%. Primary hypothesis: Exhaust Aftertreatment. Requesting supervisor review before proceeding with repair.",
      recommendedAction: "Review findings and approve or request additional evidence.",
      costEstimate: 7724
    },
    status: "Pending"
  }
];

const seedLogs: DecisionLogEntry[] = [
  {
    id: "seed-log-1",
    orderId: "SO-2026-0046",
    timestamp: new Date(Date.now() - 18 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "Repair Completed",
    outputs: { repairTime: "1.5h", partsUsed: ["part-battery-pack"] }
  },
  {
    id: "seed-log-2",
    orderId: "SO-2026-0046",
    timestamp: new Date(Date.now() - 19 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "CCC Documentation Generated",
    outputs: { complaint: "No-start after freeze", cause: "Discharged batteries" }
  },
  {
    id: "seed-log-3",
    orderId: "SO-2026-0044",
    timestamp: new Date(Date.now() - 2 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "Checklist Finding Recorded",
    outputs: { check: "Measure fuel rail pressure at crank", result: "Abnormal — 0 PSI" }
  },
  {
    id: "seed-log-4",
    orderId: "SO-2026-0044",
    timestamp: new Date(Date.now() - 2.5 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "Diagnostic Triage Complete",
    outputs: { faultFamily: "Fuel System", confidence: 0.62, severity: "Severe" }
  },
  {
    id: "seed-log-5",
    orderId: "SO-2026-0044",
    timestamp: new Date(Date.now() - 2.1 * 3600_000).toISOString(),
    actorRole: "Supervisor",
    action: "Escalation Triggered",
    outputs: { reason: "Diagnostic confidence 62% below threshold, estimated cost $8,750 exceeds limit." }
  },
  {
    id: "seed-log-6",
    orderId: "SO-2026-0042",
    timestamp: new Date(Date.now() - 1 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "Checklist Finding Recorded",
    outputs: { check: "Check DPF soot load percentage", result: "Normal — 0" }
  },
  {
    id: "seed-log-7",
    orderId: "SO-2026-0042",
    timestamp: new Date(Date.now() - 1.5 * 3600_000).toISOString(),
    actorRole: "Technician",
    action: "Diagnostic Triage Complete",
    outputs: { faultFamily: "Exhaust Aftertreatment", confidence: 0.64, severity: "Severe" }
  }
];

// --- Store implementation ---------------------------------------------------

export const useAppStore = create<AppState>((set, get) => ({
  role: "Service Rep",
  viewMode: "app",
  offline: false,
  selectedOrderId: null,

  technicians: [],
  orders: [],
  approvals: [],
  parts: [],
  logs: [],
  offlineApprovalQueue: [],
  assignmentRecommendations: {},

  seedIfEmpty: () => {
    const state = get();
    if (state.orders.length > 0) return;

    set({
      technicians: seedTechnicians,
      orders: seedOrders,
      approvals: seedApprovals,
      parts: seedParts,
      logs: seedLogs
    });

    // Hydrate role/view/offline from localStorage if present.
    const storedRole = safeLoadString(ROLE_KEY) as Role | null;
    const storedView = safeLoadString(VIEW_KEY) as ViewMode | null;
    const storedOffline = safeLoadString(OFFLINE_KEY);

    set((prev) => ({
      role: storedRole ?? prev.role,
      viewMode: storedView ?? prev.viewMode,
      offline: storedOffline === "true" ? true : prev.offline
    }));
  },

  // Try to hydrate from backend APIs first; fall back to local seed data.
  loadInitialData: async () => {
    const state = get();
    if (state.orders.length > 0) return;

    try {
      const [ordersRes, approvalsRes, techniciansRes, partsRes, logsRes] = await Promise.all([
        fetch("/api/orders"),
        fetch("/api/approvals"),
        fetch("/api/technicians"),
        fetch("/api/parts"),
        fetch("/api/logs")
      ]);

      if (!ordersRes.ok) throw new Error("Failed to load orders from API");

      const ordersRaw = (await ordersRes.json()) as Record<string, unknown>[];
      const orders: ServiceOrder[] = ordersRaw.map((row) => mapDbOrder(row));

      let approvals = seedApprovals;
      if (approvalsRes.ok) {
        const approvalsRaw = (await approvalsRes.json()) as Record<string, unknown>[];
        if (approvalsRaw.length > 0) {
          approvals = approvalsRaw.map((row) => mapDbApproval(row));
        }
      }

      // Use backend technicians if available; otherwise fall back to seed data.
      let technicians = seedTechnicians;
      if (techniciansRes.ok) {
        const techRaw = (await techniciansRes.json()) as TechnicianProfile[];
        if (techRaw.length > 0) technicians = techRaw;
      }

      // Use backend parts catalog if available; otherwise fall back to seed data.
      let parts = seedParts;
      if (partsRes.ok) {
        const partsRaw = (await partsRes.json()) as Part[];
        if (partsRaw.length > 0) parts = partsRaw;
      }

      // Use backend logs if available; otherwise show seed logs so the
      // supervisor overview has something to display from the start.
      let logs = seedLogs;
      if (logsRes.ok) {
        const logsRaw = (await logsRes.json()) as DecisionLogEntry[];
        if (logsRaw.length > 0) logs = logsRaw;
      }

      set({
        technicians,
        orders,
        approvals,
        parts,
        logs
      });

      const storedRole = safeLoadString(ROLE_KEY) as Role | null;
      const storedView = safeLoadString(VIEW_KEY) as ViewMode | null;
      const storedOffline = safeLoadString(OFFLINE_KEY);

      set((prev) => ({
        role: storedRole ?? prev.role,
        viewMode: storedView ?? prev.viewMode,
        offline: storedOffline === "true" ? true : prev.offline
      }));
    } catch {
      get().seedIfEmpty();
    }
  },

  setRole: (role) => {
    safeSaveString(ROLE_KEY, role);
    set({ role });
  },

  setViewMode: (mode) => {
    safeSaveString(VIEW_KEY, mode);
    set({ viewMode: mode });
  },

  setOffline: (offline) => {
    safeSaveString(OFFLINE_KEY, offline ? "true" : "false");
    set({ offline });
  },

  selectOrder: (orderId) => {
    set({ selectedOrderId: orderId });
  },

  createManualOrder: async (payload) => {
    const id = payload.id ?? nextId("order");
    const order: ServiceOrder = {
      id,
      createdAt: nowIso(),
      sourceMode: payload.sourceMode ?? "Manual",
      vehicleId: payload.vehicleId ?? "UNKNOWN",
      engineModel: payload.engineModel ?? "UNKNOWN",
      location: payload.location ?? "Shop",
      mobilityStatus: payload.mobilityStatus ?? "At Shop",
      urgency: payload.urgency ?? "Medium",
      symptomSummary: payload.symptomSummary ?? "Manual order",
      status: "New"
    };

    const body = {
      id,
      source_mode: order.sourceMode,
      vehicle_id: order.vehicleId,
      engine_model: order.engineModel,
      location: order.location,
      mobility_status: order.mobilityStatus,
      urgency: order.urgency,
      symptom_summary: order.symptomSummary,
      status: order.status,
      codes: payload.codes ?? null
    };

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (res.ok) {
        const row = (await res.json()) as Record<string, unknown>;
        order.createdAt = (row.created_at as string) ?? order.createdAt;
      }
    } catch {
      // fallback: persist only in memory
    }

    set((state) => ({
      orders: [order, ...state.orders],
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId: order.id,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Manual order created",
          inputs: payload
        }
      ]
    }));
  },

  createIncomingOrderFromSample: async (sampleId) => {
    let payload: Partial<ServiceOrder>;

    if (sampleId === "telematics-derate") {
      payload = {
        sourceMode: "Telematics",
        vehicleId: "VIN-TELEM-001",
        engineModel: "X15",
        location: "I-65 Mile 102",
        mobilityStatus: "Drivable",
        urgency: "High",
        symptomSummary:
          "Telematics derate with active NOx sensor and aftertreatment warnings.",
        codes: { spn: "4094", fmi: "18", activeStatus: "Active" },
        status: "New"
      };
    } else if (sampleId === "aftertreatment-backorder") {
      payload = {
        sourceMode: "Telematics",
        vehicleId: "VIN-AFT-002",
        engineModel: "X15",
        location: "Columbus Shop 1",
        mobilityStatus: "Drivable",
        urgency: "High",
        symptomSummary:
          "Aftertreatment efficiency low, likely DPF core replacement with backorder risk.",
        status: "New"
      };
    } else if (sampleId === "no-start-roadside-offline") {
      payload = {
        sourceMode: "Call",
        vehicleId: "VIN-NOSTART-003",
        engineModel: "ISB6.7",
        location: "Roadside – US 31",
        mobilityStatus: "Not Drivable",
        urgency: "Critical",
        symptomSummary:
          "No-start roadside event, starter clicks only after overnight cold soak.",
        status: "New"
      };
    } else {
      // manual-walk-in
      payload = {
        sourceMode: "Manual",
        vehicleId: "VIN-WALKIN-004",
        engineModel: "X15",
        location: "Columbus Shop 2",
        mobilityStatus: "At Shop",
        urgency: "Medium",
        symptomSummary:
          "Walk-in customer with rough idle and smoke complaint, no codes captured yet.",
        status: "New"
      };
    }

    // Create the order and log that a structured sample was used.
    const before = get().orders;
    await get().createManualOrder(payload);
    const after = get().orders;
    const createdOrder = after.find((o) => !before.some((b) => b.id === o.id));

    set((state) => ({
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId: createdOrder?.id ?? "unknown",
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Incoming order sample used",
          inputs: { sampleId }
        }
      ]
    }));
  },

  generateAssignmentRecommendation: (orderId) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    // Compute deterministic recommendations using the mock agent.
    const recs = recommendTechnicians(order, state.technicians);

    set({
      assignmentRecommendations: {
        ...state.assignmentRecommendations,
        [orderId]: recs
      },
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Assignment recommendations generated",
          outputs: recs
        }
      ]
    });
  },

  assignTechnician: async (orderId, technicianId, dispatchType) => {
    const dispatch = dispatchType ?? "Shop";
    const updated = await patchOrder(orderId, {
      status: "Assigned",
      assigned_technician_id: technicianId,
      dispatch_type: dispatch
    });

    set((state) => ({
      orders: state.orders.map((o) =>
        o.id === orderId
          ? updated ?? {
              ...o,
              assignedTechnicianId: technicianId,
              dispatchType: dispatch,
              status: "Assigned"
            }
          : o
      ),
      assignmentRecommendations: {
        ...state.assignmentRecommendations,
        [orderId]: []
      },
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Technician assigned",
          inputs: { technicianId, dispatchType: dispatch }
        }
      ]
    }));
  },

  runTriage: async (orderId, codesAndTelemetry) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    type InputShape = {
      spn?: string;
      fmi?: string;
      notes?: string;
      codes?: ServiceOrder["codes"];
    };

    const input = codesAndTelemetry as InputShape;
    const spnNum =
      input.spn && /^\d+$/.test(input.spn.trim()) ? Number(input.spn.trim()) : null;
    const fmiNum =
      input.fmi && /^\d+$/.test(input.fmi.trim()) ? Number(input.fmi.trim()) : null;

    let triage = order.triage ?? null;
    let evidence = order.evidence ?? null;

    // ── STEP A: Query fault_code_knowledge (exact → partial → symptom fallback) ──
    if (spnNum !== null) {
      try {
        const url = fmiNum !== null
          ? `/api/fault-knowledge?fault_code=${spnNum}&sub_code=${fmiNum}`
          : `/api/fault-knowledge?fault_code=${spnNum}`;
        const res = await fetch(url);

        if (res.ok) {
          const row = (await res.json()) as KnowledgeRow;

          // ── STEPS B–E: Build triage from knowledge row ──
          triage = buildKnowledgeBasedTriage(row, order, spnNum, fmiNum ?? 0);

          // Initialise evidence checklist state from the knowledge-based triage.
          evidence = {
            notes: "",
            checklist: triage.evidenceChecklist.map((c) => ({
              id: c.id,
              observationStatus: "pending" as const,
              technicianNote: ""
            })),
            findings: [],
            completedCount: 0,
            updatedAt: nowIso()
          };
        }
        // If API returns 404, triage stays null → falls through to symptom fallback below.
      } catch {
        // Network error → fall through to symptom fallback.
      }
    }

    // ── Fallback: symptom-only triage ──
    if (!triage) {
      triage = triageAgent(codesAndTelemetry as InputShape, order);
      evidence = {
        notes: "",
        checklist: triage.evidenceChecklist.map((c) => ({
          id: c.id,
          observationStatus: "pending" as const,
          technicianNote: ""
        })),
        findings: [],
        completedCount: 0,
        updatedAt: nowIso()
      };
    }

    const updated = await patchOrder(orderId, {
      triage,
      ...(evidence ? { evidence } : {})
    });

    set({
      orders: state.orders.map((o) =>
        o.id === orderId
          ? updated ?? { ...o, triage: triage ?? undefined, ...(evidence ? { evidence } : {}) }
          : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Triage run",
          inputs: { spn: input.spn, fmi: input.fmi, notes: input.notes },
          outputs: {
            faultFamily: triage.faultFamily,
            triageSource: triage.triageSource,
            confidence: triage.confidence,
            severity: triage.severity,
            approvalRequired: triage.approvalRequired
          },
          confidence: triage.confidence
        }
      ]
    });
  },

  updateEvidence: async (orderId, evidenceInputs) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    const { triage, evidence } = evidenceAgent(order, evidenceInputs);
    const updated = await patchOrder(orderId, { triage, evidence });

    set({
      orders: state.orders.map((o) =>
        o.id === orderId
          ? updated ?? {
              ...o,
              status:
                o.status === "Needs More Evidence" ? "In Progress" : o.status,
              triage,
              evidence
            }
          : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Evidence updated",
          inputs: evidenceInputs,
          confidence: triage.confidence
        }
      ]
    });
  },

  checkParts: async (orderId) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    const partsInfo = partsService(order, state.parts);
    const updated = await patchOrder(orderId, { parts: partsInfo });

    set({
      orders: state.orders.map((o) =>
        o.id === orderId ? (updated ?? { ...o, parts: partsInfo }) : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Parts checked",
          outputs: partsInfo
        }
      ]
    });
  },

  saveSelectedParts: async (orderId, selectedPartIds) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order?.parts) return;

    const updatedParts = { ...order.parts, selectedPartIds };
    const updated = await patchOrder(orderId, { parts: updatedParts });

    set({
      orders: state.orders.map((o) =>
        o.id === orderId ? (updated ?? { ...o, parts: updatedParts }) : o
      )
    });
  },

  requestApproval: async (orderId) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    const gate = approvalGate(order);
    if (!gate.approvalRequired) {
      set({
        logs: [
          ...state.logs,
          {
            id: nextId("log"),
            orderId,
            timestamp: nowIso(),
            actorRole: state.role,
            action: "Approval not required",
            outputs: gate
          }
        ]
      });
      return;
    }

    const approvalId = nextId("approval");
    const totalChecks = order.triage?.evidenceChecklist?.length ?? 0;
    const completedCount = order.evidence?.completedCount ?? 0;
    const abnormalCount = order.evidence?.checklist?.filter(
      (c) => c.observationStatus === "abnormal"
    ).length ?? 0;
    const packet = {
      orderSummary: `${order.vehicleId} — ${order.symptomSummary ?? ""}`,
      triage: {
        faultFamily: order.triage?.faultFamily ?? "Other",
        severity: order.triage?.severity ?? "Low",
        confidence: order.triage?.confidence ?? 0,
        triageSource: order.triage?.triageSource ?? "symptom_fallback",
        hypotheses: (order.triage?.hypotheses ?? []).map((h) => h.label),
        summary: order.triage?.summary
      },
      evidence: {
        completedCount,
        totalChecks,
        completionPct: totalChecks > 0 ? Math.round((completedCount / totalChecks) * 100) : 0,
        abnormalCount
      },
      parts: {
        candidateCount: order.parts?.candidates?.length ?? 0,
        backorderRisk: order.parts?.backorderRisk ?? "Low",
        recommendationLevel: order.parts?.recommendationLevel,
        selectedPartIds: order.parts?.selectedPartIds ?? []
      },
      approvalReason: gate.reason,
      recommendedAction:
        gate.status === "escalation_required"
          ? "Do not proceed with repair. More evidence or escalation required."
          : "Review findings and approve or request additional evidence.",
      costEstimate: 0
    };

    try {
      await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: approvalId,
          order_id: orderId,
          requested_by: state.role,
          reason: gate.reason,
          status: "Pending",
          packet
        })
      });
      await patchOrder(orderId, { status: "Pending Approval" });
    } catch {
      // persist only in memory
    }

    const approval: Approval = {
      id: approvalId,
      orderId,
      createdAt: nowIso(),
      requestedBy: state.role,
      reason: gate.reason,
      packet,
      status: "Pending"
    };

    set({
      approvals: [...state.approvals, approval],
      orders: state.orders.map((o) =>
        o.id === orderId ? { ...o, status: "Pending Approval" } : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Approval requested",
          outputs: approval
        }
      ]
    });
  },

  queueApprovalOffline: (orderId) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    const gate = approvalGate(order);

    set({
      offlineApprovalQueue: [
        ...state.offlineApprovalQueue,
        {
          id: nextId("offline-approval"),
          orderId,
          reason: gate.reason,
          requestedBy: state.role,
          createdAt: nowIso()
        }
      ],
      orders: state.orders.map((o) =>
        o.id === orderId ? { ...o, status: "Pending Approval" } : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Approval queued while offline",
          outputs: gate
        }
      ]
    });
  },

  syncOfflineQueue: () => {
    const state = get();
    if (state.offlineApprovalQueue.length === 0) return;

    const newApprovals: Approval[] = state.offlineApprovalQueue.map((req) => ({
      id: nextId("approval"),
      orderId: req.orderId,
      createdAt: nowIso(),
      requestedBy: req.requestedBy,
      reason: req.reason,
      packet: {
        orderSummary:
          state.orders.find((o) => o.id === req.orderId)?.symptomSummary ??
          "Offline approval request",
        triage: {
          faultFamily: "Other",
          severity: "Medium",
          confidence: 0,
          triageSource: "symptom_fallback",
          hypotheses: []
        },
        evidence: { completedCount: 0, totalChecks: 0, completionPct: 0, abnormalCount: 0 },
        parts: { candidateCount: 0, backorderRisk: "Low" },
        approvalReason: req.reason,
        recommendedAction: "Review offline escalation request.",
        costEstimate: 0
      },
      status: "Pending"
    }));

    set({
      approvals: [...state.approvals, ...newApprovals],
      offlineApprovalQueue: [],
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId: "all",
          timestamp: nowIso(),
          actorRole: state.role,
          action: "Offline approval queue synced",
          outputs: { count: newApprovals.length }
        }
      ]
    });
  },

  supervisorDecision: async (approvalId, decision, comment) => {
    const state = get();
    const approval = state.approvals.find((a) => a.id === approvalId);
    if (!approval) return;

    const orderId = approval.orderId;

    const nextStatus: ServiceOrder["status"] =
      decision === "Approved"
        ? "In Progress"
        : decision === "More Evidence"
          ? "Needs More Evidence"
          : "Pending Approval";

    try {
      await fetch(`/api/approvals/${approvalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: decision,
          supervisor_comment: comment
        })
      });
      await patchOrder(orderId, { status: nextStatus });
    } catch {
      // persist only in memory
    }

    const decisionAction =
      decision === "Approved"
        ? "Supervisor approved repair"
        : decision === "More Evidence"
        ? "Supervisor requested more information"
        : "Supervisor rejected repair";

    set({
      approvals: state.approvals.map((a) =>
        a.id === approvalId
          ? { ...a, status: decision, supervisorComment: comment }
          : a
      ),
      orders: state.orders.map((o) =>
        o.id === orderId ? { ...o, status: nextStatus } : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: "Supervisor",
          action: decisionAction,
          inputs: { decision, comment },
          outputs: { newOrderStatus: nextStatus }
        }
      ]
    });
  },

  generateCccDraft: async (orderId, input = {}, polish = false) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;

    // Step 1 — Build deterministic CCC from all system data.
    let closeout = buildCccDraft(order, {
      ...input,
      // Inject parts catalog so part names appear in Correction.
      partsCatalog: state.parts.map((p) => ({
        id: p.id,
        name: p.name,
        availability: p.availability
      }))
    });

    // Step 2 — Optional LLM polish (fact-preserving only).
    if (polish) {
      const confidence = order.triage?.confidence ?? 0;
      const band =
        confidence >= 0.85 ? "confirmed (≥85%)"
        : confidence >= 0.70 ? "likely (70–84%)"
        : confidence >= 0.50 ? "suspected (50–69%)"
        : "unconfirmed (<50%)";

      const polished = await polishCccWithLlm(
        {
          complaint: closeout.complaint,
          cause: closeout.cause,
          correction: closeout.correction,
          evidenceSummary: closeout.evidenceSummary,
          finalRepairAction: input.finalRepairAction,
          technicianFinalNotes: input.technicianFinalNotes
        },
        band
      );

      if (polished.polished) {
        closeout = {
          ...closeout,
          complaint: polished.complaint,
          cause: polished.cause,
          correction: polished.correction,
          wasEditedByTechnician: false, // LLM polish is not a technician edit
          cccDraft: [
            `Complaint: ${polished.complaint}`,
            `Cause: ${polished.cause}`,
            `Correction: ${polished.correction}`
          ].join("\n\n")
        };
      }
    }

    const updated = await patchOrder(orderId, { closeout });

    set({
      orders: state.orders.map((o) =>
        o.id === orderId ? (updated ?? { ...o, closeout }) : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: polish ? "ccc_generated_polished" : "ccc_generated",
          inputs: {
            spn: order.codes?.spn,
            fmi: order.codes?.fmi,
            confidence: order.triage?.confidence,
            triageSource: order.triage?.triageSource,
            completedChecks: order.evidence?.completedCount
          },
          outputs: {
            complaint: closeout.complaint,
            cause: closeout.cause,
            correction: closeout.correction
          },
          confidence: order.triage?.confidence
        }
      ]
    });
  },

  closeOrder: async (orderId, closeoutPayload) => {
    const state = get();
    const order = state.orders.find((o) => o.id === orderId);

    // Build a final closeout by merging the payload with a fresh deterministic draft.
    // This ensures we never close an order without a complete CCC record.
    const baseCloseout = order
      ? buildCccDraft(order, {
          complaintOverride: closeoutPayload.complaint,
          causeOverride: closeoutPayload.cause,
          correctionOverride: closeoutPayload.correction,
          partsUsedIds: closeoutPayload.partsUsedIds,
          technicianFinalNotes: closeoutPayload.technicianFinalNotes,
          repairTimeHours: (closeoutPayload.timeSpentMinutes ?? 0) / 60,
          partsCatalog: state.parts.map((p) => ({
            id: p.id,
            name: p.name,
            availability: p.availability
          }))
        })
      : closeoutPayload;

    const closeout = {
      ...baseCloseout,
      finalizedAt: nowIso(),
      // Carry forward any explicit technician edits from the payload.
      wasEditedByTechnician:
        baseCloseout.wasEditedByTechnician || closeoutPayload.wasEditedByTechnician
    };

    const updated = await patchOrder(orderId, { closeout, status: "Closed" });

    set((state) => ({
      orders: state.orders.map((o) =>
        o.id === orderId
          ? (updated ?? { ...o, status: "Closed", closeout })
          : o
      ),
      logs: [
        ...state.logs,
        {
          id: nextId("log"),
          orderId,
          timestamp: nowIso(),
          actorRole: state.role,
          action: "ccc_finalized",
          inputs: {
            complaint: closeout.complaint,
            cause: closeout.cause,
            correction: closeout.correction,
            partsUsed: closeout.partsUsedIds
          },
          outputs: { cccDraft: closeout.cccDraft },
          confidence: order?.triage?.confidence
        }
      ]
    }));
  },

  exportOrderLogs: (orderId) => {
    const state = get();
    return state.logs.filter((log) => log.orderId === orderId);
  },

  exportAllLogs: () => {
    const state = get();
    return state.logs;
  }
}));

// ── Auto-persist new log entries ─────────────────────────────────────────────
// Subscribe to the logs array. Whenever a new entry is appended (length
// increases), fire-and-forget a POST to /api/logs so every agent action is
// stored in Supabase without touching every individual set() call.
let _prevLogCount = 0;
useAppStore.subscribe((state) => {
  const current = state.logs;
  if (current.length > _prevLogCount) {
    // Persist all newly added entries (handles batch appends too).
    current.slice(_prevLogCount).forEach(persistLog);
  }
  _prevLogCount = current.length;
});

