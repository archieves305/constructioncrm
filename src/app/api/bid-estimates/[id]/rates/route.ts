import { estimatingWrite } from "@/lib/bid-estimates/route";
import { applyCurrentRates } from "@/lib/bid-estimates/service";
import { ratesSchema } from "@/lib/bid-estimates/validation";

/** Price the draft with the current rates. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/rates`, ratesSchema, (viewer, d) => applyCurrentRates(viewer, id, d.lockVersion));
}
