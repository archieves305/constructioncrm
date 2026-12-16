/**
 * A lump-sum job is one running account (Richard, 2026-12-16): the customer
 * owes the contract, payments come off it, and an invoice is a statement of
 * what was owed when it was raised. So invoices on such a job never add up to
 * the contract and payments are never matched to them by hand. This module
 * reads an invoice's standing from the account instead. Pure; nothing stored.
 *
 *   balance      = max(0, contract − payments received)
 *   open         = the latest sent balance invoice, and change-order invoices
 *                  sent after it (with no balance invoice: every sent
 *                  change-order invoice)
 *   superseded   = a sent invoice raised before the latest balance invoice and
 *                  never paid — the newer statement asks for what it asked
 *   paid         = payments recorded after an open invoice was raised are
 *                  counted against the open invoices, oldest first; once the
 *                  balance is zero every open invoice is paid
 *   outstanding  = min(balance, what the open invoices still ask for)
 *   billed       = payments received + outstanding, and never less than the
 *                  open and paid invoices themselves (an invoice marked paid
 *                  by hand, with no payment recorded, was still billed)
 *
 * "Recorded after" uses the payment's createdAt, the same instant the
 * invoice's statement uses to list the payments before it.
 */

export type AccountInvoiceInput = {
  id: string;
  amount: number | string;
  status: "DRAFT" | "SENT" | "PAID" | "VOID" | string;
  createdAt: Date | string;
  /** Raised from an approved change order (its amount is the change order, not the balance). */
  fromChangeOrder: boolean;
};

export type AccountPaymentInput = {
  amount: number | string;
  status: string;
  createdAt: Date | string;
};

export type AccountInvoiceState = "DRAFT" | "VOID" | "OPEN" | "PAID" | "SUPERSEDED";

export type AccountInvoice = {
  id: string;
  state: AccountInvoiceState;
  /** What the invoice still asks for; 0 unless OPEN. */
  remaining: number;
  /** The invoice that replaced it, when SUPERSEDED. */
  supersededById: string | null;
};

export type LumpSumAccount = {
  contract: number;
  received: number;
  balance: number;
  outstanding: number;
  billedToDate: number;
  invoices: Record<string, AccountInvoice>;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const t = (d: Date | string) => (typeof d === "string" ? new Date(d) : d).getTime();

export function computeLumpSumAccount(input: {
  contract: number | string;
  payments: AccountPaymentInput[];
  invoices: AccountInvoiceInput[];
}): LumpSumAccount {
  const contract = round2(Number(input.contract) || 0);
  const received = input.payments.filter((p) => p.status === "RECEIVED");
  const receivedTotal = round2(received.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const balance = round2(Math.max(0, contract - receivedTotal));

  const invoices: Record<string, AccountInvoice> = {};
  const issued = input.invoices
    .filter((i) => i.status === "SENT" || i.status === "PAID")
    .sort((a, b) => t(a.createdAt) - t(b.createdAt));
  for (const i of input.invoices) {
    if (i.status === "DRAFT" || i.status === "VOID") {
      invoices[i.id] = { id: i.id, state: i.status, remaining: 0, supersededById: null };
    }
  }

  const latestBalance = [...issued].reverse().find((i) => !i.fromChangeOrder) ?? null;
  const open = latestBalance
    ? issued.filter((i) => i === latestBalance || (i.fromChangeOrder && t(i.createdAt) > t(latestBalance.createdAt)))
    : issued.filter((i) => i.fromChangeOrder);
  const openIds = new Set(open.map((i) => i.id));

  for (const i of issued) {
    if (openIds.has(i.id)) continue;
    // Raised before the newest statement: paid if it was marked paid, else replaced.
    invoices[i.id] =
      i.status === "PAID"
        ? { id: i.id, state: "PAID", remaining: 0, supersededById: null }
        : { id: i.id, state: "SUPERSEDED", remaining: 0, supersededById: latestBalance?.id ?? null };
  }

  // Payments recorded after the first open invoice was raised pay the open
  // invoices, oldest first. Earlier payments were already netted out of the
  // balance invoice's amount.
  const firstOpen = open[0];
  let pool = firstOpen
    ? round2(received.filter((p) => t(p.createdAt) > t(firstOpen.createdAt)).reduce((s, p) => s + (Number(p.amount) || 0), 0))
    : 0;
  const asks: { id: string; remaining: number }[] = [];
  for (const i of open) {
    const amount = round2(Number(i.amount) || 0);
    if (i.status === "PAID" || balance === 0) {
      asks.push({ id: i.id, remaining: 0 });
      continue;
    }
    const take = Math.min(pool, amount);
    pool = round2(pool - take);
    asks.push({ id: i.id, remaining: round2(amount - take) });
  }
  // Never ask for more than the job still owes: trim the oldest asks first.
  let excess = round2(asks.reduce((s, a) => s + a.remaining, 0) - balance);
  for (const a of asks) {
    if (excess <= 0) break;
    const cut = Math.min(a.remaining, excess);
    a.remaining = round2(a.remaining - cut);
    excess = round2(excess - cut);
  }
  for (const a of asks) {
    invoices[a.id] = { id: a.id, state: a.remaining > 0 ? "OPEN" : "PAID", remaining: a.remaining, supersededById: null };
  }

  const outstanding = round2(asks.reduce((s, a) => s + a.remaining, 0));
  const standing = round2(
    issued.filter((i) => invoices[i.id]?.state !== "SUPERSEDED").reduce((s, i) => s + (Number(i.amount) || 0), 0),
  );
  return {
    contract,
    received: receivedTotal,
    balance,
    outstanding,
    billedToDate: round2(Math.max(receivedTotal + outstanding, standing)),
    invoices,
  };
}
