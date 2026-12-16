import { describe, expect, it } from "vitest";
import { buildChargeLines, buildLumpSumStatement, type ChargeInputs } from "./lump-sum-statement";

const pay = (o: Partial<Parameters<typeof buildLumpSumStatement>[1][number]>) => ({
  id: "p",
  amount: 0,
  paymentType: "PROGRESS",
  method: null,
  reference: null,
  receivedDate: null,
  status: "RECEIVED",
  ...o,
});

describe("buildLumpSumStatement", () => {
  it("lists received payments oldest first and subtracts them from the contract", () => {
    const s = buildLumpSumStatement("30000", [
      pay({ id: "b", amount: "5000.10", receivedDate: new Date("2026-11-02T12:00:00Z"), method: "CHECK", reference: "1042" }),
      pay({ id: "a", amount: 10000, paymentType: "DEPOSIT", receivedDate: "2026-10-01T12:00:00Z", method: "ACH" }),
    ]);
    expect(s.payments.map((p) => p.id)).toEqual(["a", "b"]);
    expect(s.payments[0].label).toBe("Deposit");
    expect(s.payments[0].method).toBe("ACH");
    expect(s.payments[1].method).toBe("Check");
    expect(s.totalReceived).toBe(15000.1);
    expect(s.amountDue).toBe(14999.9);
  });

  it("leaves out payments that were not received", () => {
    const s = buildLumpSumStatement(1000, [
      pay({ id: "a", amount: 400 }),
      pay({ id: "b", amount: 300, status: "PENDING" }),
      pay({ id: "c", amount: 200, status: "REFUNDED" }),
    ]);
    expect(s.payments.map((p) => p.id)).toEqual(["a"]);
    expect(s.amountDue).toBe(600);
  });

  it("never goes below zero and sorts undated payments last", () => {
    const s = buildLumpSumStatement(500, [
      pay({ id: "x", amount: 300 }),
      pay({ id: "y", amount: 300, receivedDate: "2026-01-01T00:00:00Z" }),
    ]);
    expect(s.payments.map((p) => p.id)).toEqual(["y", "x"]);
    expect(s.amountDue).toBe(0);
  });
});

describe("buildChargeLines", () => {
  const fixed = (o: Partial<ChargeInputs> = {}): ChargeInputs => ({
    jobType: "FIXED_PRICE",
    changeOrders: [],
    billableExpenses: [],
    ...o,
  });

  it("is one line when nothing was added to the contract", () => {
    expect(buildChargeLines(30000, fixed())).toEqual([
      { key: "base", kind: "base", label: "Contract amount", date: null, amount: 30000 },
    ]);
    expect(buildChargeLines(500, null)).toHaveLength(1);
  });

  it("splits a fixed-price contract into the base and each add-on, oldest first", () => {
    const lines = buildChargeLines(
      38250,
      fixed({
        changeOrders: [
          { id: "c2", number: 2, title: "Extra outlets", customerPrice: "1250", decidedAt: "2026-11-20T12:00:00Z" },
          { id: "c1", number: 1, title: null, customerPrice: 5000, decidedAt: new Date("2026-11-01T12:00:00Z") },
        ],
        billableExpenses: [
          { id: "e1", description: null, vendor: "Home Depot", type: "MATERIAL", amount: "2000", incurredDate: "2026-11-10T12:00:00Z" },
        ],
      }),
    );
    expect(lines.map((l) => [l.label, l.amount])).toEqual([
      ["Base contract", 30000],
      ["Change order CO-1", 5000],
      ["Materials — Home Depot", 2000],
      ["Change order CO-2 — Extra outlets", 1250],
    ]);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(38250);
  });

  it("names an add-on by its type and payee, else its description, else its type", () => {
    const named = buildChargeLines(
      300,
      fixed({
        billableExpenses: [
          { id: "a", description: "Check 1041", vendor: "ES Windows", type: "MATERIAL", amount: 100, incurredDate: null },
          { id: "b", description: "Extra outlets", vendor: null, type: "OTHER", amount: 100, incurredDate: null },
        ],
      }),
    );
    expect(named.slice(1).map((l) => l.label)).toEqual(["Materials — ES Windows", "Additional work — Extra outlets"]);
  });

  it("names an add-on with no text by its type", () => {
    const [, l] = buildChargeLines(
      1100,
      fixed({ billableExpenses: [{ id: "e", description: " ", vendor: null, type: "PERMIT_FEE", amount: 100, incurredDate: null }] }),
    );
    expect(l.label).toBe("Permit fee");
  });

  it("reads a cost-plus contract as labor, costs and the fee, adding to the cent", () => {
    const lines = buildChargeLines(
      13310.01,
      { jobType: "COST_PLUS", changeOrders: [], billableExpenses: [], laborCost: 8000, costPlusExpenses: 4100.01, marginType: "PERCENT", marginValue: 10 },
    );
    expect(lines.map((l) => [l.label, l.amount])).toEqual([
      ["Labor", 8000],
      ["Materials and other costs", 4100.01],
      ["Contractor's fee (10%)", 1210],
    ]);
  });

  it("shows a cost-plus contract set by hand as an adjustment", () => {
    const lines = buildChargeLines(9000, {
      jobType: "COST_PLUS", changeOrders: [], billableExpenses: [], laborCost: 8000, costPlusExpenses: 0, marginType: null, marginValue: null,
    });
    expect(lines.map((l) => [l.label, l.amount])).toEqual([["Labor", 8000], ["Adjustment", 1000]]);
  });
});
