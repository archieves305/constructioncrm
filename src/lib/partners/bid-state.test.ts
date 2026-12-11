import { describe, expect, it } from "vitest";
import { BID_STATUSES, bidNumber, canTransition, closeRequires, latestAmount, leadStageFor, pricedScopes } from "./bid-state";

describe("bid state", () => {
  it("allows the forward moves, the backward corrections, and closing from anywhere", () => {
    expect(canTransition("INVITED", "ESTIMATING")).toBe(true);
    expect(canTransition("ESTIMATING", "SUBMITTED")).toBe(true);
    expect(canTransition("SUBMITTED", "ESTIMATING")).toBe(true); // a revision
    expect(canTransition("SHORTLISTED", "INVITED")).toBe(false);
    for (const s of BID_STATUSES) expect(canTransition(s, "CLOSED") || s === "CLOSED").toBe(true);
    expect(canTransition("CLOSED", "INVITED")).toBe(true); // reopen
    expect(canTransition("CLOSED", "SUBMITTED")).toBe(false);
    expect(canTransition("TRACKING", "TRACKING")).toBe(true);
  });
  it("closing needs a reason for a loss and an amount for an award", () => {
    expect(closeRequires("LOST")).toEqual({ lossReason: true, awardedAmount: false });
    expect(closeRequires("AWARDED")).toEqual({ lossReason: false, awardedAmount: true });
    expect(closeRequires("CANCELLED")).toEqual({ lossReason: false, awardedAmount: false });
  });
  it("mirrors only Won and Lost onto the lead", () => {
    expect(leadStageFor("AWARDED")).toBe("won");
    expect(leadStageFor("LOST")).toBe("lost");
    expect(leadStageFor("NO_BID")).toBe("lost");
    expect(leadStageFor("REBID")).toBe("open");
    expect(leadStageFor(null)).toBe("open");
  });
  it("numbers and amounts", () => {
    expect(bidNumber(7)).toBe("BID-00007");
  });
});

describe("latestAmount", () => {
  const q = (scopeId: string, quotedAmount: number | null = null) => ({ scopeId, quotedAmount });
  const s = (version: number, amount: number, ...scopeIds: string[]) => ({ version, amount, scopeIds });

  it("is nothing before a price goes out, and the newest price on a bid without scopes", () => {
    expect(latestAmount([], [q("d")])).toBeNull();
    expect(latestAmount([s(1, 100), s(2, 90)], [])).toBe(90);
  });
  it("adds up trades sent separately, and counts a proposal recorded twice once", () => {
    const scopes = [q("demo"), q("dry"), q("plb"), q("repair")];
    expect(latestAmount([s(1, 26_200, "demo"), s(2, 26_200, "demo"), s(3, 61_300, "dry"), s(4, 19_100, "plb")], scopes)).toBe(106_600);
    expect(latestAmount([s(1, 72_500, "plb"), s(2, 38_100, "dry")], [q("dry"), q("plb")])).toBe(110_600);
  });
  it("lets a revision replace only its own trade", () => {
    expect(latestAmount([s(1, 108_000, "dry"), s(2, 61_500, "plb"), s(3, 105_600, "dry")], [q("dry"), q("plb")])).toBe(167_100);
    expect(latestAmount([s(1, 108_000, "dry"), s(2, 61_500, "plb"), s(3, 160_000, "dry", "plb")], [q("dry"), q("plb")])).toBe(160_000);
  });
  it("counts what is left of a combined price at its own quote, or leaves it out", () => {
    const subs = [s(1, 165_000, "dry", "plb"), s(2, 105_600, "dry")];
    expect(latestAmount(subs, [q("dry", 105_600), q("plb", 61_500)])).toBe(167_100);
    expect(latestAmount(subs, [q("dry", 105_600), q("plb")])).toBe(105_600);
  });
  it("reads a submission without recorded scopes as the whole bid", () => {
    expect(latestAmount([s(1, 120_000), s(2, 118_000)], [q("dry"), q("plb")])).toBe(118_000);
    expect(latestAmount([s(1, 61_500, "plb"), s(2, 160_000)], [q("dry"), q("plb")])).toBe(160_000);
  });
});

describe("pricedScopes", () => {
  const scopes = [{ scopeId: "demo" }, { scopeId: "dry" }, { scopeId: "repair" }];
  it("names only the trades a price went out for", () => {
    expect(pricedScopes([{ scopeIds: ["dry"] }, { scopeIds: ["demo"] }], scopes).map((s) => s.scopeId)).toEqual(["demo", "dry"]);
    expect(pricedScopes([{ scopeIds: ["dry"] }, { scopeIds: [] }], scopes)).toHaveLength(3);
  });
});
