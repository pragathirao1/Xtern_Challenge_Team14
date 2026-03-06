// API route — returns the technicians list from the database.
// Falls back gracefully with a 500 if the table doesn't exist yet.
import { NextResponse } from "next/server";
import { sql } from "@/server/db";
import type { TechnicianProfile, TechnicianStatus } from "@/types/domain";

// Map a database row (snake_case) to the frontend TechnicianProfile shape.
function mapRow(row: Record<string, unknown>): TechnicianProfile {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    status: (row.status as TechnicianStatus) ?? "Available",
    nextAvailableMinutes: Number(row.next_available_minutes ?? 0),
    certifications: (row.certifications as string[]) ?? [],
    experienceTags: (row.experience_tags as string[]) ?? [],
    casesResolvedByFamily: (row.cases_resolved_by_family as TechnicianProfile["casesResolvedByFamily"]) ?? {
      noStart: 0,
      derate: 0,
      aftertreatment: 0
    },
    workloadScore: Number(row.workload_score ?? 0)
  };
}

export async function GET() {
  try {
    const rows = await sql`
      select id, name, status, next_available_minutes,
             certifications, experience_tags,
             cases_resolved_by_family, workload_score
      from public.technicians
      order by name
    `;

    const technicians: TechnicianProfile[] = (rows as Record<string, unknown>[]).map(mapRow);
    return NextResponse.json(technicians);
  } catch {
    // Table may not exist yet — return empty so the store falls back to seed data.
    return NextResponse.json([], { status: 200 });
  }
}
