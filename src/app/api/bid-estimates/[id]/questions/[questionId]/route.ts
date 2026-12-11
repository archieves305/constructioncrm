import { estimatingWrite } from "@/lib/bid-estimates/route";
import { resolveIssue } from "@/lib/bid-estimates/service";
import { resolveSchema } from "@/lib/bid-estimates/validation";

/** Record the answer to an open question. Access: requireEstimate, in the service. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; questionId: string }> }) {
  const { id, questionId } = await params;
  return estimatingWrite(request, `PATCH /api/bid-estimates/${id}/questions/${questionId}`, resolveSchema, (viewer, d) => resolveIssue(viewer, id, questionId, d.resolution));
}
