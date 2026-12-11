import { NextRequest, NextResponse } from "next/server";
import { getSession, unauthorized } from "@/lib/auth/helpers";
import { prisma } from "@/lib/db/prisma";
import { canEditEstimatingSettings, currentPolicy, currentRates, saveEstimatingVersion } from "@/lib/bid-estimates/settings";
import { estimatingWrite } from "@/lib/bid-estimates/route";
import { settingsVersionSchema } from "@/lib/bid-estimates/validation";

/** Crew rates, prices, margins and release limits. Read: ADMIN and MANAGER, and the approver. */
export async function GET(_request: NextRequest) {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  const [rates, policy] = await Promise.all([currentRates(), currentPolicy()]);
  const canEdit = canEditEstimatingSettings(session.user, policy.data);
  if (!canEdit && session.user.role !== "ADMIN" && session.user.role !== "MANAGER") return NextResponse.json({ error: "You don't have access to bid estimating settings." }, { status: 403 });
  const [history, people] = await Promise.all([
    prisma.bidEstimatingVersion.findMany({ orderBy: [{ createdAt: "desc" }], take: 30, select: { id: true, kind: true, version: true, note: true, createdAt: true } }),
    prisma.user.findMany({ where: { isActive: true, role: { name: { in: ["ADMIN", "MANAGER"] } } }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  return NextResponse.json({ rates, policy, history, people, canEdit }, { headers: { "Cache-Control": "no-store" } });
}

/** Save a new version. Only the approver, once there is one (checked in saveEstimatingVersion). */
export async function POST(request: NextRequest) {
  return estimatingWrite(request, "POST /api/admin/bid-estimating", settingsVersionSchema, (viewer, d) => saveEstimatingVersion({ ...d, data: d.data }, viewer), 201);
}
