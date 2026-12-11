import { priceForGc, type Composed, type EstimateContent } from "./content";
import { TRADE_TAGLINE, TRADE_TITLE } from "./wording";

/**
 * The proposal a GC receives, as plain data. Both the PDF and the Word file
 * are drawn from this and nothing else, so cost, margin and supplier prices
 * cannot reach either: they are never put in. Pure.
 */
export const KNU_LETTERHEAD = {
  company: "KNU Construction, LLC",
  licenses: "Florida Certified General Contractor CGC1528279 · Florida Certified Plumbing Contractor CFC1432358",
  address: "2500 N. Federal Highway, Ste 102, Ft Lauderdale, FL 33305 · 954-820-7725",
};

export type ProposalDoc = {
  number: string;
  date: string;
  validity: string;
  to: string[];
  greeting: string;
  trade: string;
  tagline: string;
  project: string[];
  intro: string;
  total: string;
  totalWords: string;
  introductory: { standard: string; discount: string; net: string } | null;
  breakdown: { item: string; amount: string }[];
  scope: { title: string; text: string }[];
  inclusions: string[];
  exclusions: string[];
  unitPrices: { item: string; unit: string; price: string }[];
  alternates: { title: string; text: string }[];
  clarifications: { title: string; text: string }[];
  payments: { milestone: string; percent: string; amount: string }[];
  terms: string;
  warranty: string;
  fileStem: string;
};

export type ProposalContext = {
  number: string;
  dateLabel: string;
  bidDueLabel: string | null;
  project: { name: string; address: string | null };
  packageLabel: string;
  /** One GC's own price, or null for every GC bidding the job. */
  audience: { organizationId: string; name: string; attention: string | null } | null;
};

const usd = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}.00`;

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const under1000 = (x: number): string => [x >= 100 ? `${ONES[Math.floor(x / 100)]} Hundred` : "", x % 100 === 0 ? "" : x % 100 < 20 ? ONES[x % 100] : `${TENS[Math.floor((x % 100) / 10)]}${x % 10 ? `-${ONES[x % 10]}` : ""}`].filter(Boolean).join(" ");
export function amountInWords(amount: number): string {
  const x = Math.round(amount);
  if (x === 0) return "Zero Dollars and No/100";
  const parts = [[Math.floor(x / 1_000_000), "Million"], [Math.floor((x % 1_000_000) / 1000), "Thousand"], [x % 1000, ""]] as const;
  return `${parts.filter(([v]) => v).map(([v, unit]) => [under1000(v), unit].filter(Boolean).join(" ")).join(" ")} Dollars and No/100`;
}

export function buildProposal(content: EstimateContent, c: Composed, ctx: ProposalContext): ProposalDoc {
  const price = priceForGc(content, c, ctx.audience?.organizationId ?? null);
  const w = content.wording;
  const discount = price.tier === "entry" && !content.marginOverride ? price.standard - price.total : 0;
  const breakdown = price.lines.length > 1 ? price.lines.map((l, i) => ({ item: `${String.fromCharCode(65 + i)}. ${l.name}`, amount: usd(l.sell) })) : [];
  const alternates = [
    ...content.alternates.map((a) => {
      const delta = c.alternates.find((x) => x.key === a.key)?.delta ?? 0;
      return { title: a.title, text: `${a.text ? `${a.text.replace(/\.?$/, ".")} ` : ""}${delta < 0 ? `Deduct ${usd(-delta)}` : `Add ${usd(delta)}`}.${a.designAccepted ? "" : " Subject to the designer's acceptance."}` };
    }),
    ...(c.laborOnly > 0 ? [{ title: "GC-furnished material (labor only)", text: `If the GC or Owner furnishes and delivers the materials listed in this scope, deduct ${usd(c.laborOnly)}. KNU installs, handles on site and coordinates submittals; the material warranty passes through from the furnishing party.` }] : []),
    ...(breakdown.length > 1 ? [{ title: "Line item deletions", text: `${price.lines.slice(1).map((l, i) => `Line ${String.fromCharCode(66 + i)} (${l.name}, ${usd(l.sell)})`).join(", ")} may each be deleted from the award at the amount shown.` }] : []),
  ];
  let paid = 0;
  const payments = w.payments.map((p, i) => {
    // The last milestone takes the rounding, so the schedule adds to the bid.
    const amount = i === w.payments.length - 1 ? price.total - paid : Math.round((price.total * p.percent) / 100);
    paid += amount;
    return { milestone: p.milestone, percent: `${p.percent}%`, amount: usd(amount) };
  });
  return {
    number: ctx.number,
    date: ctx.dateLabel,
    validity: `Proposal valid ${w.validityDays} days`,
    to: ctx.audience ? [ctx.audience.name, ...(ctx.audience.attention ? [`Attn: ${ctx.audience.attention}`] : [])] : ["All Bidding General Contractors", `Via PlanHub – ${ctx.project.name}`, ...(ctx.bidDueLabel ? [`Bid due: ${ctx.bidDueLabel}`] : [])],
    greeting: ctx.audience?.attention ? `Dear ${ctx.audience.attention},` : "Dear Estimating Team,",
    trade: TRADE_TITLE[c.trade],
    tagline: TRADE_TAGLINE[c.trade],
    project: [ctx.project.name, ...(ctx.project.address ? [ctx.project.address] : []), ...(ctx.packageLabel === "Base bid" ? [] : [`Bid package: ${ctx.packageLabel}`]), `Documents: ${w.documents}`],
    intro: `${w.intro}${ctx.audience ? "" : " This proposal is extended to all general contractors bidding this project and will be honored for the awarded contractor at the same price and terms."}`,
    total: usd(price.total),
    totalWords: amountInWords(price.total),
    introductory: discount > 0 ? { standard: usd(price.standard), discount: `(${usd(discount)})`, net: usd(price.total) } : null,
    breakdown: breakdown.length ? [...breakdown, { item: "TOTAL BID", amount: usd(price.total) }] : [],
    scope: w.scope.map((s, i) => ({ title: `${i + 1}. ${s.title}`, text: s.text })),
    inclusions: w.inclusions, exclusions: w.exclusions, unitPrices: w.unitPrices, alternates, clarifications: w.clarifications, payments,
    terms: "Progress invoices are due net 15 days after the prime is paid, and no later than the Florida Prompt Payment Act allows. Retainage is not to exceed the retainage held on the prime contract, and is released at completion of our scope. Subject to Chapter 713, Florida Statutes.",
    warranty: "Work outside this scope is performed only under a written, signed change order, priced lump sum or at the time-and-material rate above. Workmanship is warranted for one (1) year from final acceptance. Manufacturer warranties are passed through to the Owner.",
    fileStem: `Bid_Proposal_KNU_${c.trade === "drywall" ? "Drywall_Framing" : "Plumbing"}_${ctx.project.name.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60)}`,
  };
}

/** Every word of the proposal, for checks. */
export const proposalText = (d: ProposalDoc): string => JSON.stringify(d);
