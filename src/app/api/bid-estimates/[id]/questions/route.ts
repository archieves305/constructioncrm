import { estimatingWrite } from "@/lib/bid-estimates/route";
import { addIssue } from "@/lib/bid-estimates/service";
import { questionSchema } from "@/lib/bid-estimates/validation";

/** Add an open question. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/questions`, questionSchema, (viewer, d) => addIssue(viewer, id, d), 201);
}
