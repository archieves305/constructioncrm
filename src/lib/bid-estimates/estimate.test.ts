import { describe, expect, it } from "vitest";
import { blankTakeoff, compose, estimateContentSchema, nextKey, priceForGc, type EstimateContent } from "./content";
import { DEFAULT_RATES } from "./engine/default-rates";
import { SKILL_DRYWALL, SKILL_PLUMBING } from "./engine/fixtures/skill-example";
import type { Takeoff } from "./engine/takeoff-schema";
import { DEFAULT_POLICY, releaseDecision, reviewEstimate, type ApprovalPolicy, type ReviewFacts } from "./policy";
import { amountInWords, buildProposal, proposalText, type ProposalContext } from "./proposal-doc";
import { defaultWording } from "./wording";

const RATES = DEFAULT_RATES;
const make = (takeoff: Takeoff = SKILL_DRYWALL, patch: Partial<EstimateContent> = {}): EstimateContent => {
  const base: EstimateContent = {
    takeoff, tier: "standard", marginOverride: null, crewRateOverride: null, buildingType: "retail",
    conditions: { publicWork: false, prevailingWage: false, bondRequired: false },
    manual: { material: [], labor: [], other: [] }, overrides: [], removed: [], quotes: [], alternates: [], variants: [],
    wording: { documents: "", intro: "", scope: [], inclusions: [], exclusions: [], clarifications: [], unitPrices: [], payments: [], validityDays: 30 },
    ...patch,
  };
  return { ...base, wording: patch.wording ?? defaultWording(base, compose(base, RATES), RATES, ["Set A, 11/01/2026"]) };
};
const FACTS: ReviewFacts = { today: "2026-12-01", bidDue: "2026-12-09", documents: [], openQuestions: [], invitationPrevailingWage: false };
const LIVE: ApprovalPolicy = { ...DEFAULT_POLICY, approverUserId: "richard", pilot: { drywall: false, plumbing: false } };
const review = (c: EstimateContent, facts: Partial<ReviewFacts> = {}, policy = LIVE) => reviewEstimate(c, compose(c, RATES), policy, { ...FACTS, ...facts });
const codes = (r: ReturnType<typeof review>) => r.blockers.map((b) => b.code);

describe("compose", () => {
  it("prices the takeoff, a typed change and an added row together", () => {
    const c = make(SKILL_PLUMBING, { overrides: [{ key: "pipe:UNDERGROUND", field: "hours", value: 30, was: 29, reason: "Two crews, tight access" }] });
    expect(estimateContentSchema.safeParse(c).success).toBe(true);
    expect(compose(c, RATES).priced.bid).toBe(61_500);
    const more = { ...c, manual: { ...c.manual, other: [{ key: "x1", line: "plumbing", category: "Bonds", item: "Performance bond", amount: 1000, source: "QUOTE" as const, ref: "", quoteKey: null, note: "" }] } };
    expect(compose(more, RATES).priced.direct).toBe(50_450 + 1_050); // with the 5% plumbing carries
  });

  it("keeps a typed number when the takeoff moves, and says so", () => {
    const typed = { key: "wall:t1:studs", field: "qty" as const, value: 300, was: 262, reason: "Counted on site" };
    const c = make(SKILL_DRYWALL, { overrides: [typed] });
    expect(compose(c, RATES).staleOverrides).toEqual([]);
    const moved = { ...c, takeoff: { ...SKILL_DRYWALL, walls: SKILL_DRYWALL.walls.map((w) => (w.key === "t1" ? { ...w, lf: 265 } : w)) } };
    const got = compose(moved, RATES);
    expect(got.staleOverrides).toEqual([typed]);
    expect(got.rows.material.find((r) => r.key === "wall:t1:studs")).toMatchObject({ qty: 300, override: { stale: true } });
    expect(codes(review(moved))).toContain("stale_changes");
  });

  it("a change to a wall that was deleted is reported, not dropped", () => {
    const c = make({ ...SKILL_DRYWALL, walls: SKILL_DRYWALL.walls.slice(1) }, { overrides: [{ key: "wall:t1:studs", field: "qty", value: 1, was: 2, reason: "test" }] });
    expect(codes(review(c))).toContain("lost_changes");
  });

  it("prices 24\" studs as a separate alternate and leaves the base bid alone", () => {
    const c = make({ ...SKILL_DRYWALL, walls: SKILL_DRYWALL.walls.map((w) => (w.key === "t1" ? { ...w, lf: 265 } : w)) }, { alternates: [{ key: "a1", title: "24\" stud spacing", text: "", kind: "SPACING", spacing: 24, wallKeys: [], amount: null, designAccepted: false, gcAccepted: false }] });
    const got = compose(c, RATES);
    expect(got.priced.bid).toBe(111_300);
    // The skill says −2,500. Its 3-5/8" track carries the stud price; ours is
    // $29 of sell lower, which crosses one $100 rounding step at 24".
    expect(got.alternates[0].delta).toBe(-2_600);
  });

  it("gives one GC another price level without touching the base", () => {
    const c = make(SKILL_DRYWALL, { variants: [{ organizationId: "gc1", name: "New GC", tier: "entry" }] });
    const got = compose(c, RATES);
    expect(priceForGc(c, got, null).total).toBe(108_000);
    expect(priceForGc(c, got, "gc1")).toMatchObject({ total: got.byTier.entry, tier: "entry", standard: 108_000 });
    expect(got.byTier.entry).toBeLessThan(108_000);
  });

  it("refuses two rows with one key and a row on a section the trade does not have", () => {
    const row = { key: "x", section: "Framing", item: "a", qty: 1, unit: "EA", unitCost: 1, source: "ASSUME" as const, ref: "", quoteKey: null, note: "" };
    const check = (material: (typeof row)[]) => estimateContentSchema.safeParse({ ...make(), manual: { material, labor: [], other: [] } }).success;
    expect(check([row])).toBe(true);
    expect(check([row, row])).toBe(false);
    expect(check([{ ...row, section: "Water" }])).toBe(false);
    expect(nextKey("w", ["w1", "w2"])).toBe("w3");
    expect(nextKey("w", ["w2"])).toBe("w3");
  });
});

describe("what stops an estimate", () => {
  it("nothing, when a routine bid is complete", () => {
    expect(review(make())).toMatchObject({ blockers: [], approverReasons: [] });
  });

  it("a new estimate is full of questions, not zeros", () => {
    const c = make(blankTakeoff("drywall"), { conditions: { publicWork: null, prevailingWage: null, bondRequired: null } });
    expect(codes(review(c))).toEqual(expect.arrayContaining(["unresolved", "conditions"]));
    const p = make(blankTakeoff("plumbing"));
    expect(codes(review(p))).toContain("unresolved");
  });

  it("an addendum nobody answered, a blank in the words, a schedule that is not 100%", () => {
    const c = make();
    expect(codes(review(c, { documents: [{ id: "d", label: "Addendum 2", answered: false }] }))).toEqual(["documents"]);
    const basis = { documents: [{ id: "d", label: "Addendum #1", answered: true, basis: true }] };
    const naming = (documents: string) => codes(review({ ...c, wording: { ...c.wording, documents } }, basis));
    expect(naming("Permit set dated 11/1/2026")).toEqual(["basis"]);
    expect(naming("Permit set; Addendum 10")).toEqual(["basis"]);
    expect(naming("Permit set; addendum 1 dated 12/9/2026")).toEqual([]);
    expect(codes(review({ ...c, wording: { ...c.wording, intro: "Due [bid due date]" } }))).toEqual(["placeholders"]);
    expect(codes(review({ ...c, wording: { ...c.wording, payments: c.wording.payments.slice(1) } }))).toEqual(["payments"]);
    expect(codes(review({ ...c, wording: { ...c.wording, inclusions: ["Includes 18% markup"] } }))).toEqual(["internal_words"]);
  });

  it("an expired quote blocks, and only the approver may pass it", () => {
    const r = review(make(), { today: "2026-12-12", bidDue: null });
    expect(r.blockers).toEqual([expect.objectContaining({ code: "quote_expired", overridable: true })]);
    expect(releaseDecision(r, "pm", LIVE)).toMatchObject({ may: false });
    expect(releaseDecision(r, "richard", LIVE)).toMatchObject({ may: true, mustPass: [{ code: "quote_expired" }] });
  });

  it("set wages need a crew rate, and a bond needs a cost", () => {
    expect(codes(review(make(SKILL_DRYWALL, { conditions: { publicWork: false, prevailingWage: true, bondRequired: true } })))).toEqual(["wages", "bond"]);
  });
});

describe("who releases it (Richard, 2026-12-10)", () => {
  const why = (c: EstimateContent, policy = LIVE, facts = {}) => review(c, facts, policy).approverReasons;
  const pm = (c: EstimateContent, policy = LIVE) => releaseDecision(review(c, {}, policy), "pm", policy).may;

  it("the PM releases a routine bid after the pilot, never during it", () => {
    expect(pm(make())).toBe(true);
    expect(pm(make(), { ...LIVE, pilot: { drywall: true, plumbing: false } })).toBe(false);
  });
  it("over the trade's limit goes to the approver", () => {
    const c = make(SKILL_DRYWALL, { manual: { material: [], labor: [], other: [{ key: "x", line: "framing", category: "Equipment", item: "Crane", amount: 40_000, source: "QUOTE", ref: "", quoteKey: null, note: "" }] } });
    expect(why(c)[0]).toMatch(/over the \$150,000 drywall limit/);
    expect(pm(c)).toBe(false);
  });
  it("public work, set wages, introductory pricing and one-off margins always do", () => {
    expect(why(make(SKILL_DRYWALL, { conditions: { publicWork: true, prevailingWage: false, bondRequired: false } }))).toContain("Public work");
    expect(why(make(), LIVE, { invitationPrevailingWage: true })).toContain("Set wages");
    expect(why(make(SKILL_DRYWALL, { tier: "entry" }))).toContain("Introductory pricing");
    expect(why(make(SKILL_DRYWALL, { variants: [{ organizationId: "g", name: "G", tier: "entry" }] }))).toContain("Introductory pricing");
    expect(why(make(SKILL_DRYWALL, { marginOverride: { margin: 0.14, reason: "Large repeat job" } }))[0]).toMatch(/one-off margin/);
  });
  it("an allowance over $2,500 does", () => {
    const c = make({ ...SKILL_DRYWALL, specialtyAllowance: 2_000 });
    expect(why(c).some((r) => /allowance over/i.test(r))).toBe(true);
  });
  it("with no approver set nobody passes a blocked estimate", () => {
    const none = { ...LIVE, approverUserId: null, pilot: { drywall: true, plumbing: true } };
    expect(releaseDecision(review(make(), {}, none), "richard", none).may).toBe(false);
  });
});

describe("the proposal", () => {
  const ctx: ProposalContext = { number: "BP-00001-D1", dateLabel: "December 1, 2026", bidDueLabel: "December 9, 2026", project: { name: "Test Store", address: "1 Main St, Miami, FL" }, packageLabel: "Base bid", audience: null };
  const build = (c: EstimateContent, x = ctx) => buildProposal(c, compose(c, RATES), x);

  it("adds up: the lines, the payments and the words", () => {
    const d = build(make());
    const num = (s: string) => Number(s.replace(/[^\d.]/g, ""));
    expect(d.total).toBe("$108,000.00");
    expect(d.breakdown.slice(0, -1).reduce((s, l) => s + num(l.amount), 0)).toBe(108_000);
    expect(d.payments.reduce((s, p) => s + num(p.amount), 0)).toBe(108_000);
    expect(d.totalWords).toBe("One Hundred Eight Thousand Dollars and No/100");
    expect(amountInWords(1_112_519)).toBe("One Million One Hundred Twelve Thousand Five Hundred Nineteen Dollars and No/100");
  });

  it.each([["drywall", SKILL_DRYWALL], ["plumbing", SKILL_PLUMBING]] as const)("%s: no blank, cost, margin or crew rate reaches the GC", (_t, takeoff) => {
    const c = make(takeoff);
    const got = compose(c, RATES);
    const text = proposalText(buildProposal(c, got, ctx));
    expect(text).not.toMatch(/\[(plan|quantity|height)/);
    for (const secret of [got.priced.direct, got.priced.profit, got.priced.material].map((n) => n.toLocaleString("en-US"))) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/margin|markup|contingency|profit|Gator|Ferguson|57\.5/i);
  });

  it("introductory pricing shows the standard price and the discount", () => {
    const d = build(make(SKILL_DRYWALL, { tier: "entry" }));
    expect(d.introductory).toMatchObject({ standard: "$108,000.00", net: d.total });
    expect(build(make()).introductory).toBeNull();
  });

  it("a GC's own price names that GC and nobody else", () => {
    const c = make(SKILL_DRYWALL, { variants: [{ organizationId: "g", name: "ABC Builders", tier: "preferred" }] });
    const d = build(c, { ...ctx, audience: { organizationId: "g", name: "ABC Builders", attention: "Pat Lee" } });
    expect(d.to).toEqual(["ABC Builders", "Attn: Pat Lee"]);
    expect(d.intro).not.toContain("all general contractors");
    expect(d.total).not.toBe("$108,000.00");
  });

  it("an alternate says what it deducts and that the designer has not accepted it", () => {
    const d = build(make(SKILL_DRYWALL, { alternates: [{ key: "a", title: "24\" studs", text: "Studs at 24\" on center", kind: "SPACING", spacing: 24, wallKeys: [], amount: null, designAccepted: false, gcAccepted: false }] }));
    expect(d.alternates[0].text).toBe("Studs at 24\" on center. Deduct $2,400.00. Subject to the designer's acceptance.");
  });
});
