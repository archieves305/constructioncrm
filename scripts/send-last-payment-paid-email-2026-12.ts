/**
 * One-off: send the new "your crew payment was made" email (and the phone
 * push) for the most recently paid crew payment request, which was paid
 * before the email existed.
 *
 *   npx tsx scripts/send-last-payment-paid-email-2026-12.ts          # dry run; shows which one, sends nothing
 *   npx tsx scripts/send-last-payment-paid-email-2026-12.ts --yes    # sends
 *   ... --id=<requestId>                                              # a particular request instead of the latest
 *
 * Prod: run as `knuco` with /etc/knuco/env loaded, from /opt/knuco.
 */
import "dotenv/config";
import { prisma } from "../src/lib/db/prisma";
import { emailRequesterPaid } from "../src/lib/labor/payment-requests";
import { pushToUsers } from "../src/lib/mobile/push-send";
import { recordAudit } from "../src/lib/audit/record";

const apply = process.argv.includes("--yes");
const idArg = process.argv.find((a) => a.startsWith("--id="))?.slice(5);

async function main() {
  const r = await prisma.laborPaymentRequest.findFirst({
    where: idArg ? { id: idArg } : { status: "PAID", laborPaymentId: { not: null } },
    orderBy: { resolvedAt: "desc" },
    select: {
      id: true,
      status: true,
      amount: true,
      resolvedAt: true,
      requestedByUserId: true,
      requestedBy: { select: { firstName: true, lastName: true, email: true } },
      laborPayment: { select: { amount: true, paidDate: true, method: true, reference: true, createdByUserId: true } },
      laborContract: { select: { label: true, crew: { select: { name: true } }, job: { select: { id: true, jobNumber: true } } } },
    },
  });
  if (!r) {
    console.log("No paid crew payment request found.");
    return;
  }
  console.log({
    request: r.id,
    status: r.status,
    job: r.laborContract.job.jobNumber,
    crew: r.laborContract.crew?.name ?? r.laborContract.label,
    requested: Number(r.amount),
    paid: r.laborPayment ? Number(r.laborPayment.amount) : null,
    paidDate: r.laborPayment?.paidDate,
    method: r.laborPayment?.method,
    reference: r.laborPayment?.reference,
    resolvedAt: r.resolvedAt,
    emailTo: `${r.requestedBy.firstName} ${r.requestedBy.lastName} <${r.requestedBy.email}>`,
  });
  if (!apply) {
    console.log("Dry run: nothing sent. Re-run with --yes to send.");
    return;
  }
  const result = await emailRequesterPaid(r.id);
  console.log("email:", result);
  const push = await pushToUsers({ userIds: [r.requestedByUserId], kind: "crew_payment.paid", subject: { jobId: r.laborContract.job.id } });
  console.log("push:", push);
  await recordAudit({ actorUserId: r.requestedByUserId, entityType: "LaborPaymentRequest", entityId: r.id, action: "paid_notice_resent", after: { email: result, push } });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().then(() => process.exit()));
