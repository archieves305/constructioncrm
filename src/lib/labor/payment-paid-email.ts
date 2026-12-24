import { escapeHtml } from "@/lib/email/escape";
import { button, eyebrow, heading, panel } from "@/lib/email/components";

/**
 * "The crew payment you asked for has been made."
 *
 * Sent to whoever raised a crew payment request once a payment is recorded
 * against it, with what was paid. Pure: the body only; the caller wraps it in
 * `renderEmailLayout` and sends it.
 */

export type PaymentPaidEmailInput = {
  requesterFirstName: string;
  crew: string;
  address: string | null;
  jobNumber: string | null;
  requestedAmount: number;
  requestedAt: Date;
  requestNote: string | null;
  lines: string[];
  paidAmount: number;
  paidDate: Date;
  method: string | null;
  reference: string | null;
  paidFrom: string | null;
  notes: string | null;
  recordedBy: string | null;
  contract: { revised: number; paid: number };
  link: string;
  accent: string;
};

const METHOD_LABEL: Record<string, string> = {
  CHECK: "Check",
  CARD: "Card",
  ACH: "ACH / bank transfer",
  CASH: "Cash",
  FINANCING: "Financing",
  WIRE: "Wire",
  OTHER: "Other",
};

export function money(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A stored day (noon UTC) or instant, shown as the day it is in Florida. */
export function day(d: Date): string {
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
}

export function renderPaymentPaidEmail(i: PaymentPaidEmailInput): { subject: string; html: string; text: string } {
  const where = i.address || i.jobNumber || "the job";
  const subject = `Paid: ${money(i.paidAmount)} to ${i.crew} — ${where}`;
  const outstanding = Math.max(0, i.contract.revised - i.contract.paid);

  const rows: [string, string][] = [
    ["Amount paid", money(i.paidAmount)],
    ["Paid on", day(i.paidDate)],
  ];
  if (i.method) rows.push(["Method", METHOD_LABEL[i.method] ?? i.method]);
  if (i.reference) rows.push(["Reference", i.reference]);
  if (i.paidFrom) rows.push(["Paid from", i.paidFrom]);
  if (i.recordedBy) rows.push(["Recorded by", i.recordedBy]);
  if (i.notes) rows.push(["Notes", i.notes]);

  const requestRows: [string, string][] = [
    ["Crew", i.crew],
    ["Job", [i.jobNumber, i.address].filter(Boolean).join(" · ") || "—"],
    ["Requested", `${money(i.requestedAmount)} on ${day(i.requestedAt)}`],
  ];
  if (i.lines.length) requestRows.push(["For", i.lines.join(", ")]);
  if (i.requestNote) requestRows.push(["Your note", i.requestNote]);

  const contractRows: [string, string][] = [
    ["Contract (with change orders)", money(i.contract.revised)],
    ["Paid to date", money(i.contract.paid)],
    ["Outstanding", money(outstanding)],
  ];

  const differs = Math.abs(i.paidAmount - i.requestedAmount) >= 0.005;

  const htmlTable = (r: [string, string][]) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;font-size:14px">${r
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:4px 0;color:#111827;font-weight:600;vertical-align:top">${escapeHtml(v)}</td></tr>`,
      )
      .join("")}</table>`;
  const label = (t: string) => `<div style="margin:20px 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6b7280">${escapeHtml(t)}</div>`;

  const html = [
    eyebrow("Crew payment completed", "#065f46"),
    heading(`${money(i.paidAmount)} paid to ${i.crew}`),
    `<p style="margin:0 0 12px">Hi ${escapeHtml(i.requesterFirstName)}, the payment you requested for ${escapeHtml(where)} has been made.</p>`,
    differs
      ? `<p style="margin:0 0 12px;color:#92400e">The amount paid differs from the ${escapeHtml(money(i.requestedAmount))} requested.</p>`
      : "",
    panel(htmlTable(rows), "#059669", "#ecfdf5"),
    label("Your request"),
    htmlTable(requestRows),
    label("Labor contract"),
    htmlTable(contractRows),
    `<div style="margin-top:24px">${button(i.link, "Open the job's labor", i.accent)}</div>`,
  ].join("\n");

  const textTable = (r: [string, string][]) => r.map(([k, v]) => `${k}: ${v}`).join("\n");
  const text = [
    `Crew payment completed`,
    ``,
    `Hi ${i.requesterFirstName}, the payment you requested for ${where} has been made.`,
    differs ? `\nThe amount paid differs from the ${money(i.requestedAmount)} requested.` : null,
    ``,
    textTable(rows),
    ``,
    `YOUR REQUEST`,
    textTable(requestRows),
    ``,
    `LABOR CONTRACT`,
    textTable(contractRows),
    ``,
    `Open the job's labor: ${i.link}`,
  ]
    .filter((l) => l !== null)
    .join("\n");

  return { subject, html, text };
}
