/**
 * The statement a lump-sum invoice is built from: the contract, every payment
 * received on the job, and what is still due. Pure — the "New invoice" dialog,
 * the create route and the invoice PDF all read the same figures.
 *
 *   amountDue = max(0, contract − Σ received payments)
 *
 * which is the same rule `recomputeJobBalance` writes to `Job.balanceDue`.
 */

export type StatementPaymentInput = {
  id: string;
  amount: number | string;
  paymentType: string;
  method: string | null;
  reference: string | null;
  receivedDate: Date | string | null;
  status: string;
};

export type StatementPayment = {
  id: string;
  amount: number;
  label: string;
  method: string | null;
  reference: string | null;
  receivedDate: string | null;
};

export type LumpSumStatement = {
  contractAmount: number;
  payments: StatementPayment[];
  totalReceived: number;
  amountDue: number;
};

const TYPE_LABELS: Record<string, string> = {
  DEPOSIT: "Deposit",
  PROGRESS: "Progress payment",
  FINAL: "Final payment",
  FINANCING_FUNDING: "Financing funding",
};

const METHOD_LABELS: Record<string, string> = {
  ACH: "ACH",
  WIRE: "Wire",
  CHECK: "Check",
  CASH: "Cash",
  CARD: "Card",
  FINANCING: "Financing",
  OTHER: "Other",
};

export function paymentTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? "Payment";
}

export function paymentMethodLabel(method: string | null): string | null {
  if (!method) return null;
  return METHOD_LABELS[method] ?? method.charAt(0) + method.slice(1).toLowerCase().replace(/_/g, " ");
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function isoDay(d: Date | string | null): string | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function buildLumpSumStatement(
  contractAmount: number | string,
  payments: StatementPaymentInput[],
): LumpSumStatement {
  const contract = round2(Number(contractAmount) || 0);
  const received = payments
    .filter((p) => p.status === "RECEIVED")
    .map((p) => ({
      id: p.id,
      amount: round2(Number(p.amount) || 0),
      label: paymentTypeLabel(p.paymentType),
      method: paymentMethodLabel(p.method),
      reference: p.reference,
      receivedDate: isoDay(p.receivedDate),
    }))
    // Oldest first; a payment with no date sorts last.
    .sort((a, b) => {
      if (a.receivedDate === b.receivedDate) return 0;
      if (!a.receivedDate) return 1;
      if (!b.receivedDate) return -1;
      return a.receivedDate < b.receivedDate ? -1 : 1;
    });
  const totalReceived = round2(received.reduce((s, p) => s + p.amount, 0));
  return {
    contractAmount: contract,
    payments: received,
    totalReceived,
    amountDue: round2(Math.max(0, contract - totalReceived)),
  };
}
