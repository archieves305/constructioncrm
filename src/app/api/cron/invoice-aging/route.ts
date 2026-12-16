import { NextRequest, NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/cron/auth";
import { prisma } from "@/lib/db/prisma";
import { loadLumpSumAccounts } from "@/lib/billing/lump-sum-account-load";

const MS_PER_DAY = 86400000;

/**
 * Daily sweep that logs an overdue alert for each unpaid (SENT) invoice past its
 * due date. Deduped against any overdue alert logged for the same invoice in the
 * last 30 days, so re-running daily doesn't refire the same alert.
 *
 * Auth mirrors the other cron routes: requires the `x-cron-secret` header to
 * match env.CRON_SECRET.
 */
export async function POST(request: NextRequest) {
  const denied = requireCronSecret(request);
  if (denied) return denied;

  const now = new Date();
  const dedupeSince = new Date(now.getTime() - 30 * MS_PER_DAY);

  const overdue = await prisma.invoice.findMany({
    where: { status: "SENT", dueDate: { not: null, lt: now } },
    select: {
      id: true,
      invoiceNumber: true,
      amount: true,
      dueDate: true,
      jobId: true,
      job: { select: { leadId: true } },
      payments: { where: { status: "RECEIVED" }, select: { amount: true } },
    },
  });

  // A lump-sum job's running account says what an invoice still asks; a
  // superseded or settled one is not overdue.
  const accounts = await loadLumpSumAccounts([...new Set(overdue.map((i) => i.jobId))]);

  let alerted = 0;
  for (const inv of overdue) {
    const account = accounts.get(inv.jobId)?.invoices[inv.id];
    const applied = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
    const remaining = account ? (account.state === "OPEN" ? account.remaining : 0) : Number(inv.amount) - applied;
    if (remaining <= 0) continue;

    const marker = `Invoice ${inv.invoiceNumber} overdue`;
    const existing = await prisma.activityLog.findFirst({
      where: {
        leadId: inv.job.leadId,
        activityType: "NOTE",
        title: { startsWith: marker },
        createdAt: { gte: dedupeSince },
      },
      select: { id: true },
    });
    if (existing) continue;

    const days = inv.dueDate
      ? Math.floor((now.getTime() - inv.dueDate.getTime()) / MS_PER_DAY)
      : 0;
    await prisma.activityLog.create({
      data: {
        leadId: inv.job.leadId,
        activityType: "NOTE",
        title: `${marker} — ${days} days ($${remaining.toLocaleString()})`,
        description: "Customer invoice is past due and unpaid.",
        metadataJson: { kind: "INVOICE_OVERDUE", invoiceId: inv.id },
        createdByUserId: null,
      },
    });
    alerted++;
  }

  return NextResponse.json({ scanned: overdue.length, alerted });
}
