import type { Prisma, RoleName } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { PartnerError } from "@/lib/partners/errors";

/**
 * Who may open an estimate. It shows our cost and margin, so it is narrower
 * than the bid project around it: ADMIN and MANAGER, and a person given
 * `canEstimateBids` — only on projects they are assigned to (Richard,
 * 2026-12-10: a specific permission, not the Manager role). Anyone else gets
 * the same 404 as a project that is not there. The grant is read fresh, so
 * taking it away works at once.
 */
export type Viewer = { id: string; role: RoleName };
const ALL: readonly RoleName[] = ["ADMIN", "MANAGER"];

/** Projects this person is assigned to: its owner, a GC's PM, estimator or lead owner, or an estimate's owner. */
export function assignedProjectWhere(userId: string): Prisma.BidProjectWhereInput {
  return { OR: [{ ownerUserId: userId }, { estimates: { some: { ownerUserId: userId } } }, { opportunities: { some: { OR: [{ pmUserId: userId }, { estimatorUserId: userId }, { lead: { assignedUserId: userId } }] } } }] };
}

/** Projects whose estimates the viewer may work on; null = none at all. */
export async function estimatingProjectsWhere(viewer: Viewer): Promise<Prisma.BidProjectWhereInput | null> {
  if (ALL.includes(viewer.role)) return {};
  const u = await prisma.user.findUnique({ where: { id: viewer.id }, select: { canEstimateBids: true, isActive: true } });
  return u?.canEstimateBids && u.isActive ? assignedProjectWhere(viewer.id) : null;
}

export async function canEstimateProject(viewer: Viewer, projectId: string): Promise<boolean> {
  const where = await estimatingProjectsWhere(viewer);
  return where !== null && (await prisma.bidProject.count({ where: { id: projectId, ...where } })) > 0;
}

export async function requireEstimateProject(viewer: Viewer, projectId: string): Promise<void> {
  if (!(await canEstimateProject(viewer, projectId))) throw new PartnerError(404, "Project not found");
}

/** The estimate's project, once the viewer may open it. */
export async function requireEstimate(viewer: Viewer, estimateId: string): Promise<{ id: string; bidProjectId: string }> {
  const where = await estimatingProjectsWhere(viewer);
  const e = where && (await prisma.bidEstimate.findFirst({ where: { id: estimateId, bidProject: where }, select: { id: true, bidProjectId: true } }));
  if (!e) throw new PartnerError(404, "Estimate not found");
  return e;
}
