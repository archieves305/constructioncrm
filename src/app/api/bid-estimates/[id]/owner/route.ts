import { estimatingWrite } from "@/lib/bid-estimates/route";
import { setEstimateOwner } from "@/lib/bid-estimates/service";
import { ownerSchema } from "@/lib/bid-estimates/validation";

/** Give the estimate to someone who may price bids. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/owner`, ownerSchema, (viewer, d) => setEstimateOwner(viewer, id, d.ownerUserId));
}
