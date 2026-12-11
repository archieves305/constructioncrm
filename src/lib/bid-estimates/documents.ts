import { createHash } from "node:crypto";
import type { BidDocumentAnswer, BidDocumentKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { uploadProblem } from "@/lib/files/limits";
import { contentMatchesType } from "@/lib/files/sniff";
import { saveFile } from "@/lib/files/storage";
import { PartnerError } from "@/lib/partners/errors";
import { closeAutoTask } from "@/lib/tasks/auto-tasks";
import { createTask } from "@/lib/tasks/create";
import { absoluteUrl } from "@/lib/notifications/links";
import { logger } from "@/lib/logger";
import { requireEstimate, requireEstimateProject, type Viewer } from "./access";

/**
 * The plans, specs, addenda and answers a price is based on. Filing one asks
 * every estimate on the project the same question — does it change this
 * price? — and nothing is approved or issued until each has an answer.
 */
export const DOC_KIND_LABEL: Record<BidDocumentKind, string> = { PLANS: "Plans", SPECS: "Specs", ADDENDUM: "Addendum", RFI_ANSWER: "RFI answer", QUOTE: "Supplier quote", OTHER: "Other" };
export const docTaskKey = (documentId: string, estimateId: string) => `bidest:doc:${documentId}:${estimateId}`;
const day = (v: string | null) => (v ? new Date(`${v}T12:00:00.000Z`) : null);

/** The documents every estimate on the project must answer. A supplier quote belongs to the trade that asked for it. */
export const asksEveryEstimate = { voidedAt: null, kind: { not: "QUOTE" as const } };

export async function addDocument(viewer: Viewer, projectId: string, input: { kind: BidDocumentKind; label: string; issuedOn: string | null; location: string | null; file: { name: string; type: string; bytes: Buffer } | null }) {
  await requireEstimateProject(viewer, projectId);
  if (!input.file && !input.location) throw new PartnerError(400, "Attach the file, or say where it is kept");
  let fileId: string | null = null;
  if (input.file) {
    const f = input.file;
    const problem = uploadProblem({ name: f.name, type: f.type, size: f.bytes.length });
    if (problem) throw new PartnerError(400, problem);
    if (!contentMatchesType(f.type, f.bytes.subarray(0, 16))) throw new PartnerError(400, `${f.name}: the file's content does not match its type`);
    const sha256 = createHash("sha256").update(f.bytes).digest("hex");
    const twin = await prisma.bidDocument.findFirst({ where: { bidProjectId: projectId, voidedAt: null, file: { sha256 } }, select: { label: true } });
    if (twin) throw new PartnerError(409, `This exact file is already filed as ${twin.label}`);
    const stored = await saveFile(f.bytes, f.name);
    fileId = (await prisma.file.create({ data: { fileName: f.name, fileType: f.type, storageKey: stored.storageKey, fileSize: stored.bytes, category: "OTHER", uploadedByUserId: viewer.id, bidProjectId: projectId, sha256 }, select: { id: true } })).id;
  }
  const doc = await prisma.bidDocument.create({ data: { bidProjectId: projectId, kind: input.kind, label: input.label, issuedOn: day(input.issuedOn), location: input.location, fileId, createdByUserId: viewer.id }, select: { id: true, label: true, kind: true } });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidDocument", entityId: doc.id, action: "bid_document_added", after: { projectId, kind: doc.kind, label: doc.label, issuedOn: input.issuedOn, fileId } });
  const raised = doc.kind === "QUOTE" ? 0 : await askEstimates(doc.id, viewer.id);
  return { id: doc.id, raised };
}

/** An estimate already asked for, approved or sent has someone relying on it: its owner gets a task. A draft just shows the question. */
async function askEstimates(documentId: string, actorUserId: string): Promise<number> {
  const doc = await prisma.bidDocument.findUniqueOrThrow({ where: { id: documentId }, select: { label: true, bidProject: { select: { id: true, name: true, opportunities: { orderBy: { createdAt: "asc" }, take: 1, select: { leadId: true } } } } } });
  const estimates = await prisma.bidEstimate.findMany({ where: { bidProjectId: doc.bidProject.id, revisions: { some: { status: { in: ["IN_APPROVAL", "APPROVED"] } } } }, select: { id: true, code: true, ownerUserId: true, packageLabel: true, scope: { select: { label: true } }, proposal: { select: { versions: { select: { _count: { select: { submissions: true } } } } } } } });
  let raised = 0;
  for (const e of estimates) {
    const sent = (e.proposal?.versions ?? []).some((v) => v._count.submissions > 0);
    try {
      await createTask(
        {
          title: `${doc.label} on ${doc.bidProject.name}: does it change the ${e.scope.label.toLowerCase()} price?`,
          description: `${sent ? "We have already sent this price. " : ""}Read ${doc.label} and answer on the estimate: no change, or start a revision. The proposal cannot go out until it is answered.\n${absoluteUrl(`/planhub/estimates/${e.id}`)}`,
          priority: sent ? "URGENT" : "HIGH",
          assignedUserId: e.ownerUserId, createdByUserId: actorUserId, leadId: doc.bidProject.opportunities[0]?.leadId ?? null,
          source: "auto", sourceKey: docTaskKey(documentId, e.id),
        },
        { actorUserId, notify: "after" },
      );
      raised += 1;
    } catch (err) {
      // The question still shows, and still blocks, on the estimate itself.
      logger.error("bid document task not raised", { documentId, estimateId: e.id, err: err instanceof Error ? err.message : String(err) });
    }
  }
  return raised;
}

export async function answerDocument(viewer: Viewer, estimateId: string, documentId: string, input: { answer: BidDocumentAnswer; note: string | null }) {
  const e = await requireEstimate(viewer, estimateId);
  const doc = await prisma.bidDocument.findFirst({ where: { id: documentId, bidProjectId: e.bidProjectId, ...asksEveryEstimate }, select: { id: true, label: true } });
  if (!doc) throw new PartnerError(404, "Document not found on this project");
  const rev = await prisma.bidEstimateRevision.findFirst({ where: { estimateId }, orderBy: { number: "desc" }, select: { status: true, documentIds: true } });
  if (input.answer === "INCLUDED" && rev && rev.status !== "DRAFT" && !rev.documentIds.includes(documentId)) throw new PartnerError(409, `${doc.label} came after this revision was priced. If it changes the price, start a revision first`);
  await prisma.bidDocumentReview.upsert({ where: { documentId_estimateId: { documentId, estimateId } }, create: { documentId, estimateId, answer: input.answer, note: input.note, byUserId: viewer.id }, update: { answer: input.answer, note: input.note, byUserId: viewer.id } });
  await closeAutoTask(docTaskKey(documentId, estimateId), { actorUserId: viewer.id, outcome: "COMPLETED", because: input.answer === "INCLUDED" ? "Priced in a revision" : "Read: no change to the price" });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimate", entityId: estimateId, action: "bid_document_answered", after: { documentId, label: doc.label, ...input } });
}

/** Filed by mistake. Kept, with the reason; its questions are withdrawn. */
export async function voidDocument(viewer: Viewer, projectId: string, documentId: string, reason: string) {
  await requireEstimateProject(viewer, projectId);
  const doc = await prisma.bidDocument.findFirst({ where: { id: documentId, bidProjectId: projectId, voidedAt: null }, select: { id: true, label: true, kind: true } });
  if (!doc) throw new PartnerError(404, "Document not found on this project");
  const used = await prisma.bidEstimateRevision.findFirst({ where: { documentIds: { has: documentId }, estimate: { bidProjectId: projectId } }, select: { number: true, estimate: { select: { code: true } } } });
  if (used) throw new PartnerError(409, `${used.estimate.code} R${used.number} was approved or sent for approval on this document, so it stays. File the corrected one beside it`);
  await prisma.bidDocument.update({ where: { id: documentId }, data: { voidedAt: new Date(), voidReason: reason } });
  for (const e of await prisma.bidEstimate.findMany({ where: { bidProjectId: projectId }, select: { id: true } })) await closeAutoTask(docTaskKey(documentId, e.id), { actorUserId: viewer.id, outcome: "CANCELLED", because: `Document withdrawn: ${reason}` });
  await recordAudit({ actorUserId: viewer.id, entityType: "BidDocument", entityId: documentId, action: "bid_document_voided", before: { label: doc.label, kind: doc.kind }, after: { reason } });
}

export async function projectDocuments(projectId: string) {
  return prisma.bidDocument.findMany({ where: { bidProjectId: projectId, voidedAt: null }, orderBy: [{ kind: "asc" }, { issuedOn: "asc" }, { createdAt: "asc" }], select: { id: true, kind: true, label: true, issuedOn: true, location: true, createdAt: true, file: { select: { id: true, fileName: true } } } });
}
