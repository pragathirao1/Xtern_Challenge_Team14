import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/server/db";

// Response shape returned to callers.
// matchType tells the triage engine how to weight the result:
//   "exact"   — fault_code + sub_code both matched   → highest starting confidence
//   "partial" — fault_code matched but sub_code did not → reduced confidence
//   "none"    — no rows found at all                 → caller should use symptom fallback
export type FaultKnowledgeRow = {
  id: string;
  fault_code: number;
  sub_code: number;
  description: string;
  fault_family: string;
  severity: string;
  notes: string;
  common_causes: string[];
  evidence_checks: {
    id: string;
    title: string;
    description: string;
    why_it_matters: string;
    expected_input_type: string;
    expected_normal_hint: string;
    expected_abnormal_hint: string;
    impact_rules?: {
      normal: number;
      abnormal: number;
      inconclusive: number;
      not_checked: number;
    };
  }[];
  related_parts: string[];
  matchType: "exact" | "partial";
};

export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams;
  const faultCodeParam = search.get("fault_code");
  const subCodeParam = search.get("sub_code");

  if (!faultCodeParam) {
    return NextResponse.json(
      { error: "fault_code query param is required." },
      { status: 400 }
    );
  }

  const faultCode = Number(faultCodeParam);
  const subCode = subCodeParam !== null ? Number(subCodeParam) : null;

  if (!Number.isFinite(faultCode)) {
    return NextResponse.json(
      { error: "fault_code must be a number." },
      { status: 400 }
    );
  }

  // STEP 1 — Try exact match (fault_code + sub_code).
  if (subCode !== null && Number.isFinite(subCode)) {
    const exactRows = await sql`
      select id, fault_code, sub_code, description, fault_family, severity,
             coalesce(notes, '') as notes,
             common_causes, evidence_checks, related_parts
      from public.fault_code_knowledge
      where fault_code = ${faultCode} and sub_code = ${subCode}
      limit 1
    `;

    if (exactRows.length > 0) {
      return NextResponse.json({ ...exactRows[0], matchType: "exact" } as FaultKnowledgeRow);
    }
  }

  // STEP 2 — Partial match: same fault_code, any sub_code (closest sub_code wins).
  const partialRows = await sql`
    select id, fault_code, sub_code, description, fault_family, severity,
           coalesce(notes, '') as notes,
           common_causes, evidence_checks, related_parts
    from public.fault_code_knowledge
    where fault_code = ${faultCode}
    order by sub_code asc
    limit 1
  `;

  if (partialRows.length > 0) {
    return NextResponse.json({ ...partialRows[0], matchType: "partial" } as FaultKnowledgeRow);
  }

  // STEP 3 — No match at all.
  return NextResponse.json(
    { error: "No knowledge found for given code.", matchType: "none" },
    { status: 404 }
  );
}
