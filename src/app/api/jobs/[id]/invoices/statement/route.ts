import { NextRequest, NextResponse } from "next/server";
import { getSession, unauthorized } from "@/lib/auth/helpers";
import { guardJobMoney } from "@/lib/access/records";
import { loadLumpSumStatement } from "@/lib/billing/lump-sum-statement-load";

/** Contract, payments received and the amount due — what a new lump-sum invoice would bill. */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session?.user) return unauthorized();

  const { id } = await context.params;
  const denied = await guardJobMoney(session.user, id, "price");
  if (denied) return denied;

  const statement = await loadLumpSumStatement(id);
  if (!statement) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json(statement);
}
