import type { BidApprovalAction, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { PartnerError } from "@/lib/partners/errors";
import { closeAutoTask } from "@/lib/tasks/auto-tasks";
import { createTask } from "@/lib/tasks/create";
import { absoluteUrl } from "@/lib/notifications/links";
import { dayKey, todayKey } from "@/lib/time/zone";
import { logger } from "@/lib/logger";
import { requireEstimate, requireEstimateProject, canEstimateProject, type Viewer } from "./access";
import { blankTakeoff, compose, estimateContentSchema, type Composed, type EstimateContent } from "./content";
import { asksEveryEstimate } from "./documents";
import { TRADE_LABEL, type RateSchedule, type Trade } from "./engine/rates";
import { revisionHash } from "./hash";
import { releaseDecision, reviewEstimate, type ApprovalPolicy, type Problem, type Review, type ReviewFacts } from "./policy";
import { currentPolicy, currentRates, ratesById } from "./settings";
import { defaultWording } from "./wording";

/**
 * An estimate and its revisions. Only a DRAFT changes, and every save says
 * which state it changed (`lockVersion`), so two people never overwrite each
 * other. Asking for approval freezes the revision and fingerprints it —
 * content, rates and documents — and every later step checks that
 * fingerprint. Anything after that is a new revision with its own approval.
 */
export const approvalTaskKey = (revisionId: string) => `bidest:approve:${revisionId}`;
export const ownerTaskKey = (revisionId: string) => `bidest:returned:${revisionId}`;
const PERSON = { select: { id: true, firstName: true, lastName: true } } as const;
const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Which of the two trades a scope is, from its service category. */
export function tradeOfScope(name: string): Trade | null {
  if (/drywall|metal fram|taping/i.test(name)) return "drywall";
  if (/plumb/i.test(name)) return "plumbing";
  return null;
}

const REV_SELECT = { id: true, number: true, parentId: true, status: true, reason: true, content: true, ratesVersionId: true, policyVersionId: true, bidTotal: true, directCost: true, contentHash: true, documentIds: true, lockVersion: true, createdAt: true, approvedAt: true, updatedAt: true } as const;
type Rev = Prisma.BidEstimateRevisionGetPayload<{ select: typeof REV_SELECT }>;

async function latestRevision(estimateId: string): Promise<Rev> {
  return prisma.bidEstimateRevision.findFirstOrThrow({ where: { estimateId }, orderBy: { number: "desc" }, select: REV_SELECT });
}

/** What a review needs from outside the estimate itself. */
async function reviewFacts(estimateId: string, projectId: string): Promise<{ facts: ReviewFacts; activeDocumentIds: string[]; includedIds: string[] }> {
  const [docs, issues, bids] = await Promise.all([
    prisma.bidDocument.findMany({ where: { bidProjectId: projectId, ...asksEveryEstimate }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, kind: true, answers: { where: { estimateId }, select: { answer: true } } } }),
    prisma.bidEstimateIssue.findMany({ where: { estimateId, resolvedAt: null }, orderBy: { createdAt: "asc" }, select: { question: true, blocking: true } }),
    prisma.bidInvitation.findMany({ where: { bidProjectId: projectId, status: { not: "CLOSED" } }, select: { bidDueAt: true, prevailingWage: true } }),
  ]);
  const due = bids.map((b) => b.bidDueAt).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];
  return {
    facts: { today: todayKey(), bidDue: due ? dayKey(due) : null, documents: docs.map((d) => ({ id: d.id, label: d.label, answered: d.answers.length > 0, basis: d.kind !== "OTHER" && d.answers[0]?.answer === "INCLUDED" })), openQuestions: issues, invitationPrevailingWage: bids.some((b) => b.prevailingWage) },
    activeDocumentIds: docs.map((d) => d.id),
    includedIds: docs.filter((d) => d.answers[0]?.answer === "INCLUDED").map((d) => d.id),
  };
}

/** The documents a proposal says it is based on. */
async function documentLines(projectId: string): Promise<string[]> {
  const docs = await prisma.bidDocument.findMany({ where: { bidProjectId: projectId, kind: { in: ["PLANS", "SPECS", "ADDENDUM", "RFI_ANSWER"] }, voidedAt: null }, orderBy: [{ kind: "asc" }, { issuedOn: "asc" }], select: { label: true, issuedOn: true } });
  return docs.map((d) => `${d.label}${d.issuedOn ? ` dated ${d.issuedOn.toLocaleDateString("en-US", { timeZone: "UTC" })}` : ""}`);
}

async function log(tx: Prisma.TransactionClient, revisionId: string, action: BidApprovalAction, actorUserId: string, contentHash: string | null, note: string | null = null, overrides: unknown = null) {
  await tx.bidEstimateApproval.create({ data: { revisionId, action, actorUserId, contentHash, note, ...(overrides ? { overrides: overrides as Prisma.InputJsonValue } : {}) } });
}

export async function createEstimate(viewer: Viewer, projectId: string, input: { scopeId: string; packageLabel: string; ownerUserId: string | null }) {
  await requireEstimateProject(viewer, projectId);
  const scope = await prisma.bidProjectScope.findFirst({ where: { id: input.scopeId, bidProjectId: projectId }, select: { id: true, label: true, serviceCategory: { select: { name: true } }, bidProject: { select: { number: true } } } });
  if (!scope) throw new PartnerError(404, "That trade is not on this project");
  const trade = tradeOfScope(scope.serviceCategory.name) ?? tradeOfScope(scope.label);
  if (!trade) throw new PartnerError(400, `${scope.label} cannot be priced here yet; only drywall and plumbing can`);
  const ownerUserId = await checkedOwner(input.ownerUserId ?? viewer.id, viewer);
  const [rates, policy, documents] = await Promise.all([currentRates(), currentPolicy(), documentLines(projectId)]);
  const blank: EstimateContent = {
    takeoff: blankTakeoff(trade), tier: "standard", marginOverride: null, crewRateOverride: null, buildingType: "commercial",
    conditions: { publicWork: null, prevailingWage: null, bondRequired: null },
    manual: { material: [], labor: [], other: [] }, overrides: [], removed: [], quotes: [], alternates: [], variants: [],
    wording: { documents: "", intro: "", scope: [], inclusions: [], exclusions: [], clarifications: [], unitPrices: [], payments: [], validityDays: 30 },
  };
  const content = { ...blank, wording: defaultWording(blank, compose(blank, rates.data), rates.data, documents) };
  // The scope of work is written from the takeoff, so it starts empty with it.
  content.wording.scope = [];
  const priced = compose(content, rates.data).priced;
  const prefix = `${scope.bidProject.number}-${trade === "drywall" ? "D" : "P"}`;
  try {
    const made = await prisma.$transaction(async (tx) => {
      const n = await tx.bidEstimate.count({ where: { code: { startsWith: prefix } } });
      return tx.bidEstimate.create({
        data: { bidProjectId: projectId, scopeId: scope.id, trade, code: `${prefix}${n + 1}`, packageLabel: input.packageLabel, ownerUserId, createdByUserId: viewer.id, revisions: { create: { number: 1, reason: "First price", content: content as unknown as Prisma.InputJsonValue, ratesVersionId: rates.id, policyVersionId: policy.id, bidTotal: priced.bid, directCost: priced.direct, createdByUserId: viewer.id } } },
        select: { id: true, code: true },
      });
    });
    await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimate", entityId: made.id, action: "bid_estimate_created", after: { code: made.code, trade, packageLabel: input.packageLabel, ownerUserId } });
    return made;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new PartnerError(409, `${scope.label} already has an estimate called "${input.packageLabel}". Open it, or name this package differently`);
    throw e;
  }
}

/** The owner must be able to open what they are given. Choosing someone else is ADMIN / MANAGER. */
async function checkedOwner(userId: string, viewer: Viewer): Promise<string> {
  if (userId !== viewer.id && viewer.role !== "ADMIN" && viewer.role !== "MANAGER") throw new PartnerError(403, "Only a manager assigns an estimate to someone else");
  const u = await prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { canEstimateBids: true, role: { select: { name: true } } } });
  if (!u || !(u.canEstimateBids || u.role.name === "ADMIN" || u.role.name === "MANAGER")) throw new PartnerError(400, "That person may not price bids; give them the estimating permission first");
  return userId;
}

export async function setEstimateOwner(viewer: Viewer, estimateId: string, ownerUserId: string) {
  await requireEstimate(viewer, estimateId);
  const owner = await checkedOwner(ownerUserId, viewer);
  const before = await prisma.bidEstimate.findUniqueOrThrow({ where: { id: estimateId }, select: { ownerUserId: true } });
  await prisma.bidEstimate.update({ where: { id: estimateId }, data: { ownerUserId: owner } });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimate", entityId: estimateId, action: "bid_estimate_owner", before, after: { ownerUserId: owner } });
}

export type LoadedRevision = { rev: Rev; content: EstimateContent; rates: { id: string; version: number; data: RateSchedule }; composed: Composed; policy: { id: string; version: number; data: ApprovalPolicy }; review: Review; activeDocumentIds: string[]; includedIds: string[] };

async function load(estimateId: string, projectId: string, rev: Rev): Promise<LoadedRevision> {
  const content = estimateContentSchema.parse(rev.content);
  const [rates, policy, outside] = await Promise.all([ratesById(rev.ratesVersionId), currentPolicy(), reviewFacts(estimateId, projectId)]);
  const composed = compose(content, rates.data);
  return { rev, content, rates, composed, policy, review: reviewEstimate(content, composed, policy.data, outside.facts), activeDocumentIds: outside.activeDocumentIds, includedIds: outside.includedIds };
}

/** Save a draft. The totals are recomputed here; what the browser showed is never stored. */
export async function saveDraft(viewer: Viewer, estimateId: string, input: { lockVersion: number; content: unknown }) {
  const e = await requireEstimate(viewer, estimateId);
  const content = estimateContentSchema.parse(input.content);
  const rev = await latestRevision(estimateId);
  if (rev.status !== "DRAFT") throw new PartnerError(409, "This revision is locked. Start a new revision to change it", { code: "locked" });
  if (content.takeoff.trade !== estimateContentSchema.parse(rev.content).takeoff.trade) throw new PartnerError(400, "An estimate keeps its trade");
  if (content.variants.length) {
    const orgs = await prisma.bidInvitation.count({ where: { bidProjectId: e.bidProjectId, organizationId: { in: content.variants.map((v) => v.organizationId) } } });
    if (orgs !== content.variants.length) throw new PartnerError(400, "A GC with its own price is not on this project");
  }
  const rates = await ratesById(rev.ratesVersionId);
  const { priced } = compose(content, rates.data);
  const done = await prisma.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "DRAFT", lockVersion: input.lockVersion }, data: { content: content as unknown as Prisma.InputJsonValue, bidTotal: priced.bid, directCost: priced.direct, lockVersion: { increment: 1 } } });
  if (!done.count) throw new PartnerError(409, "Someone else saved this estimate while you had it open. Reload to see their changes", { code: "stale" });
  return { lockVersion: input.lockVersion + 1, bidTotal: priced.bid };
}

/** Price the draft with the current rate schedule. */
export async function applyCurrentRates(viewer: Viewer, estimateId: string, lockVersion: number) {
  await requireEstimate(viewer, estimateId);
  const [rev, rates] = await Promise.all([latestRevision(estimateId), currentRates()]);
  const { priced } = compose(estimateContentSchema.parse(rev.content), rates.data);
  const done = await prisma.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "DRAFT", lockVersion }, data: { ratesVersionId: rates.id, bidTotal: priced.bid, directCost: priced.direct, lockVersion: { increment: 1 } } });
  if (!done.count) throw new PartnerError(409, "The estimate changed or is locked; reload and try again", { code: "stale" });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimateRevision", entityId: rev.id, action: "bid_estimate_rates", before: { ratesVersionId: rev.ratesVersionId, bidTotal: Number(rev.bidTotal) }, after: { ratesVersionId: rates.id, bidTotal: priced.bid } });
}

/** The scope of work and standard clauses again, from the takeoff as it is now. */
export async function suggestedWording(viewer: Viewer, estimateId: string, content: unknown) {
  const e = await requireEstimate(viewer, estimateId);
  const c = estimateContentSchema.parse(content);
  const rev = await latestRevision(estimateId);
  const rates = await ratesById(rev.ratesVersionId);
  return defaultWording(c, compose(c, rates.data), rates.data, await documentLines(e.bidProjectId));
}

/** A new revision from the latest one. The old one, its approval and its files stay exactly as they are. */
export async function startRevision(viewer: Viewer, estimateId: string, reason: string) {
  await requireEstimate(viewer, estimateId);
  const last = await latestRevision(estimateId);
  if (last.status === "DRAFT") throw new PartnerError(409, "The current revision is still a draft; change it directly");
  if (last.status === "IN_APPROVAL") throw new PartnerError(409, "Withdraw the approval request first");
  return openRevision(estimateId, last, reason, viewer.id);
}

async function openRevision(estimateId: string, last: Rev, reason: string, actorUserId: string) {
  try {
    const made = await prisma.$transaction(async (tx) => {
      if (last.status === "APPROVED") await tx.bidEstimateRevision.update({ where: { id: last.id }, data: { status: "SUPERSEDED" } });
      return tx.bidEstimateRevision.create({ data: { estimateId, number: last.number + 1, parentId: last.id, reason, content: last.content as Prisma.InputJsonValue, ratesVersionId: last.ratesVersionId, policyVersionId: last.policyVersionId, bidTotal: last.bidTotal, directCost: last.directCost, createdByUserId: actorUserId }, select: { id: true, number: true } });
    });
    await recordAudit({ actorUserId, entityType: "BidEstimateRevision", entityId: made.id, action: "bid_estimate_revision", after: { estimateId, number: made.number, from: last.number, reason } });
    return made;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new PartnerError(409, "Someone else just started a revision; reload");
    throw e;
  }
}

/**
 * Ask for release. When the limits let this person release it themselves the
 * same step approves it; otherwise the approver gets a task. Refused while
 * anything only a person can settle is unsettled.
 */
export async function requestApproval(viewer: Viewer, estimateId: string, input: { lockVersion: number; note: string | null }) {
  const e = await requireEstimate(viewer, estimateId);
  const rev = await latestRevision(estimateId);
  if (rev.status !== "DRAFT") throw new PartnerError(409, "Only a draft is sent for approval");
  if (rev.lockVersion !== input.lockVersion) throw new PartnerError(409, "The estimate changed since you opened it. Reload and look at it again", { code: "stale" });
  const l = await load(estimateId, e.bidProjectId, rev);
  const hard = l.review.blockers.filter((b) => !b.overridable);
  if (hard.length) throw new PartnerError(409, hard[0].message, { blockers: hard });
  const self = releaseDecision(l.review, viewer.id, l.policy.data);
  const direct = self.may && self.mustPass.length === 0;
  if (!direct && !l.policy.data.approverUserId) throw new PartnerError(409, "This bid needs approval and no approver is set. Set one under Admin → Bid Estimating");
  const hash = revisionHash({ content: l.content, ratesVersionId: rev.ratesVersionId, documentIds: l.activeDocumentIds });
  await prisma.$transaction(async (tx) => {
    const done = await tx.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "DRAFT", lockVersion: input.lockVersion }, data: { status: direct ? "APPROVED" : "IN_APPROVAL", contentHash: hash, documentIds: l.activeDocumentIds, policyVersionId: l.policy.id, bidTotal: l.composed.priced.bid, directCost: l.composed.priced.direct, approvedAt: direct ? new Date() : null, lockVersion: { increment: 1 } } });
    if (!done.count) throw new PartnerError(409, "The estimate changed while you were sending it; reload", { code: "stale" });
    await log(tx, rev.id, direct ? "APPROVED" : "REQUESTED", viewer.id, hash, input.note);
  });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimateRevision", entityId: rev.id, action: direct ? "bid_estimate_approved" : "bid_estimate_approval_requested", after: { estimateId, number: rev.number, hash, total: l.composed.priced.bid, reasons: l.review.approverReasons, policyVersion: l.policy.version } });
  await closeAutoTask(ownerTaskKey(rev.id), { actorUserId: viewer.id, outcome: "COMPLETED", because: "Sent for approval again" });
  if (!direct) await askApprover(estimateId, rev.id, l, viewer.id, input.note);
  return { approved: direct };
}

async function askApprover(estimateId: string, revisionId: string, l: LoadedRevision, actorUserId: string, note: string | null) {
  try {
    const e = await prisma.bidEstimate.findUniqueOrThrow({ where: { id: estimateId }, select: { code: true, scope: { select: { label: true } }, bidProject: { select: { name: true, opportunities: { orderBy: { bidDueAt: "asc" }, select: { leadId: true, bidDueAt: true, status: true } } } } } });
    const due = e.bidProject.opportunities.filter((o) => o.status !== "CLOSED" && o.bidDueAt).map((o) => o.bidDueAt!)[0] ?? null;
    const open = l.review.blockers.filter((b) => b.overridable).map((b) => `- Unsettled: ${b.message}`);
    await createTask(
      {
        title: `Approve ${usd(l.composed.priced.bid)} ${e.scope.label.toLowerCase()} bid: ${e.bidProject.name}`,
        description: [`${e.code} R${l.rev.number}.`, "Why it needs you:", ...l.review.approverReasons.map((r) => `- ${r}`), ...open, ...(note ? [`Note: ${note}`] : []), absoluteUrl(`/planhub/estimates/${estimateId}`)].join("\n"),
        priority: "HIGH", assignedUserId: l.policy.data.approverUserId, createdByUserId: actorUserId, dueAt: due && due > new Date() ? due : null, allDay: true,
        leadId: e.bidProject.opportunities[0]?.leadId ?? null, source: "auto", sourceKey: approvalTaskKey(revisionId),
      },
      { actorUserId, notify: "after" },
    );
  } catch (err) {
    logger.error("bid approval task not raised", { estimateId, revisionId, err: err instanceof Error ? err.message : String(err) });
  }
}

/** The person who asked takes it back to change it, before anyone decides. */
export async function withdrawRequest(viewer: Viewer, estimateId: string) {
  await requireEstimate(viewer, estimateId);
  const rev = await latestRevision(estimateId);
  await prisma.$transaction(async (tx) => {
    const done = await tx.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "IN_APPROVAL" }, data: { status: "DRAFT", contentHash: null, documentIds: [], lockVersion: { increment: 1 } } });
    if (!done.count) throw new PartnerError(409, "It is not waiting for approval");
    await log(tx, rev.id, "WITHDRAWN", viewer.id, rev.contentHash);
  });
  await closeAutoTask(approvalTaskKey(rev.id), { actorUserId: viewer.id, outcome: "CANCELLED", because: "The request was withdrawn" });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimateRevision", entityId: rev.id, action: "bid_estimate_withdrawn", before: { hash: rev.contentHash } });
}

/** Passing a check means naming it and saying why. */
export type Pass = { code: string; reason: string };
function passed(mustPass: Problem[], passes: Pass[]): { code: string; message: string; reason: string }[] {
  return mustPass.map((p) => {
    const given = passes.find((x) => x.code === p.code);
    if (!given) throw new PartnerError(409, `Say why this is all right: ${p.message}`, { mustPass });
    return { code: p.code, message: p.message, reason: given.reason };
  });
}

export async function decideApproval(viewer: Viewer, estimateId: string, input: { approve: boolean; hash: string; note: string | null; passes: Pass[] }) {
  const e = await requireEstimate(viewer, estimateId);
  const rev = await latestRevision(estimateId);
  if (rev.status !== "IN_APPROVAL") throw new PartnerError(409, "It is not waiting for approval");
  const l = await load(estimateId, e.bidProjectId, rev);
  if (l.policy.data.approverUserId !== viewer.id) throw new PartnerError(403, "Only the approver decides this bid");
  // What was looked at, what is stored and what was asked must be one thing.
  const now = revisionHash({ content: l.content, ratesVersionId: rev.ratesVersionId, documentIds: rev.documentIds });
  if (now !== rev.contentHash || input.hash !== now) throw new PartnerError(409, "This is not the revision you opened. Reload and look at it again", { code: "stale" });
  if (!input.approve) {
    if (!input.note) throw new PartnerError(400, "Say what to change");
    await prisma.$transaction(async (tx) => {
      const done = await tx.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "IN_APPROVAL" }, data: { status: "RETURNED" } });
      if (!done.count) throw new PartnerError(409, "It is not waiting for approval");
      await log(tx, rev.id, "RETURNED", viewer.id, now, input.note);
    });
    await closeAutoTask(approvalTaskKey(rev.id), { actorUserId: viewer.id, outcome: "COMPLETED", because: "Returned for changes" });
    const next = await openRevision(estimateId, { ...rev, status: "RETURNED" }, `Returned: ${input.note}`, viewer.id);
    await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimateRevision", entityId: rev.id, action: "bid_estimate_returned", after: { note: input.note, nextRevision: next.number } });
    const est = await prisma.bidEstimate.findUniqueOrThrow({ where: { id: estimateId }, select: { code: true, ownerUserId: true, bidProject: { select: { name: true, opportunities: { take: 1, select: { leadId: true } } } } } });
    if (est.ownerUserId !== viewer.id) await createTask({ title: `Change the ${est.bidProject.name} estimate (${est.code})`, description: `${input.note}\n${absoluteUrl(`/planhub/estimates/${estimateId}`)}`, priority: "HIGH", assignedUserId: est.ownerUserId, createdByUserId: viewer.id, leadId: est.bidProject.opportunities[0]?.leadId ?? null, source: "auto", sourceKey: ownerTaskKey(next.id) }, { actorUserId: viewer.id, notify: "after" });
    return { status: "RETURNED" as const, revision: next.number };
  }
  const decision = releaseDecision(l.review, viewer.id, l.policy.data);
  if (!decision.may) throw new PartnerError(409, decision.why ?? "It cannot be approved yet", { blockers: l.review.blockers });
  const overrides = passed(decision.mustPass, input.passes);
  await prisma.$transaction(async (tx) => {
    const done = await tx.bidEstimateRevision.updateMany({ where: { id: rev.id, status: "IN_APPROVAL", contentHash: now }, data: { status: "APPROVED", approvedAt: new Date(), policyVersionId: l.policy.id } });
    if (!done.count) throw new PartnerError(409, "It is not waiting for approval");
    await log(tx, rev.id, "APPROVED", viewer.id, now, input.note, overrides.length ? overrides : null);
  });
  await closeAutoTask(approvalTaskKey(rev.id), { actorUserId: viewer.id, outcome: "COMPLETED", because: "Approved" });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimateRevision", entityId: rev.id, action: "bid_estimate_approved", after: { number: rev.number, hash: now, total: Number(rev.bidTotal), overrides, policyVersion: l.policy.version } });
  return { status: "APPROVED" as const, revision: rev.number };
}

/**
 * The approved revision, ready to go out: still the latest, still the bytes
 * that were approved, every document answered, and nothing that has gone
 * wrong since (a quote that ran out) except what the approver passed.
 */
export async function requireReleasable(estimateId: string, projectId: string): Promise<LoadedRevision> {
  const rev = await latestRevision(estimateId);
  if (rev.status !== "APPROVED") throw new PartnerError(409, rev.status === "DRAFT" ? "This revision is not approved yet" : "It is still waiting for approval");
  const l = await load(estimateId, projectId, rev);
  if (revisionHash({ content: l.content, ratesVersionId: rev.ratesVersionId, documentIds: rev.documentIds }) !== rev.contentHash) throw new PartnerError(409, "The estimate no longer matches what was approved. Start a revision and have it approved");
  const given = await prisma.bidEstimateApproval.findFirst({ where: { revisionId: rev.id, action: "APPROVED", contentHash: rev.contentHash }, orderBy: { createdAt: "desc" }, select: { overrides: true } });
  if (!given) throw new PartnerError(409, "There is no approval on record for this revision");
  const allowed = new Set(((given.overrides as { code: string; message: string }[] | null) ?? []).map((o) => `${o.code}|${o.message}`));
  const open = l.review.blockers.filter((b) => !allowed.has(`${b.code}|${b.message}`));
  if (open.length) throw new PartnerError(409, open[0].message, { blockers: open });
  return l;
}

// ── Open questions ─────────────────────────────────────────────────────────

export async function addIssue(viewer: Viewer, estimateId: string, input: { question: string; exposure: number | null; blocking: boolean }) {
  await requireEstimate(viewer, estimateId);
  const row = await prisma.bidEstimateIssue.create({ data: { estimateId, ...input, createdByUserId: viewer.id }, select: { id: true } });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimate", entityId: estimateId, action: "bid_question_added", after: { issueId: row.id, ...input } });
  return row;
}

export async function resolveIssue(viewer: Viewer, estimateId: string, issueId: string, resolution: string) {
  await requireEstimate(viewer, estimateId);
  const done = await prisma.bidEstimateIssue.updateMany({ where: { id: issueId, estimateId, resolvedAt: null }, data: { resolution, resolvedAt: new Date(), resolvedByUserId: viewer.id } });
  if (!done.count) throw new PartnerError(404, "That question is not open");
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimate", entityId: estimateId, action: "bid_question_resolved", after: { issueId, resolution } });
}

// ── Reading ────────────────────────────────────────────────────────────────

export async function getEstimate(viewer: Viewer, estimateId: string) {
  const { bidProjectId } = await requireEstimate(viewer, estimateId);
  const e = await prisma.bidEstimate.findUniqueOrThrow({
    where: { id: estimateId },
    select: {
      id: true, code: true, trade: true, packageLabel: true, createdAt: true, owner: PERSON, scope: { select: { id: true, label: true } },
      bidProject: { select: { id: true, number: true, name: true, address1: true, city: true, state: true, opportunities: { where: { status: { not: "CLOSED" } }, orderBy: { bidDueAt: "asc" }, select: { id: true, number: true, status: true, bidDueAt: true, prevailingWage: true, organization: { select: { id: true, name: true } }, scopes: { select: { scopeId: true } } } } } },
      revisions: { orderBy: { number: "desc" }, select: { id: true, number: true, status: true, reason: true, bidTotal: true, approvedAt: true, createdAt: true, contentHash: true, approvals: { orderBy: { createdAt: "asc" }, select: { id: true, action: true, actorUserId: true, note: true, overrides: true, contentHash: true, createdAt: true } } } },
      issues: { orderBy: [{ resolvedAt: "asc" }, { createdAt: "asc" }], select: { id: true, question: true, exposure: true, blocking: true, resolution: true, resolvedAt: true, createdAt: true } },
      answers: { select: { documentId: true, answer: true, note: true, updatedAt: true, byUserId: true } },
      proposal: { select: { versions: { orderBy: { version: "desc" }, select: { id: true, version: true, status: true, total: true, createdAt: true, estimateRevisionId: true, wordFile: { select: { id: true, fileName: true } }, organization: { select: { id: true, name: true } }, file: { select: { id: true, fileName: true } }, submissions: { select: { id: true, submittedAt: true, method: true, releaseStatus: true, bidInvitation: { select: { organization: { select: { name: true } } } } } } } } } },
    },
  });
  const rev = await latestRevision(estimateId);
  const [l, newest, docs] = await Promise.all([load(estimateId, bidProjectId, rev), currentRates(), prisma.bidDocument.findMany({ where: { bidProjectId, voidedAt: null }, orderBy: [{ kind: "asc" }, { issuedOn: "asc" }, { createdAt: "asc" }], select: { id: true, kind: true, label: true, issuedOn: true, location: true, createdAt: true, file: { select: { id: true, fileName: true } } } })]);
  const ids = new Set([...e.revisions.flatMap((r) => r.approvals.map((a) => a.actorUserId)), ...e.answers.map((a) => a.byUserId), ...(l.policy.data.approverUserId ? [l.policy.data.approverUserId] : [])]);
  const people = new Map((await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: PERSON.select })).map((p) => [p.id, nameOf(p)]));
  const release = releaseDecision(l.review, viewer.id, l.policy.data);
  return {
    id: e.id, code: e.code, trade: e.trade as Trade, tradeLabel: TRADE_LABEL[e.trade as Trade], packageLabel: e.packageLabel, owner: e.owner, scope: e.scope, project: e.bidProject,
    revision: { id: rev.id, number: rev.number, status: rev.status, reason: rev.reason, lockVersion: rev.lockVersion, hash: rev.contentHash, documentIds: rev.documentIds, updatedAt: rev.updatedAt },
    content: l.content,
    rates: { id: l.rates.id, version: l.rates.version, data: l.rates.data, newer: newest.version > l.rates.version ? newest.version : null },
    policy: l.policy.data,
    approver: l.policy.data.approverUserId ? { id: l.policy.data.approverUserId, name: people.get(l.policy.data.approverUserId) ?? "The approver" } : null,
    review: l.review,
    /** Everything the browser needs to run the same review while typing. */
    facts: (await reviewFacts(estimateId, bidProjectId)).facts,
    viewer: { isApprover: l.policy.data.approverUserId === viewer.id, mayReleaseNow: release.may && release.mustPass.length === 0, mustPass: release.mustPass, canAssign: viewer.role === "ADMIN" || viewer.role === "MANAGER" },
    documents: docs.map((d) => ({ ...d, asks: d.kind !== "QUOTE", answer: e.answers.find((a) => a.documentId === d.id) ?? null })),
    issues: e.issues.map((i) => ({ ...i, exposure: i.exposure === null ? null : Number(i.exposure) })),
    revisions: e.revisions.map((r) => ({ ...r, bidTotal: Number(r.bidTotal), approvals: r.approvals.map(({ actorUserId, ...a }) => ({ ...a, actor: people.get(actorUserId) ?? "Someone" })) })),
    proposals: (e.proposal?.versions ?? []).map((v) => ({ ...v, total: v.total === null ? null : Number(v.total), revisionNumber: e.revisions.find((r) => r.id === v.estimateRevisionId)?.number ?? null, submissions: v.submissions.map((s) => ({ id: s.id, submittedAt: s.submittedAt, method: s.method, releaseStatus: s.releaseStatus, gc: s.bidInvitation.organization.name })) })),
  };
}
export type EstimateView = Awaited<ReturnType<typeof getEstimate>>;

/** One earlier revision, as it was. */
export async function getRevision(viewer: Viewer, estimateId: string, number: number) {
  await requireEstimate(viewer, estimateId);
  const rev = await prisma.bidEstimateRevision.findUnique({ where: { estimateId_number: { estimateId, number } }, select: REV_SELECT });
  if (!rev) throw new PartnerError(404, "Revision not found");
  const content = estimateContentSchema.parse(rev.content);
  const rates = await ratesById(rev.ratesVersionId);
  return { number: rev.number, status: rev.status, reason: rev.reason, hash: rev.contentHash, unchanged: rev.contentHash === null ? null : revisionHash({ content, ratesVersionId: rev.ratesVersionId, documentIds: rev.documentIds }) === rev.contentHash, content, rates: { version: rates.version, data: rates.data } };
}

/** The estimates on a project, for its page. Null = this person does not see estimates. */
export async function projectEstimates(viewer: Viewer, projectId: string) {
  if (!(await canEstimateProject(viewer, projectId))) return null;
  const [rows, scopes, documents] = await Promise.all([
    prisma.bidEstimate.findMany({ where: { bidProjectId: projectId }, orderBy: { createdAt: "asc" }, select: { id: true, code: true, trade: true, packageLabel: true, owner: PERSON, scope: { select: { id: true, label: true } }, answers: { select: { documentId: true } }, revisions: { orderBy: { number: "desc" }, take: 1, select: { number: true, status: true, bidTotal: true, updatedAt: true } } } }),
    prisma.bidProjectScope.findMany({ where: { bidProjectId: projectId }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, serviceCategory: { select: { name: true } } } }),
    prisma.bidDocument.findMany({ where: { bidProjectId: projectId, voidedAt: null }, orderBy: [{ kind: "asc" }, { issuedOn: "asc" }, { createdAt: "asc" }], select: { id: true, kind: true, label: true, issuedOn: true, location: true, file: { select: { id: true, fileName: true } } } }),
  ]);
  const asking = documents.filter((d) => d.kind !== "QUOTE");
  return {
    estimates: rows.map(({ revisions, answers, ...r }) => ({ ...r, revision: { ...revisions[0], bidTotal: Number(revisions[0].bidTotal) }, unanswered: asking.filter((d) => !answers.some((a) => a.documentId === d.id)).map((d) => d.label) })),
    scopes: scopes.map((s) => ({ id: s.id, label: s.label, trade: tradeOfScope(s.serviceCategory.name) ?? tradeOfScope(s.label) })).filter((s): s is { id: string; label: string; trade: Trade } => s.trade !== null),
    documents,
  };
}
export type ProjectEstimates = NonNullable<Awaited<ReturnType<typeof projectEstimates>>>;
