import { describe, expect, it } from "vitest";
import { buildLumpSumStatement } from "./lump-sum-statement";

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
