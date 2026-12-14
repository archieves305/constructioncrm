import { prisma } from "@/lib/db/prisma";
import { buildLumpSumStatement, type LumpSumStatement } from "./lump-sum-statement";

/**
 * The job's lump-sum statement. `before` limits it to payments recorded before
 * that instant — an invoice's PDF shows what had been paid when it was raised.
 */
export async function loadLumpSumStatement(
  jobId: string,
  opts: { before?: Date; excludeInvoiceId?: string } = {},
): Promise<LumpSumStatement | null> {
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { contractAmount: true } });
  if (!job) return null;
  const payments = await prisma.payment.findMany({
    where: {
      jobId,
      status: "RECEIVED",
      ...(opts.before ? { createdAt: { lt: opts.before } } : {}),
      ...(opts.excludeInvoiceId
        ? { OR: [{ invoiceId: null }, { invoiceId: { not: opts.excludeInvoiceId } }] }
        : {}),
    },
    select: {
      id: true,
      amount: true,
      paymentType: true,
      method: true,
      reference: true,
      receivedDate: true,
      status: true,
    },
  });
  return buildLumpSumStatement(
    Number(job.contractAmount),
    payments.map((p) => ({ ...p, amount: Number(p.amount) })),
  );
}
