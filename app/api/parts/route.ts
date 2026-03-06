// API route — returns the parts catalog from the database.
// Returns an empty array (not an error) if the table doesn't exist yet,
// so the store can fall back to its seed data safely.
import { NextResponse } from "next/server";
import { sql } from "@/server/db";
import type { Part, PartAvailability } from "@/types/domain";

// Map a database row (snake_case) to the frontend Part shape.
function mapRow(row: Record<string, unknown>): Part {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    relatedFaultFamily: String(row.related_fault_family ?? "") as Part["relatedFaultFamily"],
    availability: (row.availability as PartAvailability) ?? "In Stock",
    etaDays: Number(row.eta_days ?? 0),
    alternatives: (row.alternatives as string[]) ?? []
  };
}

export async function GET() {
  try {
    const rows = await sql`
      select id, name, related_fault_family, availability, eta_days, alternatives
      from public.parts
      order by related_fault_family, name
    `;

    const parts: Part[] = (rows as Record<string, unknown>[]).map(mapRow);
    return NextResponse.json(parts);
  } catch {
    // Table not set up yet — return empty array so the store uses seed data.
    return NextResponse.json([], { status: 200 });
  }
}
