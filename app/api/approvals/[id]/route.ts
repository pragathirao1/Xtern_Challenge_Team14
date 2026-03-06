import { NextResponse } from "next/server";
import { sql } from "@/server/db";

type Params = { params: { id: string } };

export async function PATCH(req: Request, { params }: Params) {
  const { id } = params;
  const body = await req.json();

  const [row] = await sql`
    update public.approvals
    set
      status = coalesce(${body.status}, status),
      supervisor_comment = coalesce(${body.supervisor_comment}, supervisor_comment),
      resolved_at = case when ${body.status} in ('Approved', 'Rejected', 'More Evidence') then now() else resolved_at end
    where id = ${id}
    returning *
  `;

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(row);
}
