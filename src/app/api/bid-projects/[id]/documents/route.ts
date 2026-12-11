import { NextResponse } from "next/server";
import { getSession, unauthorized } from "@/lib/auth/helpers";
import { requireEstimateProject } from "@/lib/bid-estimates/access";
import { addDocument } from "@/lib/bid-estimates/documents";
import { documentFieldsSchema } from "@/lib/bid-estimates/validation";
import { partnerErrorResponse } from "@/lib/partners/validation";

/** File plans, specs, an addendum or a quote (form: kind, label, issuedOn, location, file). Access: requireEstimateProject. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  const { id } = await params;
  try {
    // Before the body is read: a stranger's 25 MB is not worth receiving.
    await requireEstimateProject(session.user, id);
  } catch (err) {
    return partnerErrorResponse(err);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the document as a form" }, { status: 400 });
  }
  try {
    const fields = documentFieldsSchema.parse(Object.fromEntries(["kind", "label", "issuedOn", "location"].map((k) => [k, (form.get(k) as string | null) || undefined])));
    const f = form.get("file");
    const file = f instanceof File && f.size > 0 ? { name: f.name, type: f.type || "application/octet-stream", bytes: Buffer.from(await f.arrayBuffer()) } : null;
    return NextResponse.json(await addDocument(session.user, id, { ...fields, file }), { status: 201 });
  } catch (err) {
    return partnerErrorResponse(err);
  }
}
