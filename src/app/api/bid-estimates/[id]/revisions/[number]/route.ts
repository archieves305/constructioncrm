import { estimatingRead } from "@/lib/bid-estimates/route";
import { getRevision } from "@/lib/bid-estimates/service";

/** One earlier revision, as it was, and whether it still matches its fingerprint. Access: requireEstimate, in the service. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; number: string }> }) {
  const { id, number } = await params;
  return estimatingRead((viewer) => getRevision(viewer, id, Number.parseInt(number, 10) || 0));
}
