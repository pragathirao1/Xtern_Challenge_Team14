import { NextResponse } from "next/server";
import { sql } from "@/server/db";

export async function GET() {
  const rows = await sql`
    select *
    from public.service_orders
    order by created_at desc
  `;

  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const body = await req.json();

  const [row] =
    await sql`insert into public.service_orders (id, source_mode, vehicle_id, engine_model, location, mobility_status, urgency, symptom_summary, status, codes)
              values (${body.id}, ${body.source_mode}, ${body.vehicle_id}, ${body.engine_model}, ${body.location}, ${body.mobility_status}, ${body.urgency}, ${body.symptom_summary}, ${
                body.status ?? "New"
              }, ${body.codes ?? null})
              returning *`;

  return NextResponse.json(row);
}

