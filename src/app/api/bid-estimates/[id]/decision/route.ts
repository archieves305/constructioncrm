import { estimatingWrite } from "@/lib/bid-estimates/route";
import { decideApproval } from "@/lib/bid-estimates/service";
import { decideSchema } from "@/lib/bid-estimates/validation";

/** The approver approves or returns it. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/decision`, decideSchema, (viewer, d) => decideApproval(viewer, id, d));
}
