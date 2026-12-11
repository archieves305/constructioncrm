import { describe, expect, it } from "vitest";
import past from "./fixtures/past-bids.json";
import { laborOnlyDeduct, priceRows, repriceAt, unassignedRows, unresolvedRows, type CostRows } from "./price";
import { round100, roundHalfEven } from "./round";

/** Rows of KNU's past bids (names removed) and of the skill's own example, with the figures its Python gave. */
type Past = { id: string; trade: string; tax: number; sup: number; rate: number; gm: number; cont: number; material: [string, number, number][]; labor: [string, number][]; lines: { sections: string[]; other: number }[]; expected: { bid: number; direct: number; material: number; gm: number; lines: [number, number][] } };

const rowsOf = (p: Past): CostRows => ({
  material: p.material.map(([section, qty, unitCost], i) => ({ key: `m${i}`, section, item: "", qty, unit: "EA", unitCost })),
  labor: p.labor.map(([section, hours], i) => ({ key: `l${i}`, section, task: "", hours })),
  other: p.lines.map((l, i) => ({ key: `o${i}`, line: `line${i}`, category: "", item: "", amount: l.other })),
});

describe("priceRows against past bids", () => {
  it.each((past as unknown as Past[]).map((p) => [p.id, p] as const))("%s", (_id, p) => {
    const got = priceRows(rowsOf(p), p.lines.map((l, i) => ({ key: `line${i}`, name: `line${i}`, sections: l.sections })), { crewRate: p.rate, supervisionRate: p.sup, supervisionShare: 0.1, salesTax: p.tax, contingency: p.cont, margin: p.gm });
    expect({ bid: got.bid, direct: got.direct, material: got.material, lines: got.lines.map((l) => [l.direct, l.sell]) }).toEqual({ bid: p.expected.bid, direct: p.expected.direct, material: p.expected.material, lines: p.expected.lines });
    expect(got.margin).toBeCloseTo(p.expected.gm, 2);
  });
});

describe("priceRows rules", () => {
  const s = { crewRate: 50, supervisionRate: 75, supervisionShare: 0.1, salesTax: 0.07, contingency: 0, margin: 0.18 };
  const line = [{ key: "a", name: "A", sections: ["X"] }];

  it("reports a blank as unresolved and prices it at nothing; a zero is an answer", () => {
    const rows: CostRows = { material: [{ key: "m1", section: "X", item: "", qty: 2, unit: "EA", unitCost: null }, { key: "m2", section: "X", item: "", qty: 0, unit: "EA", unitCost: 5 }], labor: [{ key: "l1", section: "X", task: "", hours: null }], other: [] };
    expect(unresolvedRows(rows)).toEqual(["m1", "l1"]);
    expect(priceRows(rows, line, s).direct).toBe(0);
  });

  it("refuses a row no bid line picks up, and a section on two lines", () => {
    const rows: CostRows = { material: [{ key: "m1", section: "Y", item: "", qty: 1, unit: "EA", unitCost: 1 }], labor: [], other: [{ key: "o1", line: "zz", category: "", item: "", amount: 1 }] };
    expect(unassignedRows(rows, line)).toEqual(["m1", "o1"]);
    expect(() => priceRows(rows, line, s)).toThrow(/no bid line/);
    expect(() => priceRows({ material: [], labor: [], other: [] }, [...line, { key: "b", name: "B", sections: ["X"] }], s)).toThrow(/two bid lines/);
  });

  it("rounds halves to even, as the method does", () => {
    expect([0.5, 1.5, 2.5, -0.5].map(roundHalfEven).map((n) => n + 0)).toEqual([0, 2, 2, 0]);
    expect(round100(250)).toBe(200);
    expect(round100(350)).toBe(400);
  });

  it("reprices at another margin line by line, and takes the labor-only deduct", () => {
    expect(repriceAt({ lines: [{ key: "a", name: "A", material: 0, hours: 0, other: 0, direct: 1000, sell: 1200 }] }, 0.12)).toBe(1100);
    expect(laborOnlyDeduct(10_000, 0.08)).toBe(10_600);
  });
});
