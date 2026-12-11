import type { BidSubmissionKind, BidSubmissionMethod, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { BID_SELECT, presentBid } from "./bids";
import { PartnerError } from "./errors";
import { advanceLastContact } from "./interactions";
import { onBidSubmitted, type IntroCallResult } from "@/lib/bids/events";
import { scopesPriced } from "@/lib/bids/proposal-plan";
import { flagUnreleased, releaseStatusFor } from "@/lib/bid-estimates/release";
import { logger } from "@/lib/logger";

/**
 * A bid as it went out: append-only. Each row snapshots the linked estimate's
 * price and cost so the expected margin at submission survives later edits
 * to the estimate. The first submission moves an ESTIMATING bid to SUBMITTED.
 */
export type SubmissionInput = {
  kind?: BidSubmissionKind;
  amount: number;
  estimateId?: string | null;
  roofEstimateId?: string | null;
  submittedAt?: string | null;
  method?: BidSubmissionMethod;
  recipientContactId?: string | null;
  alternates?: string | null;
  clarifications?: string | null;
  exclusions?: string | null;
  fileId?: string | null;
  /** Hours spent on this bid, recorded with the submission. */
  estimatingHours?: number | null;
  /** PlanHub bid projects: the checked proposal version that went out, everyone it went to, and proof it was sent. */
  proposalVersionId?: string | null;
  recipientContactIds?: string[];
  evidenceFileId?: string | null;
  confirmedVia?: "manual" | "email" | "platform" | null;
  /** The project scopes this price covers; unset = what the proposal version prices, else all the GC's scopes. */
  scopeIds?: string[];
};

const clean = (v: string | null | undefined) => v?.trim() || null;

export async function addSubmission(bidId: string, input: SubmissionInput, actorUserId: string) {
  const bid = await prisma.bidInvitation.findUnique({ where: { id: bidId }, select: { id: true, leadId: true, organizationId: true, bidProjectId: true, status: true, number: true, projectName: true, organization: { select: { name: true } }, scopes: { select: { scopeId: true } }, submissions: { select: { version: true, scopeIds: true }, orderBy: { version: "desc" } } } });
  if (!bid) throw new PartnerError(404, "Bid not found");
  if (bid.status === "CLOSED") throw new PartnerError(409, "The bid is closed; reopen it to record another submission");
  if (input.estimateId && input.roofEstimateId) throw new PartnerError(400, "A submission links one estimate, not two");
  let snapshot: { snapshotTotalPrice: number | null; snapshotSubtotalCost: number | null } = { snapshotTotalPrice: null, snapshotSubtotalCost: null };
  if (input.estimateId) {
    const e = await prisma.estimate.findUnique({ where: { id: input.estimateId }, select: { leadId: true, totalPrice: true, subtotalCost: true } });
    if (!e || e.leadId !== bid.leadId) throw new PartnerError(400, "estimateId: not an estimate on this bid");
    snapshot = { snapshotTotalPrice: Number(e.totalPrice), snapshotSubtotalCost: Number(e.subtotalCost) };
  }
  if (input.roofEstimateId) {
    const e = await prisma.roofEstimate.findUnique({ where: { id: input.roofEstimateId }, select: { leadId: true, totalPrice: true, subtotalCost: true } });
    if (!e || e.leadId !== bid.leadId) throw new PartnerError(400, "roofEstimateId: not a roofing estimate on this bid");
    snapshot = { snapshotTotalPrice: Number(e.totalPrice), snapshotSubtotalCost: Number(e.subtotalCost) };
  }
  if (input.recipientContactId) {
    const c = await prisma.contact.findUnique({ where: { id: input.recipientContactId }, select: { organizationId: true } });
    if (!c || c.organizationId !== bid.organizationId) throw new PartnerError(400, "recipientContactId: that person is not at this account");
  }
  if (input.fileId) {
    const f = await prisma.file.findUnique({ where: { id: input.fileId }, select: { leadId: true } });
    if (!f || f.leadId !== bid.leadId) throw new PartnerError(400, "fileId: not a file on this bid");
  }
  const recipients = [...new Set([...(input.recipientContactIds ?? []), ...(input.recipientContactId ? [input.recipientContactId] : [])])];
  const people = recipients.length ? await prisma.contact.findMany({ where: { id: { in: recipients } }, select: { id: true, organizationId: true, firstName: true, lastName: true, email: true } }) : [];
  if (people.length !== recipients.length || people.some((c) => c.organizationId !== bid.organizationId)) throw new PartnerError(400, "recipientContactIds: someone is not at this account");
  const bidScopeIds = bid.scopes.map((s) => s.scopeId);
  if (input.scopeIds?.some((s) => !bidScopeIds.includes(s))) throw new PartnerError(400, "scopeIds: this GC is not bidding one of those scopes");
  let scopeIds = input.scopeIds ? [...new Set(input.scopeIds)] : [];
  if (input.proposalVersionId) {
    const pv = await prisma.bidProposalVersion.findUnique({ where: { id: input.proposalVersionId }, select: { status: true, bidProjectId: true, organizationId: true, lines: { select: { scopeId: true, kind: true } } } });
    if (!pv || !bid.bidProjectId || pv.bidProjectId !== bid.bidProjectId) throw new PartnerError(400, "proposalVersionId: not a proposal on this bid's project");
    if (pv.status !== "VERIFIED") throw new PartnerError(409, "Only a checked (confirmed) proposal can be recorded as sent");
    if (pv.organizationId && pv.organizationId !== bid.organizationId) throw new PartnerError(400, "That proposal version is priced for a different GC");
    if (scopeIds.length === 0) scopeIds = scopesPriced(pv, bidScopeIds);
  }
  if (input.evidenceFileId) {
    const f = await prisma.file.findUnique({ where: { id: input.evidenceFileId }, select: { leadId: true, bidProjectId: true } });
    if (!f || (f.leadId !== bid.leadId && (!bid.bidProjectId || f.bidProjectId !== bid.bidProjectId))) throw new PartnerError(400, "evidenceFileId: not a file on this bid or its project");
  }
  if (scopeIds.length === 0) scopeIds = bidScopeIds;
  // The first price for a trade is an original, even when another trade's proposal already went to this GC.
  const repriced = bid.submissions.some((s) => s.scopeIds.length === 0 || scopeIds.length === 0 || s.scopeIds.some((x) => scopeIds.includes(x)));
  const version = (bid.submissions[0]?.version ?? 0) + 1;
  const submittedAt = input.submittedAt ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(input.submittedAt) ? `${input.submittedAt}T12:00:00.000Z` : input.submittedAt) : new Date();
  if (Number.isNaN(submittedAt.getTime())) throw new PartnerError(400, "submittedAt: not a date");
  const release = bid.bidProjectId ? await releaseStatusFor({ scopeIds, proposalVersionId: input.proposalVersionId ?? null, actorUserId }) : null;
  if (release?.cost != null) snapshot = { snapshotTotalPrice: input.amount, snapshotSubtotalCost: release.cost };
  const created = await prisma.$transaction(async (tx) => {
    const s = await tx.bidSubmission.create({
      data: {
        bidInvitationId: bidId,
        version,
        kind: input.kind ?? (repriced ? "REVISED" : "ORIGINAL"),
        amount: input.amount,
        estimateId: input.estimateId ?? null,
        roofEstimateId: input.roofEstimateId ?? null,
        ...snapshot,
        releaseStatus: release?.status ?? null,
        scopeIds,
        submittedAt,
        method: input.method ?? "PLATFORM",
        recipientContactId: input.recipientContactId ?? recipients[0] ?? null,
        alternates: clean(input.alternates),
        clarifications: clean(input.clarifications),
        exclusions: clean(input.exclusions),
        fileId: input.fileId ?? null,
        submittedByUserId: actorUserId,
        proposalVersionId: input.proposalVersionId ?? null,
        evidenceFileId: input.evidenceFileId ?? null,
        confirmedVia: input.confirmedVia ?? null,
        recipients: { create: people.map((c) => ({ contactId: c.id, emailSnapshot: c.email, nameSnapshot: `${c.firstName} ${c.lastName}`.trim() })) },
      },
      select: { id: true },
    });
    const data: Prisma.BidInvitationUpdateInput = { submittedAt: version === 1 ? submittedAt : undefined };
    if (bid.status === "ESTIMATING" || bid.status === "READY_TO_SUBMIT" || bid.status === "INVITED" || bid.status === "DECIDING" || bid.status === "TRACKING") data.status = "SUBMITTED";
    if (bid.status === "SHORTLISTED") data.status = "SUBMITTED";
    if (input.estimatingHours !== undefined && input.estimatingHours !== null) data.estimatingHours = input.estimatingHours;
    await tx.bidInvitation.update({ where: { id: bidId }, data });
    await tx.interaction.create({ data: { organizationId: bid.organizationId, contactId: input.recipientContactId ?? recipients[0] ?? null, leadId: bid.leadId, bidInvitationId: bidId, userId: actorUserId, kind: "BID_DISCUSSION", direction: "OUTBOUND", outcome: "SENT", occurredAt: submittedAt, summary: `Bid ${bid.number} v${version} submitted: ${input.amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}` } });
    await advanceLastContact(tx, bid.organizationId, submittedAt);
    return s;
  });
  if (release?.status === "NOT_APPROVED" && release.approverUserId) await flagUnreleased({ submissionId: created.id, leadId: bid.leadId, number: bid.number, gc: bid.organization.name, project: bid.projectName, amount: input.amount, why: release.why ?? "it was not approved", approverUserId: release.approverUserId, actorUserId });
  // The first submission to this GC raises the PM's call; a failure here never undoes the record.
  let introCall: IntroCallResult = { raised: false, assigneeName: null, dueLabel: null };
  if (version === 1) {
    try {
      introCall = await onBidSubmitted(bidId, created.id, actorUserId);
    } catch (err) {
      logger.error("bid intro call not raised", { bidId, submissionId: created.id, err: err instanceof Error ? err.message : String(err) });
    }
  }
  await recordAudit({ actorUserId, entityType: "BidSubmission", entityId: created.id, action: version === 1 ? "bid_submitted" : "bid_revised", after: { bidId, version, amount: input.amount, scopeIds, estimateId: input.estimateId ?? null, roofEstimateId: input.roofEstimateId ?? null, method: input.method ?? "PLATFORM", proposalVersionId: input.proposalVersionId ?? null, recipients, evidenceFileId: input.evidenceFileId ?? null, releaseStatus: release?.status ?? null } });
  return { ...presentBid(await prisma.bidInvitation.findUniqueOrThrow({ where: { id: bidId }, select: BID_SELECT })), introCall, notApproved: release?.status === "NOT_APPROVED" ? release.why : null };
}

/** Only a manager, only within a day of recording it — a submission is a record. */
export async function deleteSubmission(bidId: string, submissionId: string, actorUserId: string) {
  const s = await prisma.bidSubmission.findUnique({ where: { id: submissionId }, select: { id: true, bidInvitationId: true, version: true, amount: true, createdAt: true } });
  if (!s || s.bidInvitationId !== bidId) throw new PartnerError(404, "Submission not found");
  if (Date.now() - s.createdAt.getTime() > 24 * 3_600_000) throw new PartnerError(409, "A submission older than a day stays on the record");
  await prisma.bidSubmission.delete({ where: { id: submissionId } });
  await recordAudit({ actorUserId, entityType: "BidSubmission", entityId: submissionId, action: "delete", before: { bidId, version: s.version, amount: Number(s.amount) } });
  return presentBid(await prisma.bidInvitation.findUniqueOrThrow({ where: { id: bidId }, select: BID_SELECT }));
}
