import { estimatingWrite } from "@/lib/bid-estimates/route";
import { suggestedWording } from "@/lib/bid-estimates/service";
import { wordingSuggestionSchema } from "@/lib/bid-estimates/validation";

/** The proposal wording again, from the takeoff. Saves nothing. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/wording`, wordingSuggestionSchema, (viewer, d) => suggestedWording(viewer, id, d.content));
}
