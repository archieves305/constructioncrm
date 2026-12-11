import { round100, round2, roundHalfEven } from "./round";

/**
 * The official estimating math. Rows in, bid out:
 *
 *   material = Σ qty × unit cost, plus sales tax
 *   labor    = Σ hours × (crew rate + supervision share × supervision rate)
 *   direct   = (material + labor + other) × (1 + contingency)
 *   sell     = direct ÷ (1 − margin), rounded to $100, per line of the bid
 *   bid      = Σ lines
 *
 * The total is the sum of the rounded lines, so a proposal's breakdown always
 * adds up. A row with no quantity, price or hours is UNRESOLVED: it adds
 * nothing and stops the estimate from being approved. Pure and client-safe;
 * checked against the planhub-bid skill and 50 past bids (price.test.ts).
 */
export type MaterialRow = { key: string; section: string; item: string; qty: number | null; unit: string; unitCost: number | null };
export type LaborRow = { key: string; section: string; task: string; hours: number | null };
export type OtherRow = { key: string; line: string; category: string; item: string; amount: number | null };
export type BidLineDef = { key: string; name: string; sections: string[] };
export type CostRows = { material: readonly MaterialRow[]; labor: readonly LaborRow[]; other: readonly OtherRow[] };

export type PriceSettings = {
  crewRate: number;
  supervisionRate: number;
  supervisionShare: number;
  salesTax: number;
  contingency: number;
  margin: number;
};

export type PricedLine = { key: string; name: string; material: number; hours: number; other: number; direct: number; sell: number };
export type Priced = {
  lines: PricedLine[];
  bid: number;
  direct: number;
  profit: number;
  /** Profit over the bid, 0–1. */
  margin: number;
  hours: number;
  material: number;
  other: number;
  unresolved: string[];
};

const sum = (xs: readonly number[]) => xs.reduce((t, x) => t + x, 0);
const known = (n: number | null): n is number => n !== null && Number.isFinite(n);

/** Rows that cannot be priced yet, by key. A zero is an answer; a blank is not. */
export function unresolvedRows(rows: CostRows): string[] {
  return [
    ...rows.material.filter((r) => !known(r.qty) || !known(r.unitCost)).map((r) => r.key),
    ...rows.labor.filter((r) => !known(r.hours)).map((r) => r.key),
    ...rows.other.filter((r) => !known(r.amount)).map((r) => r.key),
  ];
}

/** Rows no line of the bid picks up — they would vanish from the price. */
export function unassignedRows(rows: CostRows, lines: readonly BidLineDef[]): string[] {
  const sections = new Set(lines.flatMap((l) => l.sections));
  const keys = new Set(lines.map((l) => l.key));
  return [...rows.material, ...rows.labor].filter((r) => !sections.has(r.section)).map((r) => r.key).concat(rows.other.filter((r) => !keys.has(r.line)).map((r) => r.key));
}

export function priceRows(rows: CostRows, lineDefs: readonly BidLineDef[], s: PriceSettings): Priced {
  const stray = unassignedRows(rows, lineDefs);
  if (stray.length) throw new Error(`Rows on no bid line: ${stray.slice(0, 5).join(", ")}`);
  const taken = new Set<string>();
  for (const l of lineDefs) for (const x of l.sections) {
    if (taken.has(x)) throw new Error(`Section "${x}" is on two bid lines`);
    taken.add(x);
  }
  const crew = s.crewRate + s.supervisionShare * s.supervisionRate;
  const lines: PricedLine[] = [];
  for (const def of lineDefs) {
    const mat = rows.material.filter((r) => def.sections.includes(r.section));
    const lab = rows.labor.filter((r) => def.sections.includes(r.section));
    const oth = rows.other.filter((r) => r.line === def.key);
    if (mat.length + lab.length + oth.length === 0) continue;
    const material = sum(mat.map((r) => (r.qty ?? 0) * (r.unitCost ?? 0))) * (1 + s.salesTax);
    const hours = sum(lab.map((r) => r.hours ?? 0));
    const other = sum(oth.map((r) => r.amount ?? 0));
    const direct = (material + hours * crew + other) * (1 + s.contingency);
    lines.push({ key: def.key, name: def.name, material: roundHalfEven(material), hours: round2(hours), other: round2(other), direct: roundHalfEven(direct), sell: round100(direct / (1 - s.margin)) });
  }
  const bid = sum(lines.map((l) => l.sell));
  const direct = sum(lines.map((l) => l.direct));
  return {
    lines,
    bid,
    direct,
    profit: bid - direct,
    margin: bid ? Number(((bid - direct) / bid).toFixed(3)) : 0,
    hours: round2(sum(rows.labor.map((r) => r.hours ?? 0))),
    material: roundHalfEven(sum(rows.material.map((r) => (r.qty ?? 0) * (r.unitCost ?? 0))) * (1 + s.salesTax)),
    other: round2(sum(rows.other.map((r) => r.amount ?? 0))),
    unresolved: unresolvedRows(rows),
  };
}

/** The same estimate at another margin, line by line (the way the bid itself is rounded). */
export function repriceAt(priced: Pick<Priced, "lines">, margin: number): number {
  return sum(priced.lines.map((l) => round100(l.direct / (1 - margin))));
}

/** Deduct when the GC furnishes the material: the taxed material at its internal markup, less 2% kept for handling. */
export function laborOnlyDeduct(material: number, materialMarkup: number): number {
  return round100(material * (1 + materialMarkup - 0.02));
}
