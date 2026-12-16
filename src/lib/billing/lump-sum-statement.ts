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

/** One line of what the customer is charged; the lines add up to the contract. */
export type ChargeLine = {
  key: string;
  kind: "base" | "change_order" | "add_on" | "labor" | "materials" | "fee" | "adjustment";
  label: string;
  /** Day the add-on was approved or incurred (ISO), when it has one. */
  date: string | null;
  amount: number;
};

export type LumpSumStatement = {
  /** What the customer is charged, line by line; Σ amount = contractAmount. */
  charges: ChargeLine[];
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

export type ChargeInputs = {
  jobType: string;
  /** Approved customer change orders. */
  changeOrders: { id: string; number: number; title: string | null; customerPrice: number | string; decidedAt: Date | string | null }[];
  /** Approved billable expenses (fixed-price add-ons). */
  billableExpenses: { id: string; description: string | null; vendor: string | null; type: string; amount: number | string; incurredDate: Date | string | null }[];
  /** Cost-plus: Job.laborCost. */
  laborCost?: number | string | null;
  /** Cost-plus: Σ approved expenses outside payroll — what the rollup counts. */
  costPlusExpenses?: number | string | null;
  marginType?: string | null;
  marginValue?: number | string | null;
};

const EXPENSE_TYPE_LABELS: Record<string, string> = {
  MATERIAL: "Materials",
  LABOR: "Labor",
  EQUIPMENT: "Equipment",
  PERMIT_FEE: "Permit fee",
  SUBCONTRACTOR: "Subcontractor",
  CHANGE_ORDER: "Change order",
  OTHER: "Additional work",
};

/** "Materials — ES Windows": what it was, and who supplied it. The description
 *  is used only when there is no payee — it is often a bank memo. */
function addOnLabel(e: ChargeInputs["billableExpenses"][number]): string {
  const kind = EXPENSE_TYPE_LABELS[e.type] ?? "Additional work";
  const who = e.vendor?.trim() || e.description?.trim();
  return who ? `${kind} — ${who}` : kind;
}

function byDate<T extends { date: string | null }>(a: T, b: T) {
  if (a.date === b.date) return 0;
  if (!a.date) return 1;
  if (!b.date) return -1;
  return a.date < b.date ? -1 : 1;
}

/**
 * The contract taken apart for the customer. A fixed-price job reads as its
 * base contract, then each approved change order and billable add-on; a
 * cost-plus job as labor, materials and other costs, and the fee. The lines
 * always add up to the contract: the base (or the fee) is what is left once the
 * itemised lines are counted, and on cost-plus a difference from a hand-set
 * contract shows as an adjustment.
 */
export function buildChargeLines(contract: number, i: ChargeInputs | null): ChargeLine[] {
  const one = (label: string): ChargeLine[] => [{ key: "base", kind: "base", label, date: null, amount: contract }];
  if (!i) return one("Contract amount");

  if (i.jobType === "COST_PLUS") {
    const labor = round2(Number(i.laborCost) || 0);
    const costs = round2(Number(i.costPlusExpenses) || 0);
    const marginValue = Number(i.marginValue) || 0;
    const hasFee = (i.marginType === "FLAT" || i.marginType === "PERCENT") && marginValue !== 0;
    const lines: ChargeLine[] = [];
    if (labor !== 0) lines.push({ key: "labor", kind: "labor", label: "Labor", date: null, amount: labor });
    if (costs !== 0) lines.push({ key: "materials", kind: "materials", label: "Materials and other costs", date: null, amount: costs });
    if (lines.length === 0) return one("Contract amount");
    // The fee is what the contract holds beyond the costs, so the lines add up
    // to the cent the rollup wrote; with no fee, a difference is an adjustment.
    const rest = round2(contract - labor - costs);
    if (hasFee) {
      const pct = i.marginType === "PERCENT" ? ` (${marginValue}%)` : "";
      lines.push({ key: "fee", kind: "fee", label: `Contractor's fee${pct}`, date: null, amount: rest });
    } else if (Math.abs(rest) >= 0.01) {
      lines.push({ key: "adjustment", kind: "adjustment", label: "Adjustment", date: null, amount: rest });
    }
    return lines;
  }

  const addOns: ChargeLine[] = [
    ...i.changeOrders.map((co) => ({
      key: `co:${co.id}`,
      kind: "change_order" as const,
      label: `Change order CO-${co.number}${co.title ? ` — ${co.title}` : ""}`,
      date: isoDay(co.decidedAt),
      amount: round2(Number(co.customerPrice) || 0),
    })),
    ...i.billableExpenses.map((e) => ({
      key: `exp:${e.id}`,
      kind: "add_on" as const,
      label: addOnLabel(e),
      date: isoDay(e.incurredDate),
      amount: round2(Number(e.amount) || 0),
    })),
  ].sort(byDate);
  if (addOns.length === 0) return one("Contract amount");
  const base = round2(contract - addOns.reduce((s, l) => s + l.amount, 0));
  return [{ key: "base", kind: "base", label: "Base contract", date: null, amount: base }, ...addOns];
}

export function buildLumpSumStatement(
  contractAmount: number | string,
  payments: StatementPaymentInput[],
  chargeInputs: ChargeInputs | null = null,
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
    charges: buildChargeLines(contract, chargeInputs),
    contractAmount: contract,
    payments: received,
    totalReceived,
    amountDue: round2(Math.max(0, contract - totalReceived)),
  };
}
