import { describe, expect, it } from "vitest";
import { computeLumpSumAccount, type AccountInvoiceInput } from "./lump-sum-account";

const pay = (amount: number, at: string) => ({ amount, status: "RECEIVED", createdAt: `${at}T12:00:00Z` });
const inv = (id: string, amount: number, at: string, o: Partial<AccountInvoiceInput> = {}): AccountInvoiceInput => ({
  id,
  amount,
  status: "SENT",
  createdAt: `${at}T13:00:00Z`,
  fromChangeOrder: false,
  ...o,
});

describe("computeLumpSumAccount", () => {
  it("bills what was received plus what the latest invoice still asks (4430 Gardenia)", () => {
    const a = computeLumpSumAccount({
      contract: 48788.27,
      payments: [pay(7475, "2026-09-25"), pay(20302.2, "2026-10-27"), pay(9497.32, "2026-12-15")],
      invoices: [
        inv("draft", 10000, "2026-09-25", { status: "DRAFT" }),
        inv("void", 21011.07, "2026-12-14", { status: "VOID" }),
        inv("now", 11513.75, "2026-12-16"),
      ],
    });
    expect(a.balance).toBe(11513.75);
    expect(a.invoices.now).toMatchObject({ state: "OPEN", remaining: 11513.75 });
    expect(a.invoices.draft.state).toBe("DRAFT");
    expect(a.invoices.void.state).toBe("VOID");
    expect(a.billedToDate).toBe(48788.27);
  });

  it("with no invoice sent, billed to date is what was received", () => {
    const a = computeLumpSumAccount({ contract: 11000, payments: [pay(2500, "2026-06-01")], invoices: [] });
    expect(a.billedToDate).toBe(2500);
    expect(a.outstanding).toBe(0);
  });

  it("a newer balance invoice supersedes the earlier unpaid ones, change orders included", () => {
    const a = computeLumpSumAccount({
      contract: 21670,
      payments: [pay(7435, "2026-06-01")],
      invoices: [
        inv("first", 15668.65, "2026-06-15"),
        inv("co2", 270, "2026-06-16", { fromChangeOrder: true }),
        inv("latest", 14235, "2026-06-22"),
        inv("co7", 500, "2026-06-23", { fromChangeOrder: true }),
      ],
    });
    expect(a.invoices.first).toMatchObject({ state: "SUPERSEDED", supersededById: "latest" });
    expect(a.invoices.co2.state).toBe("SUPERSEDED");
    // Never asks for more than the balance (21,670 − 7,435 = 14,235): the excess comes off the oldest ask.
    expect(a.invoices.latest).toMatchObject({ state: "OPEN", remaining: 13735 });
    expect(a.invoices.co7).toMatchObject({ state: "OPEN", remaining: 500 });
    expect(a.outstanding).toBe(14235);
    expect(a.billedToDate).toBe(21670);
  });

  it("payments recorded after the invoice pay it, oldest open invoice first", () => {
    const a = computeLumpSumAccount({
      contract: 10000,
      payments: [pay(2000, "2026-01-01"), pay(5000, "2026-03-01")],
      invoices: [inv("bal", 7000, "2026-02-01"), inv("co", 1000, "2026-02-02", { fromChangeOrder: true })],
    });
    // The 2,000 before the invoice is already netted out of it; the 5,000 after pays it down. Balance 10,000 − 7,000 = 3,000.
    expect(a.invoices.bal).toMatchObject({ state: "OPEN", remaining: 2000 });
    expect(a.invoices.co).toMatchObject({ state: "OPEN", remaining: 1000 });
    expect(a.billedToDate).toBe(10000);
  });

  it("everything open is paid once the balance is zero (14200 NW 4th St)", () => {
    const a = computeLumpSumAccount({
      contract: 21670,
      payments: [pay(7435, "2026-06-01"), pay(14235, "2026-08-07")],
      invoices: [inv("first", 15668.65, "2026-06-15"), inv("latest", 14235, "2026-06-22", { status: "PAID" }), inv("co", 800, "2026-06-23", { fromChangeOrder: true })],
    });
    expect(a.invoices.first.state).toBe("SUPERSEDED");
    expect(a.invoices.latest.state).toBe("PAID");
    expect(a.invoices.co.state).toBe("PAID");
    expect(a.billedToDate).toBe(21670);
  });

  it("an earlier invoice marked paid stays paid, not superseded", () => {
    const a = computeLumpSumAccount({
      contract: 5000,
      payments: [pay(1000, "2026-01-02")],
      invoices: [inv("dep", 1000, "2026-01-01", { status: "PAID" }), inv("bal", 4000, "2026-02-01")],
    });
    expect(a.invoices.dep.state).toBe("PAID");
    expect(a.invoices.bal).toMatchObject({ state: "OPEN", remaining: 4000 });
  });

  it("change-order invoices with no balance invoice are each open", () => {
    const a = computeLumpSumAccount({
      contract: 10500,
      payments: [pay(10000, "2026-01-01")],
      invoices: [inv("co", 500, "2026-02-01", { fromChangeOrder: true })],
    });
    expect(a.invoices.co).toMatchObject({ state: "OPEN", remaining: 500 });
    expect(a.billedToDate).toBe(10500);
  });

  it("ignores payments that were not received", () => {
    const a = computeLumpSumAccount({
      contract: 1000,
      payments: [{ amount: 1000, status: "PENDING", createdAt: "2026-01-01T00:00:00Z" }],
      invoices: [inv("bal", 1000, "2026-01-01")],
    });
    expect(a.received).toBe(0);
    expect(a.invoices.bal.remaining).toBe(1000);
  });

  it("an invoice marked paid with no payment recorded still counts as billed (1312 Jarecki)", () => {
    const a = computeLumpSumAccount({ contract: 3050, payments: [], invoices: [inv("i", 3050, "2026-06-04", { status: "PAID" })] });
    expect(a.invoices.i.state).toBe("PAID");
    expect(a.billedToDate).toBe(3050);
  });
});
