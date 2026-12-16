import { prisma } from "@/lib/db/prisma";
import { computeLumpSumAccount, type LumpSumAccount } from "./lump-sum-account";

/**
 * The running account of each lump-sum job among `jobIds` (progress-billed and
 * owned jobs are left out — they have no such account). Three queries
 * whatever the number of jobs.
 */
export async function loadLumpSumAccounts(jobIds: string[]): Promise<Map<string, LumpSumAccount>> {
  const out = new Map<string, LumpSumAccount>();
  if (jobIds.length === 0) return out;
  const jobs = await prisma.job.findMany({
    where: { id: { in: jobIds }, billingMethod: "LUMP_SUM", jobType: { not: "OWNED_REHAB" } },
    select: { id: true, contractAmount: true },
  });
  if (jobs.length === 0) return out;
  const ids = jobs.map((j) => j.id);
  const [invoices, payments] = await Promise.all([
    prisma.invoice.findMany({
      where: { jobId: { in: ids }, applicationNumber: null },
      select: { id: true, jobId: true, amount: true, status: true, createdAt: true, changeOrder: { select: { id: true } } },
    }),
    prisma.payment.findMany({
      where: { jobId: { in: ids }, status: "RECEIVED" },
      select: { jobId: true, amount: true, status: true, createdAt: true },
    }),
  ]);
  for (const j of jobs) {
    out.set(
      j.id,
      computeLumpSumAccount({
        contract: Number(j.contractAmount),
        payments: payments.filter((p) => p.jobId === j.id).map((p) => ({ ...p, amount: Number(p.amount) })),
        invoices: invoices
          .filter((i) => i.jobId === j.id)
          .map((i) => ({ id: i.id, amount: Number(i.amount), status: i.status, createdAt: i.createdAt, fromChangeOrder: !!i.changeOrder })),
      }),
    );
  }
  return out;
}

export async function loadLumpSumAccount(jobId: string): Promise<LumpSumAccount | null> {
  return (await loadLumpSumAccounts([jobId])).get(jobId) ?? null;
}
