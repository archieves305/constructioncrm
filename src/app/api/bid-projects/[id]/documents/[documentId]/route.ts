import { estimatingWrite } from "@/lib/bid-estimates/route";
import { voidDocument } from "@/lib/bid-estimates/documents";
import { voidSchema } from "@/lib/bid-estimates/validation";

/** Withdraw a document filed by mistake, with the reason. Access: requireEstimateProject, in the service. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params;
  return estimatingWrite(request, `DELETE /api/bid-projects/${id}/documents/${documentId}`, voidSchema, (viewer, d) => voidDocument(viewer, id, documentId, d.reason));
}
