import { describe, expect, it } from "vitest";
import { drywallRows, withSpacing } from "./drywall";
import { SKILL_DRYWALL, SKILL_PLUMBING } from "./fixtures/skill-example";
import { plumbingRows } from "./plumbing";
import { priceRows, type PriceSettings } from "./price";
import { DEFAULT_RATES } from "./default-rates";
import { rateScheduleSchema, type Trade } from "./rates";
import { DRYWALL_LINES, PLUMBING_LINES, type Rows } from "./rows";
import { drywallTakeoffSchema, plumbingTakeoffSchema } from "./takeoff-schema";

const R = DEFAULT_RATES;
const settings = (t: Trade): PriceSettings => ({ crewRate: R.crewRate[t], supervisionRate: R.supervisionRate, supervisionShare: R.supervisionShare, salesTax: R.salesTax, contingency: R.contingency[t], margin: R.margin.standard[t] });
const bidD = (rows: Rows) => priceRows(rows, DRYWALL_LINES, settings("drywall"));
const row = (rows: Rows, key: string) => rows.material.find((r) => r.key === key)!;

describe("rates", () => {
  it("version 1 is valid, and a price must point at a quote on the list", () => {
    expect(rateScheduleSchema.safeParse(R).success).toBe(true);
    expect(rateScheduleSchema.safeParse({ ...R, prices: [{ ...R.prices[0], quoteKey: "nope" }] }).success).toBe(false);
    expect(rateScheduleSchema.safeParse({ ...R, prices: [R.prices[0], R.prices[0]] }).success).toBe(false);
  });
});

describe("drywall takeoff", () => {
  const { rows, quantities } = drywallRows(SKILL_DRYWALL, R);

  it("is the skill's $108,000 example, with the track price corrected", () => {
    expect(drywallTakeoffSchema.safeParse(SKILL_DRYWALL).success).toBe(true);
    const got = bidD(rows);
    expect(got.bid).toBe(108_000);
    expect(got.unresolved).toEqual([]);
    // 38 pieces of 3-5/8" track at $4.88, not the stud's $5.47; then 7% tax.
    expect(row(rows, "track:362")).toMatchObject({ qty: 38, unitCost: 4.88 });
    expect(got.direct).toBe(88_556 - Math.round(38 * (5.47 - 4.88) * 1.07));
    expect(got.lines.map((l) => [l.key, l.sell])).toEqual([["framing", expect.any(Number)], ["finishing", expect.any(Number)], ["act", expect.any(Number)], ["carpentry", expect.any(Number)]]);
    expect(quantities).toMatchObject({ mrBoards: 33, plywood: 42 });
  });

  it("24\" spacing moves stud counts and nothing else", () => {
    const wide = drywallRows(withSpacing(SKILL_DRYWALL, 24), R).rows;
    const changed = rows.material.filter((r) => row(wide, r.key).qty !== r.qty).map((r) => r.key);
    expect(changed).toEqual(["wall:t1:studs", "wall:t2:studs", "wall:f1:studs", "wall:h1:studs"]);
    expect(wide.labor.map((l) => l.hours)).toEqual(rows.labor.map((l) => l.hours));
    expect(bidD(wide).bid).toBe(105_600);
    const one = drywallRows(withSpacing(SKILL_DRYWALL, 24, ["t1"]), R).rows;
    expect(rows.material.filter((r) => row(one, r.key).qty !== r.qty).map((r) => r.key)).toEqual(["wall:t1:studs"]);
  });

  it("20 LF more of the full-height wall gives the skill's $111,300", () => {
    const more = { ...SKILL_DRYWALL, walls: SKILL_DRYWALL.walls.map((w) => (w.key === "t1" ? { ...w, lf: 265 } : w)) };
    expect(bidD(drywallRows(more, R).rows).bid).toBe(111_300);
  });

  it("a second layer doubles the board and its hanging, not the finishing", () => {
    const double = drywallRows({ ...SKILL_DRYWALL, walls: [{ ...SKILL_DRYWALL.walls[0], layers: 2 }] }, R);
    const single = drywallRows({ ...SKILL_DRYWALL, walls: [SKILL_DRYWALL.walls[0]] }, R);
    const hang = (x: typeof double) => x.rows.labor.find((l) => l.key === "hang:walls")!.hours!;
    expect(hang(double) / hang(single)).toBeCloseTo(2, 1);
    expect(double.quantities.finishSf).toBe(single.quantities.finishSf);
    expect(double.quantities.boards!).toBeGreaterThan(single.quantities.boards! * 1.8);
  });

  it("a wall with no length leaves its rows and the board count unresolved", () => {
    const blank = drywallRows({ ...SKILL_DRYWALL, walls: [{ ...SKILL_DRYWALL.walls[0], lf: null }] }, R).rows;
    expect(bidD(blank).unresolved).toEqual(expect.arrayContaining(["wall:t1:studs", "wall:t1:frame", "board:x", "hang:walls"]));
  });

  it("equivalent-gauge studs drop the true-gauge premium", () => {
    expect(row(drywallRows({ ...SKILL_DRYWALL, trueGauge: false }, R).rows, "wall:t2:studs").unitCost).toBe(5.47);
    expect(row(rows, "wall:t2:studs").unitCost).toBe(6.29);
  });

  it("an empty job has no rows to price", () => {
    const none = { ...SKILL_DRYWALL, walls: [], ceilingSf: 0, mrOverExistingSf: 0, plywoodLf: 0, blockingLf: 0, actSf: 0, level5Sf: 0, unfinishedSf: 0, cornerBeadLf: 0, lBeadLf: 0, controlJointLf: 0, doors: 0, accessories: 0, cornerGuards: 0, frpSf: 0, millworkHours: 0, specialtyAllowance: 0, carpentrySundries: 0, mobilizationHours: 0, pointUpHours: 0, lifts: 0, liftMonths: 0, smallTools: 0, deliveries: 0 };
    expect(bidD(drywallRows(none, R).rows).bid).toBe(0);
  });
});

describe("plumbing takeoff", () => {
  it("is the skill's $61,500 example once its hand-typed 30 hours of underground pipe are entered", () => {
    expect(plumbingTakeoffSchema.safeParse(SKILL_PLUMBING).success).toBe(true);
    const { rows, quantities } = plumbingRows(SKILL_PLUMBING, R);
    expect(rows.labor.find((l) => l.key === "pipe:UNDERGROUND")!.hours).toBe(29); // 145 LF × 0.2
    const typed = { ...rows, labor: rows.labor.map((l) => (l.key === "pipe:UNDERGROUND" ? { ...l, hours: 30 } : l)) };
    const got = priceRows(typed, PLUMBING_LINES, settings("plumbing"));
    expect({ bid: got.bid, direct: got.direct }).toEqual({ bid: 61_500, direct: 50_450 });
    expect(quantities).toEqual({ fixtures: 12, undergroundLf: 145, aboveGroundLf: 400 });
  });

  it("keeps underground and above-ground pipe apart, and a fixture with no price unresolved", () => {
    const t = { ...SKILL_PLUMBING, fixtures: [{ ...SKILL_PLUMBING.fixtures[0], unitCost: null }] };
    const { rows } = plumbingRows(t, R);
    expect(new Set(rows.material.filter((r) => r.key.startsWith("pipe:")).map((r) => r.section))).toEqual(new Set(["Underground", "Vent", "Water"]));
    expect(priceRows(rows, PLUMBING_LINES, settings("plumbing")).unresolved).toEqual(["fixture:wc1"]);
  });
});
