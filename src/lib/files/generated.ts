import type { Prisma } from "@/generated/prisma/client";

/**
 * Files that are part of a record and are never deleted, renamed or replaced
 * through the file routes: contracts and forms the CRM wrote, and everything
 * a bid was priced on, sent as, or awarded by. One definition for the list
 * and every route that changes a file.
 */
export const RECORD_FILE_INCLUDE = {
  _count: { select: { generatedDocuments: true, permitSubmissions: true, bidProposalVersions: true, bidProposalWordVersions: true, bidAwardEvidence: true, bidSubmissionEvidence: true } },
  bidDocument: { select: { id: true } },
} satisfies Prisma.FileInclude;

type Row = Prisma.FileGetPayload<{ include: typeof RECORD_FILE_INCLUDE }>;

export function isRecordFile(f: Pick<Row, "_count" | "bidDocument">): boolean {
  const c = f._count;
  return f.bidDocument !== null || c.generatedDocuments + c.bidProposalVersions + c.bidProposalWordVersions + c.bidAwardEvidence + c.bidSubmissionEvidence > 0;
}
