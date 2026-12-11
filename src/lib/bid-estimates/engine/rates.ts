import { z } from "zod";

/**
 * The rate schedule an estimate is priced with: crew rates, tax, margin tiers,
 * contingency, material prices and the supplier quotes behind them. It is kept
 * in versions (BidEstimatingVersion, kind RATES); an estimate revision stays on
 * the version it was priced with until a person moves it.
 *
 * No figures live in this file: it is shared with the browser, and the browser
 * gets KNU's rates only from the API, for people allowed to see them. Version
 * 1 is in default-rates.ts. Pure.
 */
export const TRADES = ["drywall", "plumbing"] as const;
export type Trade = (typeof TRADES)[number];
export const TRADE_LABEL: Record<Trade, string> = { drywall: "Drywall", plumbing: "Plumbing" };

export const TIERS = ["entry", "standard", "preferred"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABEL: Record<Tier, string> = { entry: "Introductory", standard: "Standard", preferred: "Preferred" };

const rate = z.number().min(0).max(1000);
const share = z.number().min(0).max(0.6);
const perTrade = <T extends z.ZodTypeAny>(v: T) => z.object({ drywall: v, plumbing: v });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date (yyyy-mm-dd)");

export const quoteSchema = z.object({
  key: z.string().trim().min(1).max(40),
  vendor: z.string().trim().min(1).max(120),
  number: z.string().trim().max(60).default(""),
  quotedOn: day.nullable(),
  /** The last day the supplier holds the price. Null = the quote does not say. */
  acceptBy: day.nullable(),
  note: z.string().trim().max(500).default(""),
  fileId: z.string().nullable().optional(),
});
export type VendorQuote = z.infer<typeof quoteSchema>;

export const priceItemSchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(160),
  unit: z.string().trim().min(1).max(12),
  price: z.number().min(0).max(1_000_000),
  source: z.enum(["QUOTE", "FERG", "ASSUME"]),
  quoteKey: z.string().nullable().default(null),
});
export type PriceItem = z.infer<typeof priceItemSchema>;

export const rateScheduleSchema = z.object({
  crewRate: perTrade(rate),
  supervisionRate: rate,
  /** Supervision hours as a share of field hours. */
  supervisionShare: share,
  salesTax: z.number().min(0).max(0.15),
  contingency: perTrade(share),
  margin: z.object({ entry: perTrade(share), standard: perTrade(share), preferred: perTrade(share) }),
  /** Internal only: how the sell splits between material and labor markup. */
  materialMarkup: z.object({ entry: share, standard: share, preferred: share }),
  /** Added to equivalent-gauge studs / track when the plans ask for true gauge. */
  trueGaugeStud: z.number().min(1).max(2),
  trueGaugeTrack: z.number().min(1).max(2),
  boardWaste: z.number().min(0).max(0.5),
  prices: z.array(priceItemSchema).max(300),
  quotes: z.array(quoteSchema).max(50),
}).superRefine((r, ctx) => {
  const seen = new Set<string>();
  r.prices.forEach((p, i) => {
    if (seen.has(p.key)) ctx.addIssue({ code: "custom", path: ["prices", i, "key"], message: `"${p.key}" is listed twice` });
    seen.add(p.key);
    if (p.quoteKey && !r.quotes.some((q) => q.key === p.quoteKey)) ctx.addIssue({ code: "custom", path: ["prices", i, "quoteKey"], message: `${p.label}: quote "${p.quoteKey}" is not on the list` });
  });
  for (const t of TRADES) if (!(r.margin.entry[t] <= r.margin.standard[t])) ctx.addIssue({ code: "custom", path: ["margin", "entry", t], message: "the introductory margin is not above the standard one" });
});
export type RateSchedule = z.infer<typeof rateScheduleSchema>;

export function priceOf(rates: RateSchedule, key: string): PriceItem | null {
  return rates.prices.find((p) => p.key === key) ?? null;
}
