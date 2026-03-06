import { NextResponse } from "next/server";
import { sql } from "@/server/db";

export async function GET() {
  const rows = await sql`
    select *
    from public.approvals
    order by created_at desc
  `;
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const body = await req.json();

  const [row] = await sql`
    insert into public.approvals (id, order_id, requested_by, reason, status, packet)
    values (
      ${body.id},
      ${body.order_id},
      ${body.requested_by},
      ${body.reason},
      ${body.status ?? "Pending"},
      ${body.packet ?? null}
    )
    returning *
  `;

  return NextResponse.json(row);
}
