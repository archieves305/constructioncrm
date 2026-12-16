import { prisma } from "@/lib/db/prisma";
import { buildLumpSumStatement, type LumpSumStatement } from "./lump-sum-statement";

/**
 * The job's lump-sum statement. `before` limits it to payments recorded before
 * that instant — an invoice's PDF shows what had been paid when it was raised.
 * The charges are read as they stand now, so they always add up to the
 * contract the statement starts from.
 */
export async function loadLumpSumStatement(
  jobId: string,
  opts: { before?: Date; excludeInvoiceId?: string } = {},
): Promise<LumpSumStatement | null> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { contractAmount: true, jobType: true, laborCost: true, marginType: true, marginValue: true },
  });
  if (!job) return null;
  const costPlus = job.jobType === "COST_PLUS";
  const [payments, changeOrders, billableExpenses, costPlusExpenses] = await Promise.all([
    prisma.payment.findMany({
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
    }),
    // Fixed price: each approved change order and billable charge raised the
    // contract by its amount (change-orders.ts, the expense routes).
    costPlus
      ? Promise.resolve([])
      : prisma.changeOrder.findMany({
          where: { jobId, status: "APPROVED" },
          select: { id: true, number: true, title: true, customerPrice: true, decidedAt: true },
          orderBy: { number: "asc" },
        }),
    costPlus
      ? Promise.resolve([])
      : prisma.jobExpense.findMany({
          where: { jobId, status: "APPROVED", billable: true },
          select: { id: true, description: true, vendor: true, type: true, amount: true, incurredDate: true },
        }),
    // Cost plus: the same expenses the rollup counts (recomputeCostPlusJob).
    costPlus
      ? prisma.jobExpense.aggregate({
          where: { jobId, status: "APPROVED", payrollPaymentId: null },
          _sum: { amount: true },
        })
      : Promise.resolve(null),
  ]);
  return buildLumpSumStatement(
    Number(job.contractAmount),
    payments.map((p) => ({ ...p, amount: Number(p.amount) })),
    {
      jobType: job.jobType,
      changeOrders: changeOrders.map((c) => ({ ...c, customerPrice: Number(c.customerPrice) })),
      billableExpenses: billableExpenses.map((e) => ({ ...e, amount: Number(e.amount) })),
      laborCost: job.laborCost == null ? null : Number(job.laborCost),
      costPlusExpenses: costPlusExpenses ? Number(costPlusExpenses._sum.amount ?? 0) : null,
      marginType: job.marginType,
      marginValue: job.marginValue == null ? null : Number(job.marginValue),
    },
  );
}
