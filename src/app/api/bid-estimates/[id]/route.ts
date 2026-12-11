import { estimatingRead, estimatingWrite } from "@/lib/bid-estimates/route";
import { getEstimate, saveDraft } from "@/lib/bid-estimates/service";
import { saveDraftSchema } from "@/lib/bid-estimates/validation";

/** The estimate with its latest revision, checks and history. Access: requireEstimate, in the service. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingRead((viewer) => getEstimate(viewer, id));
}

/** Save the draft; a stale `lockVersion` answers 409. Access: requireEstimate, in the service. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `PUT /api/bid-estimates/${id}`, saveDraftSchema, (viewer, d) => saveDraft(viewer, id, d));
}
