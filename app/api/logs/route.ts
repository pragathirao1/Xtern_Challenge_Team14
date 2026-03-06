import { NextResponse } from "next/server";
import { sql } from "@/server/db";

// Maps a snake_case DB row to the camelCase DecisionLogEntry shape the frontend uses.
function mapRow(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    orderId: row.order_id as string,
    timestamp: (row.timestamp as Date | string).toString(),
    actorRole: row.actor_role as string,
    agentId: (row.agent_id as string | null) ?? undefined,
    action: row.action as string,
    inputs: (row.inputs as unknown) ?? undefined,
    outputs: (row.outputs as unknown) ?? undefined,
    confidence: row.confidence != null ? Number(row.confidence) : undefined
  };
}

// GET /api/logs — returns all decision log entries, newest first.
// Returns [] (not 500) when the table doesn't exist yet so the frontend
// can fall back to seed data without crashing.
export async function GET() {
  try {
    const rows = await sql`
      select *
      from public.decision_logs
      order by timestamp desc
      limit 500
    `;
    return NextResponse.json(rows.map(mapRow));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Table not yet created — return empty array so app starts cleanly.
    if (msg.includes("does not exist") || msg.includes("ENOTFOUND")) {
      return NextResponse.json([]);
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/logs — inserts one decision log entry into the database.
// Silently ignores duplicate IDs (on conflict do nothing) so offline
// queue replays are safe.
export async function POST(req: Request) {
  try {
    const body = await req.json();

    await sql`
      insert into public.decision_logs
        (id, order_id, timestamp, actor_role, agent_id, action, inputs, outputs, confidence)
      values (
        ${body.id},
        ${body.orderId ?? body.order_id},
        ${body.timestamp ?? new Date().toISOString()},
        ${body.actorRole ?? body.actor_role},
        ${body.agentId ?? body.agent_id ?? null},
        ${body.action},
        ${body.inputs ? JSON.stringify(body.inputs) : null},
        ${body.outputs ? JSON.stringify(body.outputs) : null},
        ${body.confidence ?? null}
      )
      on conflict (id) do nothing
    `;

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Return ok anyway so a DB outage doesn't break the app flow —
    // the in-memory Zustand store always has the entry regardless.
    return NextResponse.json({ ok: false, error: msg }, { status: 200 });
  }
}
