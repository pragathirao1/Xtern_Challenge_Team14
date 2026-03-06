import { NextResponse } from "next/server";
import { sql } from "@/server/db";

type Params = {
  params: { orderId: string };
};

export async function GET(_req: Request, { params }: Params) {
  const [row] =
    await sql`select *
              from public.service_orders
              where id = ${params.orderId}
              limit 1`;

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(row);
}

export async function PATCH(req: Request, { params }: Params) {
  const body = await req.json();

  const [row] =
    await sql`update public.service_orders
              set updated_at            = now(),
                  status                 = coalesce(${body.status}, status),
                  assigned_technician_id = coalesce(${body.assigned_technician_id}, assigned_technician_id),
                  dispatch_type          = coalesce(${body.dispatch_type}, dispatch_type),
                  triage                 = coalesce(${body.triage}, triage),
                  evidence               = coalesce(${body.evidence}, evidence),
                  parts                  = coalesce(${body.parts}, parts),
                  closeout               = coalesce(${body.closeout}, closeout)
              where id = ${params.orderId}
              returning *`;

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(row);
}

