import type { BidReleaseStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { absoluteUrl } from "@/lib/notifications/links";
import { createTask } from "@/lib/tasks/create";
import { logger } from "@/lib/logger";
import { asksEveryEstimate } from "./documents";
import { tradeOfScope } from "./service";
import { currentPolicy } from "./settings";

/**
 * Was this drywall or plumbing price released before it went out? Asked when
 * a submission is recorded. The answer is stored, never used to refuse: what
 * was sent was sent, and hiding it helps nobody. The question is only asked
 * once an approver is named, which is what switches release control on.
 */
export async function releaseStatusFor(input: { scopeIds: readonly string[]; proposalVersionId: string | null; actorUserId: string }): Promise<{ status: BidReleaseStatus | null; approverUserId: string | null; cost: number | null; why: string | null }> {
  // Our cost goes with the price whoever sent it, so an award knows what the job should cost.
  const v = input.proposalVersionId ? await prisma.bidProposalVersion.findUnique({ where: { id: input.proposalVersionId }, select: { estimateRevision: { select: { id: true, status: true, number: true, directCost: true, documentIds: true, estimateId: true, estimate: { select: { bidProjectId: true, revisions: { orderBy: { number: "desc" }, take: 1, select: { id: true } } } } } } } }) : null;
  const rev = v?.estimateRevision ?? null;
  const cost = rev ? Number(rev.directCost) : null;
  const { approverUserId } = (await currentPolicy()).data;
  const none = { status: null, approverUserId, cost, why: null };
  if (!approverUserId) return none;
  const scopes = await prisma.bidProjectScope.findMany({ where: { id: { in: [...input.scopeIds] } }, select: { label: true, serviceCategory: { select: { name: true } } } });
  if (!scopes.some((s) => tradeOfScope(s.serviceCategory.name) ?? tradeOfScope(s.label))) return none;
  const no = (why: string) => ({ status: "NOT_APPROVED" as const, approverUserId, cost, why });
  // The approver sending it is the approval.
  if (input.actorUserId === approverUserId) return { status: "APPROVED", approverUserId, cost, why: null };
  if (!rev) return no("it was not priced and approved as an estimate in the CRM");
  if (rev.estimate.revisions[0]?.id !== rev.id || rev.status !== "APPROVED") return no(`the estimate has moved on since revision ${rev.number} was approved`);
  const waiting = await prisma.bidDocument.findFirst({ where: { bidProjectId: rev.estimate.bidProjectId, ...asksEveryEstimate, answers: { none: { estimateId: rev.estimateId } } }, select: { label: true } });
  if (waiting) return no(`${waiting.label} had not been checked against the price`);
  return { status: "APPROVED", approverUserId, cost, why: null };
}

/** Tell the approver a price went out without release. Never undoes the record. */
export async function flagUnreleased(input: { submissionId: string; leadId: string; number: string; gc: string; project: string; amount: number; why: string; approverUserId: string; actorUserId: string }) {
  try {
    const who = await prisma.user.findUnique({ where: { id: input.actorUserId }, select: { firstName: true, lastName: true } });
    await createTask(
      {
        title: `Sent without approval: ${input.amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} to ${input.gc}`,
        description: `${who ? `${who.firstName} ${who.lastName}` : "Someone"} recorded this ${input.project} price as sent (${input.number}), but ${input.why}. Check the price, and call the GC if it needs correcting.\n${absoluteUrl(`/leads/${input.leadId}?tab=bid`)}`,
        priority: "URGENT", assignedUserId: input.approverUserId, createdByUserId: input.actorUserId, leadId: input.leadId, source: "auto", sourceKey: `bidest:unreleased:${input.submissionId}`,
      },
      { actorUserId: input.actorUserId, notify: "after" },
    );
  } catch (err) {
    logger.error("unreleased bid task not raised", { submissionId: input.submissionId, err: err instanceof Error ? err.message : String(err) });
  }
}
