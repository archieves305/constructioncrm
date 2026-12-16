import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { loadLumpSumAccount } from "@/lib/billing/lump-sum-account-load";
import { getSession, unauthorized, badRequest } from "@/lib/auth/helpers";
import { nextInvoiceNumber } from "@/lib/services/invoices";
import { canManageJobMoney, MONEY_DENIED_MESSAGE } from "@/lib/money/access";
import { guardJobMoney } from "@/lib/access/records";

const createSchema = z.object({
  amount: z.number().min(0).optional(),
  dueDate: z.string().optional(),
  notes: z.string().max(5000).optional(),
  status: z.enum(["DRAFT", "SENT"]).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session?.user) return unauthorized();

  const { id } = await context.params;
  const denied = await guardJobMoney(session.user, id, "price");
  if (denied) return denied;
  const invoices = await prisma.invoice.findMany({
    where: { jobId: id },
    orderBy: { createdAt: "desc" },
    include: {
      payments: {
        select: { id: true, amount: true, receivedDate: true, method: true },
        orderBy: { receivedDate: "asc" },
      },
      changeOrder: { select: { number: true } },
    },
  });
  // A lump-sum job is one running account: each invoice's standing (open,
  // paid, superseded) and what it still asks come from it, not from payments
  // matched to it by hand.
  const account = await loadLumpSumAccount(id);
  const numberOf = new Map(invoices.map((i) => [i.id, i.invoiceNumber]));
  return NextResponse.json(
    invoices.map((i) => {
      const a = account?.invoices[i.id];
      return {
        ...i,
        account: a
          ? { state: a.state, remaining: a.remaining, supersededBy: a.supersededById ? (numberOf.get(a.supersededById) ?? null) : null }
          : null,
      };
    }),
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session?.user) return unauthorized();
  if (!canManageJobMoney(session.user.role)) return NextResponse.json({ error: MONEY_DENIED_MESSAGE }, { status: 403 });

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body ?? {});
  if (!parsed.success)
    return badRequest(parsed.error.issues[0]?.message || "invalid payload");

  const job = await prisma.job.findUnique({
    where: { id },
    select: { leadId: true, balanceDue: true, jobNumber: true, billingMethod: true },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  // A balance-due invoice on a progress job would sit outside the application
  // sequence and never be counted as a "previous certificate".
  if (job.billingMethod === "PROGRESS")
    return badRequest(
      "This job is progress-billed — issue a payment application instead",
    );

  const amount = parsed.data.amount ?? Number(job.balanceDue);
  const invoiceNumber = await nextInvoiceNumber(job.jobNumber, id);

  // Default to net-30 so unpaid invoices age into A/R.
  const dueDate = parsed.data.dueDate
    ? new Date(parsed.data.dueDate)
    : new Date(Date.now() + 30 * 86400000);

  const invoice = await prisma.invoice.create({
    data: {
      jobId: id,
      invoiceNumber,
      amount,
      status: parsed.data.status ?? "DRAFT",
      dueDate,
      notes: parsed.data.notes,
    },
  });

  await prisma.activityLog.create({
    data: {
      leadId: job.leadId,
      activityType: "NOTE",
      title: `Invoice ${invoice.invoiceNumber} created`,
      description: `$${amount.toLocaleString()}`,
      createdByUserId: session.user.id,
    },
  });

  return NextResponse.json(invoice, { status: 201 });
}
