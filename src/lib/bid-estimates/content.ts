import { z } from "zod";
import { drywallRows, withSpacing, type DrywallQuantities } from "./engine/drywall";
import { plumbingRows, type PlumbingQuantities } from "./engine/plumbing";
import { laborOnlyDeduct, priceRows, repriceAt, type BidLineDef, type Priced, type PriceSettings } from "./engine/price";
import { quoteSchema, TIERS, type RateSchedule, type Tier, type Trade, type VendorQuote } from "./engine/rates";
import { round2 } from "./engine/round";
import { DRYWALL_LINES, PLUMBING_LINES, SOURCES, type Labor, type Material, type Other, type Rows } from "./engine/rows";
import { takeoffSchema, type Takeoff } from "./engine/takeoff-schema";

/**
 * One estimate revision: the takeoff, what a person changed on top of it, and
 * the proposal's words. `compose` prices it. Totals are always computed, never
 * typed. Pure and client-safe, so the page shows the same numbers the server
 * approves.
 */
const key = z.string().trim().min(1).max(80);
const text = (max: number) => z.string().trim().max(max);
const reason = z.string().trim().min(3, "say why").max(500);
const money = z.number().min(-10_000_000).max(10_000_000).nullable();

const trace = { source: z.enum(SOURCES), ref: text(200).default(""), quoteKey: z.string().max(40).nullable().default(null), note: text(500).default("") };
export const manualRowsSchema = z.object({
  material: z.array(z.object({ key, section: text(40).min(1), item: text(300).min(1, "name the item"), qty: money, unit: text(12).min(1), unitCost: money, ...trace })).max(300),
  labor: z.array(z.object({ key, section: text(40).min(1), task: text(300).min(1, "name the task"), hours: money, ...trace })).max(300),
  other: z.array(z.object({ key, line: text(40).min(1), category: text(60).min(1), item: text(300).min(1, "name the cost"), amount: money, ...trace })).max(100),
});

export const OVERRIDE_FIELDS = ["qty", "unitCost", "hours", "amount"] as const;
export const overrideSchema = z.object({ key, field: z.enum(OVERRIDE_FIELDS), value: z.number().min(0).max(10_000_000), /** What the takeoff said when it was typed over. */ was: z.number().nullable(), reason });
export type Override = z.infer<typeof overrideSchema>;

export const alternateSchema = z.object({
  key, title: text(160).min(1), text: text(2000).default(""),
  kind: z.enum(["SPACING", "AMOUNT"]),
  spacing: z.union([z.literal(12), z.literal(16), z.literal(24)]).nullable().default(null),
  /** Wall keys the spacing applies to; empty = every wall. */
  wallKeys: z.array(z.string().max(40)).max(60).default([]),
  /** Typed add (+) or deduct (−); a spacing alternate is computed. */
  amount: money.default(null),
  /** Neither changes the base bid. Both are recorded before it can be moved in. */
  designAccepted: z.boolean().default(false),
  gcAccepted: z.boolean().default(false),
});
export type Alternate = z.infer<typeof alternateSchema>;

export const wordingSchema = z.object({
  /** The plan set and dates the price is based on. */
  documents: text(1000), intro: text(3000),
  scope: z.array(z.object({ title: text(160).min(1), text: text(3000) })).max(40),
  inclusions: z.array(text(1500).min(1)).max(40),
  exclusions: z.array(text(1500).min(1)).max(40),
  clarifications: z.array(z.object({ title: text(160).min(1), text: text(3000) })).max(40),
  unitPrices: z.array(z.object({ item: text(300).min(1), unit: text(30).min(1), price: text(60).min(1) })).max(40),
  payments: z.array(z.object({ milestone: text(200).min(1), percent: z.number().min(0).max(100) })).max(20),
  validityDays: z.number().int().min(1).max(365),
});
export type Wording = z.infer<typeof wordingSchema>;

export const estimateContentSchema = z.object({
  takeoff: takeoffSchema,
  tier: z.enum(TIERS),
  /** A one-off margin instead of the tier's. Always goes to the approver. */
  marginOverride: z.object({ margin: z.number().min(0).max(0.6), reason }).nullable(),
  /** A one-off crew rate, for a job with set wages. */
  crewRateOverride: z.object({ rate: z.number().min(1).max(500), reason }).nullable(),
  buildingType: z.enum(["residential", "commercial", "retail"]),
  conditions: z.object({ publicWork: z.boolean().nullable(), prevailingWage: z.boolean().nullable(), bondRequired: z.boolean().nullable() }),
  manual: manualRowsSchema,
  overrides: z.array(overrideSchema).max(300),
  removed: z.array(z.object({ key, reason })).max(100),
  quotes: z.array(quoteSchema).max(40),
  alternates: z.array(alternateSchema).max(20),
  /** The same estimate at another price level for one GC. */
  variants: z.array(z.object({ organizationId: z.string().min(1).max(40), name: text(200), tier: z.enum(TIERS) })).max(20),
  wording: wordingSchema,
}).superRefine((c, ctx) => {
  const keys = [...c.manual.material, ...c.manual.labor, ...c.manual.other].map((r) => r.key);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", path: ["manual"], message: "two added rows share a key" });
  const defs = linesFor(c.takeoff.trade);
  if ([...c.manual.material, ...c.manual.labor].some((r) => !defs.some((l) => l.sections.includes(r.section))) || c.manual.other.some((r) => !defs.some((l) => l.key === r.line))) ctx.addIssue({ code: "custom", path: ["manual"], message: "an added row is on a section this trade does not have" });
  const orgs = c.variants.map((v) => v.organizationId);
  if (new Set(orgs).size !== orgs.length) ctx.addIssue({ code: "custom", path: ["variants"], message: "a GC has two prices" });
  const measured = c.takeoff.trade === "drywall" ? c.takeoff.walls.map((w) => w.key) : [...c.takeoff.pipes, ...c.takeoff.fixtures, ...c.takeoff.fittings].map((x) => x.key);
  if (new Set(measured).size !== measured.length) ctx.addIssue({ code: "custom", path: ["takeoff"], message: "two takeoff items share a key" });
});
export type EstimateContent = z.infer<typeof estimateContentSchema>;

export type Origin = "takeoff" | "manual";
export type Shown<T> = T & { origin: Origin; override: (Override & { /** The takeoff has moved since the person typed over it. */ stale: boolean }) | null };
export type PricedAlternate = Alternate & { delta: number | null };
export type Composed = {
  trade: Trade;
  rows: { material: Shown<Material>[]; labor: Shown<Labor>[]; other: Shown<Other>[] };
  lineDefs: BidLineDef[];
  priced: Priced;
  /** The whole price at each level, for GC variants and the introductory table. */
  byTier: Record<Tier, number>;
  carriedMargin: number;
  standardMargin: number;
  laborOnly: number;
  alternates: PricedAlternate[];
  allowances: { key: string; item: string; amount: number }[];
  /** Supplier quotes behind a priced row. */
  quotesUsed: VendorQuote[];
  quotesMissing: string[];
  staleOverrides: Override[];
  /** Changes pointing at a row the takeoff no longer has. */
  orphanOverrides: Override[];
  drywall: DrywallQuantities | null;
  plumbing: PlumbingQuantities | null;
  /** Framing + finishing sell per board, the drywall sanity check. */
  perBoard: number | null;
};

export const linesFor = (trade: Trade): BidLineDef[] => (trade === "drywall" ? DRYWALL_LINES : PLUMBING_LINES);

function settingsFor(content: EstimateContent, rates: RateSchedule, margin: number): PriceSettings {
  const trade = content.takeoff.trade;
  return { crewRate: content.crewRateOverride?.rate ?? rates.crewRate[trade], supervisionRate: rates.supervisionRate, supervisionShare: rates.supervisionShare, salesTax: rates.salesTax, contingency: rates.contingency[trade], margin };
}

const near = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) < 1e-6);

function rowsFor(content: EstimateContent, rates: RateSchedule, takeoff: Takeoff = content.takeoff) {
  const d = takeoff.trade === "drywall" ? drywallRows(takeoff, rates) : null;
  const p = takeoff.trade === "plumbing" ? plumbingRows(takeoff, rates) : null;
  const base: Rows = (d ?? p)!.rows;
  const removed = new Set(content.removed.map((r) => r.key));
  const byRow = new Map<string, Override[]>();
  for (const o of content.overrides) byRow.set(o.key, [...(byRow.get(o.key) ?? []), o]);
  const used = new Set<Override>();
  const stale: Override[] = [];
  const build = <T extends Material | Labor | Other>(taken: T[], added: T[]): Shown<T>[] => [
    ...taken.filter((r) => !removed.has(r.key)).map((r) => {
      let next = r;
      let shown: Shown<Material>["override"] = null;
      for (const o of byRow.get(r.key) ?? []) {
        if (!(o.field in r)) continue;
        used.add(o);
        const now = (r as unknown as Record<string, number | null>)[o.field];
        const moved = !near(now, o.was) && !near(now, o.value);
        if (moved) stale.push(o);
        next = { ...next, [o.field]: o.value };
        shown = { ...o, stale: moved || Boolean((shown as Shown<Material>["override"])?.stale) };
      }
      return { ...next, origin: "takeoff", override: shown } as Shown<T>;
    }),
    ...added.map((r) => ({ ...r, origin: "manual", override: null }) as Shown<T>),
  ];
  const rows = { material: build(base.material, content.manual.material as Material[]), labor: build(base.labor, content.manual.labor as Labor[]), other: build(base.other, content.manual.other as Other[]) };
  return { rows, stale, orphans: content.overrides.filter((o) => !used.has(o) && !removed.has(o.key)), drywall: d?.quantities ?? null, plumbing: p?.quantities ?? null };
}

export function compose(content: EstimateContent, rates: RateSchedule): Composed {
  const trade = content.takeoff.trade;
  const lineDefs = linesFor(trade);
  const margins = { entry: rates.margin.entry[trade], standard: rates.margin.standard[trade], preferred: rates.margin.preferred[trade] };
  const carriedMargin = content.marginOverride?.margin ?? margins[content.tier];
  const built = rowsFor(content, rates);
  const price = (rows: typeof built.rows, margin: number) => priceRows(rows, lineDefs, settingsFor(content, rates, margin));
  const priced = price(built.rows, carriedMargin);
  const alternates = content.alternates.map((a): PricedAlternate => {
    if (a.kind === "AMOUNT") return { ...a, delta: a.amount };
    if (content.takeoff.trade !== "drywall" || a.spacing === null || priced.unresolved.length) return { ...a, delta: null };
    const other = rowsFor(content, rates, withSpacing(content.takeoff, a.spacing, a.wallKeys.length ? a.wallKeys : undefined));
    return { ...a, delta: price(other.rows, carriedMargin).bid - priced.bid };
  });
  const quotes = new Map([...rates.quotes, ...content.quotes].map((x) => [x.key, x]));
  const quoteKeys = [...new Set([...built.rows.material, ...built.rows.labor, ...built.rows.other].map((r) => r.quoteKey).filter((k): k is string => Boolean(k)))];
  const framing = priced.lines.find((l) => l.key === "framing")?.sell ?? 0;
  const finishing = priced.lines.find((l) => l.key === "finishing")?.sell ?? 0;
  const boards = built.drywall ? (built.drywall.boards ?? 0) + (built.drywall.mrBoards ?? 0) : 0;
  return {
    trade, rows: built.rows, lineDefs, priced, carriedMargin, standardMargin: margins.standard,
    byTier: { entry: repriceAt(priced, margins.entry), standard: repriceAt(priced, margins.standard), preferred: repriceAt(priced, margins.preferred) },
    laborOnly: laborOnlyDeduct(priced.material, rates.materialMarkup[content.tier]),
    alternates,
    allowances: [
      ...built.rows.material.filter((r) => r.source === "ALLOW").map((r) => ({ key: r.key, item: r.item, amount: round2((r.qty ?? 0) * (r.unitCost ?? 0)) })),
      ...built.rows.other.filter((r) => r.source === "ALLOW").map((r) => ({ key: r.key, item: r.item, amount: r.amount ?? 0 })),
    ].filter((x) => x.amount > 0),
    quotesUsed: quoteKeys.map((k) => quotes.get(k)).filter((x): x is VendorQuote => Boolean(x)),
    quotesMissing: quoteKeys.filter((k) => !quotes.has(k)),
    staleOverrides: built.stale, orphanOverrides: built.orphans,
    drywall: built.drywall, plumbing: built.plumbing,
    perBoard: boards > 0 && framing + finishing > 0 ? Math.round(((framing + finishing) / boards) * 10) / 10 : null,
  };
}

/** What one GC is quoted: the estimate's own price, or their variant's level. */
export function priceForGc(content: EstimateContent, composed: Composed, organizationId: string | null): { total: number; tier: Tier; standard: number; lines: { key: string; name: string; sell: number }[] } {
  const v = organizationId ? content.variants.find((x) => x.organizationId === organizationId) : undefined;
  if (!v) return { total: composed.priced.bid, tier: content.tier, standard: composed.byTier.standard, lines: composed.priced.lines.map(({ key: k, name, sell }) => ({ key: k, name, sell })) };
  return { total: composed.byTier[v.tier], tier: v.tier, standard: composed.byTier.standard, lines: [] };
}

const id = (prefix: string, n: number) => `${prefix}${n}`;
/** A key not yet used, for a wall, pipe or added row. */
export function nextKey(prefix: string, taken: readonly string[]): string {
  let n = taken.length + 1;
  while (taken.includes(id(prefix, n))) n += 1;
  return id(prefix, n);
}

/** A new estimate: nothing measured yet. Blanks stay blank, so nothing reads as "none" until a person says so. */
export function blankTakeoff(trade: Trade): Takeoff {
  if (trade === "drywall") {
    return {
      trade, trueGauge: true, walls: [], ceilingSf: null, ceilingRef: "", mrOverExistingSf: null, mrRef: "", plywoodLf: null, plywoodRef: "", blockingLf: null, blockingRef: "", actSf: null, actRef: "", level5Sf: null, level5Ref: "", unfinishedSf: 0,
      cornerBeadLf: null, lBeadLf: null, controlJointLf: null, trimRef: "", doors: null, accessories: null, cornerGuards: null, frpSf: null, millworkHours: null, carpentryRef: "", specialtyAllowance: 0, specialtyLabel: "", carpentrySundries: 0,
      mobilizationHours: 16, pointUpHours: 20, lifts: null, liftMonths: null, smallTools: 400, deliveries: null,
    };
  }
  return { trade, pipes: [], fittings: [], trenchLf: null, trenchRef: "", insulationLf: null, insulationRef: "", fixtures: [], preconHours: 8, demoHours: null, demoMaterials: null, demoRef: "", closeoutHours: 24, sawDays: null, compactorDays: null, cameraScopes: null, jettingAllowance: null, permitAllowance: null, permitRunnerHours: 4, deliveries: 200 };
}
