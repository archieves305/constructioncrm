import { describe, expect, it } from "vitest";
import { renderPaymentPaidEmail, type PaymentPaidEmailInput } from "./payment-paid-email";

const base: PaymentPaidEmailInput = {
  requesterFirstName: "Jorge",
  crew: "BNW Builders",
  address: "2188 Wind Trace, Weston",
  jobNumber: "JOB-00010",
  requestedAmount: 4000,
  requestedAt: new Date("2026-12-20T15:00:00Z"),
  requestNote: "Framing draw",
  lines: ["Framing", "Sheathing"],
  paidAmount: 4000,
  paidDate: new Date("2026-12-22T12:00:00Z"),
  method: "ACH",
  reference: "Zelle 8841",
  paidFrom: "BofA ••1234",
  notes: null,
  recordedBy: "Elizabeth Carey",
  contract: { revised: 20000, paid: 12000 },
  link: "https://crm.example.com/jobs/j1?tab=field&sub=labor",
  accent: "#1d4ed8",
};

describe("renderPaymentPaidEmail", () => {
  it("names the amount, crew and job in the subject", () => {
    expect(renderPaymentPaidEmail(base).subject).toBe("Paid: $4,000.00 to BNW Builders — 2188 Wind Trace, Weston");
  });

  it("carries the payment's details and the contract balance", () => {
    const { text, html } = renderPaymentPaidEmail(base);
    for (const s of ["Paid on: Dec 22, 2026", "Method: ACH / bank transfer", "Reference: Zelle 8841", "Paid from: BofA ••1234", "Recorded by: Elizabeth Carey", "For: Framing, Sheathing", "Outstanding: $8,000.00"]) {
      expect(text).toContain(s);
    }
    expect(html).toContain("/jobs/j1?tab=field&amp;sub=labor");
    expect(text).not.toContain("differs");
  });

  it("says when the amount paid is not what was asked", () => {
    expect(renderPaymentPaidEmail({ ...base, paidAmount: 3500 }).text).toContain("differs from the $4,000.00 requested");
  });

  it("escapes what people typed", () => {
    const { html } = renderPaymentPaidEmail({ ...base, requestNote: "<script>x</script>" });
    expect(html).not.toContain("<script>");
  });

  it("leaves out what was not recorded", () => {
    const { text } = renderPaymentPaidEmail({ ...base, method: null, reference: null, paidFrom: null, lines: [], requestNote: null });
    expect(text).not.toMatch(/Method:|Reference:|Paid from:|For:|Your note:/);
  });
});
