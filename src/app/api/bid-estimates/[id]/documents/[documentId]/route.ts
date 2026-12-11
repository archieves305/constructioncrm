import { estimatingWrite } from "@/lib/bid-estimates/route";
import { answerDocument } from "@/lib/bid-estimates/documents";
import { answerSchema } from "@/lib/bid-estimates/validation";

/** Does this document change the price? Access: requireEstimate, in the service. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params;
  return estimatingWrite(request, `PUT /api/bid-estimates/${id}/documents/${documentId}`, answerSchema, (viewer, d) => answerDocument(viewer, id, documentId, d));
}
