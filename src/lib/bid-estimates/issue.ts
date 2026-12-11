import { createHash } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { saveFile } from "@/lib/files/storage";
import { advanceToReady } from "@/lib/bids/proposals";
import { PartnerError } from "@/lib/partners/errors";
import { renderBidProposalPdf } from "@/lib/pdf/bid-proposal";
import { APP_TIME_ZONE, addDayKeys, pinAllDay, todayKey } from "@/lib/time/zone";
import { requireEstimate, type Viewer } from "./access";
import { compose, estimateContentSchema, priceForGc } from "./content";
import { buildProposal, type ProposalContext, type ProposalDoc } from "./proposal-doc";
import { renderBidProposalDocx } from "./proposal-docx";
import { requireReleasable } from "./service";
import { ratesById } from "./settings";
import { INTERNAL_WORDS, PLACEHOLDER } from "./policy";

/**
 * The proposal leaves the estimate here. A preview can be drawn any time and
 * says it is one; the real files come only from the approved, latest, unchanged
 * revision, and are filed on the project as a checked proposal version — so
 * recording it as sent, follow-ups and awards work as they do for any other.
 * Issuing sends nothing.
 */
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const longDate = (d: Date) => d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, year: "numeric", month: "long", day: "numeric" });

async function contextFor(estimateId: string, organizationId: string | null, revisionNumber: number): Promise<{ ctx: ProposalContext; projectId: string; scopeId: string; code: string }> {
  const e = await prisma.bidEstimate.findUniqueOrThrow({ where: { id: estimateId }, select: { code: true, packageLabel: true, scopeId: true, bidProjectId: true, bidProject: { select: { name: true, address1: true, city: true, state: true, zipCode: true, opportunities: { where: { status: { not: "CLOSED" } }, orderBy: { bidDueAt: "asc" }, select: { bidDueAt: true, organizationId: true, organization: { select: { name: true } }, contact: { select: { firstName: true, lastName: true } } } } } } } });
  const p = e.bidProject;
  const gc = organizationId ? p.opportunities.find((o) => o.organizationId === organizationId) : null;
  if (organizationId && !gc) throw new PartnerError(404, "That GC is not bidding this project");
  const due = (gc ?? p.opportunities.find((o) => o.bidDueAt))?.bidDueAt ?? null;
  const address = [p.address1, p.city, [p.state, p.zipCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    projectId: e.bidProjectId, scopeId: e.scopeId, code: e.code,
    ctx: { number: `${e.code}${revisionNumber > 1 ? ` R${revisionNumber}` : ""}`, dateLabel: longDate(new Date()), bidDueLabel: due ? longDate(due) : null, project: { name: p.name, address: p.address1 ? address : null }, packageLabel: e.packageLabel, audience: gc && organizationId ? { organizationId, name: gc.organization.name, attention: gc.contact ? `${gc.contact.firstName} ${gc.contact.lastName}`.trim() : null } : null },
  };
}

/** What the GC would read, as the estimate stands. Never a file that could be sent. */
export async function previewProposal(viewer: Viewer, estimateId: string, organizationId: string | null): Promise<Buffer> {
  await requireEstimate(viewer, estimateId);
  const rev = await prisma.bidEstimateRevision.findFirstOrThrow({ where: { estimateId }, orderBy: { number: "desc" }, select: { number: true, content: true, ratesVersionId: true } });
  const content = estimateContentSchema.parse(rev.content);
  const composed = compose(content, (await ratesById(rev.ratesVersionId)).data);
  const { ctx } = await contextFor(estimateId, organizationId, rev.number);
  const d = buildProposal(content, composed, ctx);
  return renderBidProposalPdf({ ...d, number: `${d.number} (PREVIEW, NOT APPROVED TO SEND)` });
}

/** The last look at the finished words: whatever the checks before missed stops here. */
function assertClean(d: ProposalDoc) {
  const strings: string[] = [];
  const walk = (x: unknown) => { if (typeof x === "string") strings.push(x); else if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") Object.values(x).forEach(walk); };
  walk(d);
  for (const t of strings) {
    const hole = t.match(PLACEHOLDER)?.[0];
    if (hole) throw new PartnerError(409, `The proposal still has a blank to fill: ${hole}`);
    const leak = t.match(INTERNAL_WORDS)?.[0];
    if (leak) throw new PartnerError(409, `The proposal says "${leak}". Take out anything about our cost or margin`);
  }
}

const plain = (items: { title: string; text: string }[]) => items.map((x) => `${x.title}: ${x.text}`).join("\n");

export async function issueProposal(viewer: Viewer, estimateId: string, organizationId: string | null) {
  const { bidProjectId } = await requireEstimate(viewer, estimateId);
  const l = await requireReleasable(estimateId, bidProjectId);
  if (organizationId && !l.content.variants.some((v) => v.organizationId === organizationId)) throw new PartnerError(400, "That GC has no price of its own; use the proposal for every GC");
  const existing = () => prisma.bidProposalVersion.findFirst({ where: { estimateRevisionId: l.rev.id, organizationId, status: "VERIFIED" }, select: { id: true, version: true } });
  const before = await existing();
  if (before) return { versionId: before.id, version: before.version, alreadyIssued: true, ready: [] as string[] };

  const { ctx, scopeId, code } = await contextFor(estimateId, organizationId, l.rev.number);
  const d: ProposalDoc = buildProposal(l.content, l.composed, ctx);
  assertClean(d);
  const [pdf, docx] = await Promise.all([renderBidProposalPdf(d), renderBidProposalDocx(d)]);
  const price = priceForGc(l.content, l.composed, organizationId);
  const today = todayKey();
  const stem = `${d.fileStem}${ctx.audience ? `_${ctx.audience.name.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 40)}` : ""}${l.rev.number > 1 ? `_R${l.rev.number}` : ""}`;
  const [pdfStored, docxStored] = [await saveFile(pdf, `${stem}.pdf`), await saveFile(docx, `${stem}.docx`)];
  const sha = (x: Buffer) => createHash("sha256").update(x).digest("hex");

  const made = await prisma.$transaction(async (tx) => {
    // One at a time per estimate, so a double click files one proposal.
    await tx.$queryRaw`SELECT id FROM bid_estimates WHERE id = ${estimateId} FOR UPDATE`;
    const now = await tx.bidEstimateRevision.findFirst({ where: { estimateId }, orderBy: { number: "desc" }, select: { id: true, status: true, contentHash: true } });
    if (now?.id !== l.rev.id || now.status !== "APPROVED" || now.contentHash !== l.rev.contentHash) throw new PartnerError(409, "The estimate changed while the proposal was being written; reload");
    const twin = await tx.bidProposalVersion.findFirst({ where: { estimateRevisionId: l.rev.id, organizationId, status: "VERIFIED" }, select: { id: true, version: true } });
    if (twin) return { ...twin, alreadyIssued: true };
    const file = (stored: { storageKey: string; bytes: number }, name: string, type: string, bytes: Buffer) => tx.file.create({ data: { fileName: name, fileType: type, storageKey: stored.storageKey, fileSize: stored.bytes, category: "ESTIMATE", uploadedByUserId: viewer.id, bidProjectId, sha256: sha(bytes) }, select: { id: true } });
    const [pdfFile, docxFile] = [await file(pdfStored, `${stem}.pdf`, "application/pdf", pdf), await file(docxStored, `${stem}.docx`, DOCX, docx)];
    const proposal = await tx.bidProposal.upsert({ where: { bidEstimateId: estimateId }, create: { bidEstimateId: estimateId, bidProjectId, number: code, title: d.trade }, update: {}, select: { id: true, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } } } });
    const version = (proposal.versions[0]?.version ?? 0) + 1;
    await tx.bidProposalVersion.updateMany({ where: { bidProposalId: proposal.id, status: "VERIFIED", organizationId }, data: { status: "SUPERSEDED" } });
    const v = await tx.bidProposalVersion.create({
      data: {
        bidProposalId: proposal.id, bidProjectId, version, fileId: pdfFile.id, wordFileId: docxFile.id, sha256: sha(pdf), status: "VERIFIED", estimateRevisionId: l.rev.id,
        proposalDate: pinAllDay(today), validUntil: pinAllDay(addDayKeys(today, l.content.wording.validityDays)), total: price.total, organizationId,
        inclusions: d.inclusions.join("\n"), exclusions: d.exclusions.join("\n"), alternates: plain(d.alternates) || null, clarifications: plain(d.clarifications) || null,
        verifiedByUserId: viewer.id, verifiedAt: new Date(), createdByUserId: viewer.id,
        lines: { create: [{ scopeId, kind: "BASE", description: d.trade, amount: price.total, sortOrder: 0 }] },
      },
      select: { id: true },
    });
    await tx.bidEstimateApproval.create({ data: { revisionId: l.rev.id, action: "ISSUED", actorUserId: viewer.id, contentHash: l.rev.contentHash, note: ctx.audience ? `For ${ctx.audience.name}` : "For every GC" } });
    return { id: v.id, version, alreadyIssued: false };
  });
  if (!made.alreadyIssued) await recordAudit({ actorUserId: viewer.id, entityType: "BidProposalVersion", entityId: made.id, action: "bid_proposal_issued", after: { estimateId, revision: l.rev.number, hash: l.rev.contentHash, organizationId, total: price.total, version: made.version } });
  // The GCs this price is for are now ready to be sent it.
  const bids = await prisma.bidInvitation.findMany({ where: { bidProjectId, status: { notIn: ["CLOSED", "SUBMITTED", "SHORTLISTED"] }, scopes: { some: { scopeId } }, ...(organizationId ? { organizationId } : {}) }, select: { id: true, organization: { select: { name: true } } } });
  const ready: string[] = [];
  for (const bid of bids) if ((await advanceToReady(bid.id, viewer.id)) === "READY_TO_SUBMIT") ready.push(bid.organization.name);
  return { versionId: made.id, version: made.version, alreadyIssued: made.alreadyIssued, ready };
}
