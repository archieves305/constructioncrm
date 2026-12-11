import { describe, expect, it } from "vitest";
import { awardSource, quotedForAward } from "./award-source";

const DRY = "dry";
const PLB = "plb";
const both = [DRY, PLB];
const drywall = { id: "s1", version: 1, amount: 108_000, scopeIds: [DRY], cost: 88_556 };
const plumbing = { id: "s2", version: 2, amount: 61_500, scopeIds: [PLB], cost: 50_450 };

describe("awardSource", () => {
  it("takes the drywall proposal for a drywall award, though plumbing went out later", () => {
    const r = awardSource([drywall, plumbing], [DRY], both);
    expect(r.picks.map((p) => p.id)).toEqual(["s1"]);
    expect(r).toMatchObject({ exact: true, cost: 88_556 });
  });

  it("adds the two proposals up when both trades are awarded together", () => {
    const r = awardSource([drywall, plumbing], both, both);
    expect(r.picks.map((p) => p.id)).toEqual(["s2", "s1"]);
    expect(r).toMatchObject({ exact: true, cost: 139_006 });
  });

  it("takes the newest revision of the awarded trade", () => {
    const revised = { ...drywall, id: "s3", version: 3, cost: 86_589 };
    expect(awardSource([drywall, plumbing, revised], [DRY], both)).toMatchObject({ picks: [{ id: "s3" }], cost: 86_589 });
  });

  it("never puts a two-trade cost on a one-trade award", () => {
    const bundle = { id: "s1", version: 1, amount: 165_000, scopeIds: both, cost: 139_006 };
    const r = awardSource([bundle], [DRY], both);
    expect(r.picks.map((p) => p.id)).toEqual(["s1"]);
    expect(r).toMatchObject({ exact: false, cost: null });
    expect(awardSource([bundle], both, both)).toMatchObject({ exact: true, cost: 139_006 });
  });

  it("does not count a scope twice when a bundle was later revised for one trade", () => {
    const bundle = { id: "s1", version: 1, amount: 165_000, scopeIds: both, cost: 139_006 };
    const revised = { ...drywall, id: "s2", version: 2 };
    expect(awardSource([bundle, revised], both, both)).toMatchObject({ exact: false, cost: null });
  });

  it("gives no cost when one part has none, and none for a scope nobody priced", () => {
    expect(awardSource([drywall, { ...plumbing, cost: null }], both, both)).toMatchObject({ exact: true, cost: null });
    expect(awardSource([drywall], both, both)).toMatchObject({ exact: false, cost: null });
    expect(awardSource([], [DRY], both)).toEqual({ picks: [], exact: false, cost: null });
  });

  it("reads a submission without recorded scopes as covering the whole bid", () => {
    const old = { id: "s1", version: 1, amount: 108_000, scopeIds: [], cost: 88_556 };
    expect(awardSource([old], [DRY], [DRY])).toMatchObject({ exact: true, cost: 88_556 });
    expect(awardSource([old], [DRY], both)).toMatchObject({ exact: false, cost: null });
  });
});

describe("quotedForAward", () => {
  const scopes = [{ scopeId: DRY, quotedAmount: 108_000 }, { scopeId: PLB, quotedAmount: 61_500 }];
  it("offers the awarded trade's price, not the last one sent", () => {
    expect(quotedForAward([drywall, plumbing], scopes, [DRY])).toBe(108_000);
    expect(quotedForAward([drywall, plumbing], scopes, both)).toBe(169_500);
  });
  it("falls back to the per-scope quotes, and to nothing when they are missing", () => {
    const bundle = { id: "s1", version: 1, amount: 165_000, scopeIds: both, cost: null };
    expect(quotedForAward([bundle], scopes, [PLB])).toBe(61_500);
    expect(quotedForAward([bundle], [{ scopeId: DRY, quotedAmount: null }, scopes[1]!], [DRY])).toBeNull();
    expect(quotedForAward([], scopes, [])).toBeNull();
  });
});
