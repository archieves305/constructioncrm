import { estimatingWrite } from "@/lib/bid-estimates/route";
import { startRevision } from "@/lib/bid-estimates/service";
import { revisionSchema } from "@/lib/bid-estimates/validation";

/** Start the next revision. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/revisions`, revisionSchema, (viewer, d) => startRevision(viewer, id, d.reason), 201);
}
