import { z } from "zod";
import { addDayKeys, type DayKey } from "@/lib/time/zone";
import type { Composed, EstimateContent } from "./content";
import { TRADE_LABEL } from "./engine/rates";

/**
 * Who may release a proposal, and what must be settled first.
 *
 * Limits are Richard's rulings of 2026-12-10, kept in versions
 * (BidEstimatingVersion, kind POLICY): during the pilot every bid goes to the
 * approver; after it the PM releases routine bids inside the limits. Public
 * work, set wages and introductory pricing always go to the approver. Pure
 * and client-safe.
 */
const perTrade = <T extends z.ZodTypeAny>(v: T) => z.object({ drywall: v, plumbing: v });
export const policySchema = z.object({
  /** The one person who approves what the PM may not release. */
  approverUserId: z.string().min(1).nullable(),
  /** True = the approver releases every bid of the trade. */
  pilot: perTrade(z.boolean()),
  releaseLimit: perTrade(z.number().min(0).max(10_000_000)),
  allowanceEach: z.number().min(0).max(1_000_000),
  /** All allowances together, as a share of direct cost. */
  allowanceShare: z.number().min(0).max(1),
  staleQuoteDays: z.number().int().min(1).max(1000),
});
export type ApprovalPolicy = z.infer<typeof policySchema>;

export const DEFAULT_POLICY: ApprovalPolicy = {
  approverUserId: null,
  pilot: { drywall: true, plumbing: true },
  releaseLimit: { drywall: 150_000, plumbing: 100_000 },
  allowanceEach: 2_500,
  allowanceShare: 0.05,
  staleQuoteDays: 90,
};

export type Problem = { code: string; message: string; /** The approver may pass it with a reason. */ overridable: boolean };
export type Review = {
  /** Must be settled (or passed by the approver) before approval. */
  blockers: Problem[];
  /** Worth a look; stops nothing. */
  warnings: string[];
  /** Why this bid goes to the approver. Empty = the PM may release it. */
  approverReasons: string[];
};

export type ReviewFacts = {
  today: DayKey;
  /** The earliest date a GC wants it. */
  bidDue: DayKey | null;
  documents: { id: string; label: string; answered: boolean; /** The price is based on it, so the proposal must say so. */ basis?: boolean }[];
  openQuestions: { question: string; blocking: boolean }[];
  /** A GC's invitation says set wages. */
  invitationPrevailingWage: boolean;
};

/** Text a person still has to fill in: [bid due date]. */
export const PLACEHOLDER = /\[[^\]\n]{0,200}\]/g;
/** Words that would let a GC back out our cost. */
export const INTERNAL_WORDS = /\b(mark-?up|gross profit|profit margin|our margin|margin of|contingency|direct cost|our cost|supervision rate)\b/i;

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const list = (xs: string[], max = 3) => (xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} and ${xs.length - max} more`);
const BAND = { residential: [130, 220], commercial: [180, 300], retail: [250, 375] } as const;

export function wordingTexts(content: EstimateContent): string[] {
  const w = content.wording;
  return [w.documents, w.intro, ...w.scope.flatMap((s) => [s.title, s.text]), ...w.inclusions, ...w.exclusions, ...w.clarifications.flatMap((c) => [c.title, c.text]), ...w.unitPrices.flatMap((u) => [u.item, u.unit, u.price]), ...w.payments.map((p) => p.milestone), ...content.alternates.flatMap((a) => [a.title, a.text])];
}

export function reviewEstimate(content: EstimateContent, c: Composed, policy: ApprovalPolicy, facts: ReviewFacts): Review {
  const blockers: Problem[] = [];
  const warnings: string[] = [];
  const reasons: string[] = [];
  const block = (code: string, message: string, overridable = false) => blockers.push({ code, message, overridable });
  const allRows = [...c.rows.material.map((r) => ({ key: r.key, name: r.item })), ...c.rows.labor.map((r) => ({ key: r.key, name: r.task })), ...c.rows.other.map((r) => ({ key: r.key, name: r.item }))];
  const nameOf = (k: string) => allRows.find((r) => r.key === k)?.name ?? k;

  // ── Must be answered by a person ───────────────────────────────────────
  const un = c.priced.unresolved;
  if (un.length) block("unresolved", `${un.length} cost row${un.length === 1 ? " has" : "s have"} no quantity or price: ${list(un.map(nameOf))}`);
  else if (c.priced.bid <= 0) block("empty", "Nothing is priced yet");
  const waiting = facts.documents.filter((d) => !d.answered);
  if (waiting.length) block("documents", `${list(waiting.map((d) => d.label))}: say whether ${waiting.length === 1 ? "it changes" : "they change"} this price`);
  const cond = content.conditions;
  const unsaid = [cond.publicWork === null && "public work", cond.prevailingWage === null && "set wages", cond.bondRequired === null && "a bond"].filter((x): x is string => Boolean(x));
  if (unsaid.length) block("conditions", `Say whether the job is or needs: ${unsaid.join(", ")}`);
  if (c.staleOverrides.length) block("stale_changes", `The takeoff moved under ${c.staleOverrides.length} number${c.staleOverrides.length === 1 ? "" : "s"} you typed: ${list(c.staleOverrides.map((o) => nameOf(o.key)))}. Keep yours or use the new one`);
  if (c.orphanOverrides.length) block("lost_changes", `${c.orphanOverrides.length} typed change${c.orphanOverrides.length === 1 ? " points" : "s point"} at a row that is gone; remove ${c.orphanOverrides.length === 1 ? "it" : "them"}`);
  if (c.quotesMissing.length) block("quote_missing", `A row uses a quote that is not on the list: ${list(c.quotesMissing)}`);
  const alt = c.alternates.filter((a) => a.delta === null);
  if (alt.length && !un.length) block("alternates", `No price on: ${list(alt.map((a) => a.title))}`);

  // ── The proposal's words ───────────────────────────────────────────────
  const texts = wordingTexts(content);
  const holes = [...new Set(texts.flatMap((t) => t.match(PLACEHOLDER) ?? []))];
  if (holes.length) block("placeholders", `The proposal still has blanks to fill: ${list(holes)}`);
  const leak = texts.map((t) => t.match(INTERNAL_WORDS)?.[0]).find(Boolean);
  if (leak) block("internal_words", `The proposal says "${leak}". Take out anything about our cost or margin`);
  const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const unnamed = facts.documents.filter((d) => d.basis && !` ${squash(content.wording.documents)} `.includes(` ${squash(d.label)} `));
  if (unnamed.length) block("basis", `The price includes ${list(unnamed.map((d) => d.label))}, but the proposal does not say so. Add ${unnamed.length === 1 ? "it" : "them"} under "Based on these documents"`);
  if (!content.wording.scope.length) block("scope", "The proposal has no scope of work");
  const paid = content.wording.payments.reduce((s, p) => s + p.percent, 0);
  if (Math.abs(paid - 100) > 0.001) block("payments", `The payment schedule adds up to ${paid}%, not 100%`);

  // ── The approver may pass these ────────────────────────────────────────
  for (const x of facts.openQuestions.filter((y) => y.blocking)) block("question", `Open question: ${x.question}`, true);
  for (const x of c.quotesUsed) {
    const name = `${x.vendor}${x.number ? ` #${x.number}` : ""}`;
    if (x.acceptBy && x.acceptBy < facts.today) block("quote_expired", `${name} expired ${x.acceptBy}; renew it`, true);
    else if (x.acceptBy && facts.bidDue && x.acceptBy < facts.bidDue) warnings.push(`${name} runs out ${x.acceptBy}, before the bid is due ${facts.bidDue}`);
    else if (!x.acceptBy && x.quotedOn && x.quotedOn < addDayKeys(facts.today, -policy.staleQuoteDays)) warnings.push(`${name} is from ${x.quotedOn}, over ${policy.staleQuoteDays} days old`);
  }
  const setWages = cond.prevailingWage === true || facts.invitationPrevailingWage;
  if (setWages && !content.crewRateOverride) block("wages", "The job has set wages but is priced at our usual crew rate", true);
  if (cond.bondRequired && !c.rows.other.some((r) => /bond/i.test(`${r.category} ${r.item}`) && (r.amount ?? 0) > 0)) block("bond", "A bond is required and no bond cost is in the estimate", true);

  // ── Worth a look ───────────────────────────────────────────────────────
  if (facts.invitationPrevailingWage && cond.prevailingWage === false) warnings.push("The GC's invitation says set wages, but the estimate says it has none");
  if (c.perBoard !== null) {
    const [lo, hiBase] = BAND[content.buildingType];
    const boards = (c.drywall?.boards ?? 0) + (c.drywall?.mrBoards ?? 0);
    const hi = boards < 250 ? hiBase + 50 : hiBase;
    if (c.perBoard < lo) warnings.push(`Framing and finishing come to $${c.perBoard} a board, under the usual ${lo}–${hi}: look for missed scope`);
    if (c.perBoard > hi) warnings.push(`Framing and finishing come to $${c.perBoard} a board, over the usual ${lo}–${hi}: know what drives it`);
  }
  for (const x of facts.openQuestions.filter((y) => !y.blocking)) warnings.push(`Open question: ${x.question}`);

  // ── Who releases it ────────────────────────────────────────────────────
  const t = c.trade;
  if (policy.pilot[t]) reasons.push(`${TRADE_LABEL[t]} is still in its pilot`);
  const highest = Math.max(c.priced.bid, ...content.variants.map((v) => c.byTier[v.tier]));
  if (highest > policy.releaseLimit[t]) reasons.push(`${money(highest)} is over the ${money(policy.releaseLimit[t])} ${TRADE_LABEL[t].toLowerCase()} limit`);
  if (cond.publicWork !== false) reasons.push(cond.publicWork ? "Public work" : "Not yet known whether it is public work");
  if (setWages || cond.prevailingWage === null) reasons.push(setWages ? "Set wages" : "Not yet known whether wages are set");
  if (content.tier === "entry" || content.variants.some((v) => v.tier === "entry")) reasons.push("Introductory pricing");
  if (content.marginOverride) reasons.push(`A one-off margin: ${content.marginOverride.reason}`);
  if (content.crewRateOverride) reasons.push("A one-off crew rate");
  const big = c.allowances.filter((x) => x.amount > policy.allowanceEach);
  if (big.length) reasons.push(`An allowance over ${money(policy.allowanceEach)}: ${list(big.map((x) => x.item))}`);
  const total = c.allowances.reduce((s, x) => s + x.amount, 0);
  if (c.priced.direct > 0 && total > policy.allowanceShare * c.priced.direct) reasons.push(`Allowances of ${money(total)} are over ${Math.round(policy.allowanceShare * 100)}% of cost`);
  if (blockers.some((b) => b.overridable)) reasons.push("Something is unsettled that only the approver may pass");
  return { blockers, warnings, approverReasons: reasons };
}

/** Whether this person may release it now, and if not, why. */
export function releaseDecision(review: Review, viewerId: string, policy: ApprovalPolicy): { may: boolean; why: string | null; mustPass: Problem[] } {
  const hard = review.blockers.filter((b) => !b.overridable);
  if (hard.length) return { may: false, why: hard[0].message, mustPass: [] };
  if (policy.approverUserId && policy.approverUserId === viewerId) return { may: true, why: null, mustPass: review.blockers };
  if (review.approverReasons.length) return { may: false, why: `Needs approval: ${review.approverReasons[0]}`, mustPass: [] };
  return { may: true, why: null, mustPass: [] };
}
