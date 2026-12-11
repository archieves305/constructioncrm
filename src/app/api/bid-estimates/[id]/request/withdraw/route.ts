import { z } from "zod";
import { estimatingWrite } from "@/lib/bid-estimates/route";
import { withdrawRequest } from "@/lib/bid-estimates/service";

/** Take the approval request back. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/request/withdraw`, z.object({}), (viewer) => withdrawRequest(viewer, id));
}
