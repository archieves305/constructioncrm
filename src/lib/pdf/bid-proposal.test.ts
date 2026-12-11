import { describe, expect, it } from "vitest";
import { docxToText } from "@/lib/bids/docx-text";
import { defaultWording } from "@/lib/bid-estimates/wording";
import { blankTakeoff, compose, estimateContentSchema } from "@/lib/bid-estimates/content";
import { DEFAULT_RATES } from "@/lib/bid-estimates/engine/default-rates";
import { SKILL_DRYWALL } from "@/lib/bid-estimates/engine/fixtures/skill-example";
import { INTERNAL_WORDS } from "@/lib/bid-estimates/policy";
import { buildProposal, proposalText } from "@/lib/bid-estimates/proposal-doc";
import { renderBidProposalDocx } from "@/lib/bid-estimates/proposal-docx";
import { renderBidProposalPdf } from "./bid-proposal";

const start = { takeoff: SKILL_DRYWALL, tier: "entry" as const, marginOverride: null, crewRateOverride: null, buildingType: "retail" as const, conditions: { publicWork: false, prevailingWage: false, bondRequired: false }, manual: { material: [], labor: [], other: [] }, overrides: [], removed: [], quotes: [], alternates: [], variants: [], wording: { documents: "", intro: "", scope: [], inclusions: [], exclusions: [], clarifications: [], unitPrices: [], payments: [], validityDays: 30 } };
const content = (() => {
  const c = estimateContentSchema.parse(start);
  return { ...c, wording: defaultWording(c, compose(c, DEFAULT_RATES), DEFAULT_RATES, ["Permit set dated 11/1/2026"]) };
})();
const doc = buildProposal(content, compose(content, DEFAULT_RATES), { number: "BP-00009-D1", dateLabel: "December 10, 2026", bidDueLabel: "December 20, 2026", project: { name: "Test Store", address: "1 Main St, Boca Raton, FL 33432" }, packageLabel: "Base bid", audience: null });

describe("the proposal files", () => {
  it("the Word file carries everything the proposal says, and nothing about our cost", async () => {
    const { text } = docxToText(await renderBidProposalDocx(doc));
    const flat = (t: string) => t.replace(/\s+/g, " ");
    for (const t of [doc.total, doc.totalWords, ...doc.to, ...doc.project, ...doc.inclusions, ...doc.exclusions, ...doc.scope.map((x) => x.text), ...doc.payments.map((p) => p.amount), doc.terms, doc.introductory!.standard]) expect(flat(text)).toContain(flat(t));
    expect(text).not.toMatch(INTERNAL_WORDS);
    expect(proposalText(doc)).not.toMatch(INTERNAL_WORDS);
  });

  it("the PDF is written", async () => {
    const pdf = await renderBidProposalPdf(doc);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("a blank takeoff still composes", () => {
    expect(compose({ ...content, takeoff: blankTakeoff("drywall") }, DEFAULT_RATES).priced.unresolved.length).toBeGreaterThan(0);
  });
});
