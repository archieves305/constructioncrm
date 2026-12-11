import { NextResponse } from "next/server";
import type { z } from "zod";
import { withIdempotency } from "@/lib/api/idempotency";
import { getSession, unauthorized } from "@/lib/auth/helpers";
import { partnerErrorResponse } from "@/lib/partners/validation";
import { validateBody } from "@/lib/validation/body";
import type { Viewer } from "./access";

/**
 * The one shape of every estimating route: signed in, body checked, refusals
 * turned into their answer. Who may do what is decided inside the services
 * (requireEstimate / requireEstimateProject, then the approver check), so a
 * route cannot forget it.
 */
export async function estimatingRead<T>(run: (viewer: Viewer) => Promise<T>): Promise<NextResponse> {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  try {
    return NextResponse.json(await run(session.user), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return partnerErrorResponse(err);
  }
}

export async function estimatingWrite<S extends z.ZodTypeAny, T>(request: Request, name: string, schema: S, run: (viewer: Viewer, data: z.infer<S>) => Promise<T>, status = 200): Promise<NextResponse> {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  return withIdempotency(request, session.user.id, name, async () => {
    const v = await validateBody(request, schema);
    if (!v.ok) return v.response;
    try {
      return NextResponse.json((await run(session.user, v.data)) ?? { ok: true }, { status });
    } catch (err) {
      return partnerErrorResponse(err);
    }
  });
}
