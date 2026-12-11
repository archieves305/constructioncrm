import { NextResponse } from "next/server";
import { getSession, unauthorized } from "@/lib/auth/helpers";
import { issueProposal, previewProposal } from "@/lib/bid-estimates/issue";
import { estimatingWrite } from "@/lib/bid-estimates/route";
import { issueSchema } from "@/lib/bid-estimates/validation";
import { partnerErrorResponse } from "@/lib/partners/validation";

/** A preview of what the GC would read (`?organizationId=` for one GC's own price), marked as not approved. Access: requireEstimate, in the service. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  const { id } = await params;
  try {
    const pdf = await previewProposal(session.user, id, new URL(request.url).searchParams.get("organizationId") || null);
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="proposal-preview.pdf"', "Cache-Control": "no-store" } });
  } catch (err) {
    return partnerErrorResponse(err);
  }
}

/** Write the approved proposal (PDF and Word) onto the project. Sends nothing. Access: requireEstimate, in the service. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return estimatingWrite(request, `POST /api/bid-estimates/${id}/proposal`, issueSchema, (viewer, d) => issueProposal(viewer, id, d.organizationId), 201);
}
