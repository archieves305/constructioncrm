import type { BidLineDef, CostRows, LaborRow, MaterialRow, OtherRow } from "./price";

/**
 * Cost rows as the estimate shows them: the pricing row plus where its number
 * came from. Keys are stable — the same wall gives the same key every time —
 * so a person's change to a row survives a new takeoff. Pure.
 */
export const SOURCES = ["PLAN", "SPEC", "QUOTE", "FERG", "ASSUME", "ALLOW"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Source, string> = { PLAN: "Plans", SPEC: "Specs", QUOTE: "Quote", FERG: "Ferguson", ASSUME: "Assumed", ALLOW: "Allowance" };

type Trace = { source: Source; ref: string; quoteKey: string | null; note: string };
export type Material = MaterialRow & Trace;
export type Labor = LaborRow & Trace;
export type Other = OtherRow & Trace;
export type Rows = CostRows & { material: Material[]; labor: Labor[]; other: Other[] };

export const emptyRows = (): Rows => ({ material: [], labor: [], other: [] });

export const DRYWALL_LINES: BidLineDef[] = [
  { key: "framing", name: "Framing & Drywall", sections: ["Mobilization", "Framing", "Insulation", "Board", "Plywood", "Fasteners", "Hang", "Cleanup"] },
  { key: "finishing", name: "Taping & Finishing", sections: ["Finish"] },
  { key: "act", name: "Acoustical Ceilings", sections: ["ACT"] },
  { key: "carpentry", name: "Carpentry Installation", sections: ["Carpentry"] },
];
export const PLUMBING_LINES: BidLineDef[] = [
  { key: "plumbing", name: "Plumbing", sections: ["Pre-con", "Demo", "Underground", "Waste", "Vent", "Water", "Insulation", "Fixtures", "Equipment", "Closeout"] },
  { key: "gas", name: "Gas Piping", sections: ["Gas"] },
];
