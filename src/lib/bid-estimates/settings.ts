import type { BidEstimatingKind, Prisma, RoleName } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { PartnerError } from "@/lib/partners/errors";
import { DEFAULT_RATES } from "./engine/default-rates";
import { rateScheduleSchema, type RateSchedule } from "./engine/rates";
import { DEFAULT_POLICY, policySchema, type ApprovalPolicy } from "./policy";

/**
 * Crew rates, prices and margins, and the release limits. Append-only: a
 * change is a new version, so every estimate keeps the numbers it was priced
 * with. Version 1 (the planhub-bid skill's numbers) is written the first time
 * anyone needs it.
 *
 * Once an approver is named, only that person changes either one. Server only.
 */
const FIRST = { RATES: { data: DEFAULT_RATES as unknown, note: "The planhub-bid skill's numbers (commit 83b452c)" }, POLICY: { data: DEFAULT_POLICY as unknown, note: "Richard's limits of December 10, 2026" } } as const;

export type EstimatingVersion<T> = { id: string; version: number; data: T; note: string; createdAt: Date };

async function current<T>(kind: BidEstimatingKind, parse: (x: unknown) => T): Promise<EstimatingVersion<T>> {
  const select = { id: true, version: true, data: true, note: true, createdAt: true } as const;
  let row = await prisma.bidEstimatingVersion.findFirst({ where: { kind }, orderBy: { version: "desc" }, select });
  // Two first readers at once: the unique (kind, version) keeps one, and the upsert hands it to both.
  row ??= await prisma.bidEstimatingVersion.upsert({ where: { kind_version: { kind, version: 1 } }, create: { kind, version: 1, data: FIRST[kind].data as Prisma.InputJsonValue, note: FIRST[kind].note }, update: {}, select });
  return { ...row, data: parse(row.data) };
}

export const currentRates = () => current<RateSchedule>("RATES", (x) => rateScheduleSchema.parse(x));
export const currentPolicy = () => current<ApprovalPolicy>("POLICY", (x) => policySchema.parse(x));

/** The rates a revision was priced with, whatever is current now. */
export async function ratesById(id: string): Promise<EstimatingVersion<RateSchedule>> {
  const row = await prisma.bidEstimatingVersion.findUniqueOrThrow({ where: { id }, select: { id: true, version: true, data: true, note: true, createdAt: true } });
  return { ...row, data: rateScheduleSchema.parse(row.data) };
}

/** The approver, once there is one; until then an ADMIN sets things up. */
export function canEditEstimatingSettings(viewer: { id: string; role: RoleName }, policy: ApprovalPolicy): boolean {
  return policy.approverUserId ? policy.approverUserId === viewer.id : viewer.role === "ADMIN";
}

export async function saveEstimatingVersion(input: { kind: BidEstimatingKind; baseVersion: number; data: unknown; note: string }, viewer: { id: string; role: RoleName }) {
  const policy = await currentPolicy();
  if (!canEditEstimatingSettings(viewer, policy.data)) throw new PartnerError(403, "Only the approver changes rates and release limits");
  const data = input.kind === "RATES" ? rateScheduleSchema.parse(input.data) : policySchema.parse(input.data);
  if (input.kind === "POLICY") {
    const next = (data as ApprovalPolicy).approverUserId;
    if (!next) throw new PartnerError(400, "Name the person who approves bids over the limits");
    if (!(await prisma.user.findFirst({ where: { id: next, isActive: true }, select: { id: true } }))) throw new PartnerError(400, "The approver must be an active user");
  }
  const now = input.kind === "RATES" ? await currentRates() : policy;
  if (now.version !== input.baseVersion) throw new PartnerError(409, "Someone saved a newer version; reload and make your change again");
  try {
    const row = await prisma.bidEstimatingVersion.create({ data: { kind: input.kind, version: now.version + 1, data: data as unknown as Prisma.InputJsonValue, note: input.note, createdByUserId: viewer.id }, select: { id: true, version: true } });
    await recordAudit({ actorUserId: viewer.id, entityType: "BidEstimatingVersion", entityId: row.id, action: input.kind === "RATES" ? "bid_rates_saved" : "bid_policy_saved", before: now.data, after: { version: row.version, note: input.note, data } });
    return row;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new PartnerError(409, "Someone saved a newer version; reload and make your change again");
    throw e;
  }
}
