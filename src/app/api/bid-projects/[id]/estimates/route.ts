import { estimatingRead, estimatingWrite } from "@/lib/bid-estimates/route";
import { createEstimate, projectEstimates } from "@/lib/bid-estimates/service";
import { createEstimateSchema } from "@/lib/bid-estimates/validation";

/** The project's drywall and plumbing estimates; null for someone who may not price bids. Access: canEstimateProject, in the service. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingRead((viewer) => projectEstimates(viewer, id));
}

/** Start an estimate for one trade. Access: requireEstimateProject, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-projects/${id}/estimates`, createEstimateSchema, (viewer, d) => createEstimate(viewer, id, d), 201);
}
