import { estimatingWrite } from "@/lib/bid-estimates/route";
import { requestApproval } from "@/lib/bid-estimates/service";
import { requestSchema } from "@/lib/bid-estimates/validation";

/** Send for approval, or release it when the limits let this person. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/request`, requestSchema, (viewer, d) => requestApproval(viewer, id, d));
}
