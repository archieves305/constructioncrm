import type { BidOutcome, BidPlatform, BidStatus } from "@/generated/prisma/enums";

/**
 * The bid pipeline, as a transition table. Status is the master: the lead's
 * stage mirrors only Won and Lost. WAITING_* and REVISION are not states —
 * a note (`waitingOn`) or a new submission version — so the board columns
 * stay the seven below.
 */
export const BID_STATUSES: readonly BidStatus[] = ["TRACKING", "INVITED", "DECIDING", "ESTIMATING", "READY_TO_SUBMIT", "SUBMITTED", "SHORTLISTED", "CLOSED"];

export const BID_STATUS_LABEL: Record<BidStatus, string> = {
  TRACKING: "Tracking",
  INVITED: "Invited",
  DECIDING: "Deciding",
  ESTIMATING: "Estimating",
  READY_TO_SUBMIT: "Ready to submit",
  SUBMITTED: "Submitted",
  SHORTLISTED: "Shortlisted",
  CLOSED: "Closed",
};

export const BID_STATUS_HINT: Record<BidStatus, string> = {
  TRACKING: "A project we heard about; no invitation yet",
  INVITED: "The GC asked us to bid",
  DECIDING: "Bid / no-bid under review",
  ESTIMATING: "Takeoff and pricing under way",
  READY_TO_SUBMIT: "Priced and checked; not sent yet",
  SUBMITTED: "Our price is with the GC",
  SHORTLISTED: "Down to the last few",
  CLOSED: "Decided: awarded, lost, passed, cancelled",
};

export const BID_TRANSITIONS: Record<BidStatus, readonly BidStatus[]> = {
  TRACKING: ["INVITED", "DECIDING", "CLOSED"],
  INVITED: ["DECIDING", "ESTIMATING", "CLOSED"],
  DECIDING: ["ESTIMATING", "INVITED", "CLOSED"],
  ESTIMATING: ["READY_TO_SUBMIT", "SUBMITTED", "DECIDING", "CLOSED"],
  READY_TO_SUBMIT: ["SUBMITTED", "ESTIMATING", "CLOSED"],
  SUBMITTED: ["SHORTLISTED", "ESTIMATING", "CLOSED"],
  SHORTLISTED: ["SUBMITTED", "CLOSED"],
  CLOSED: ["INVITED"],
};

export function canTransition(from: BidStatus, to: BidStatus): boolean {
  return from === to || BID_TRANSITIONS[from].includes(to);
}

export const BID_PLATFORM_LABEL: Record<BidPlatform, string> = { BUILDINGCONNECTED: "BuildingConnected", PROCORE: "Procore", PLANHUB: "PlanHub", SMARTBID: "SmartBid", CONSTRUCTCONNECT: "ConstructConnect", TEXTURA: "Textura", EMAIL: "Email", OTHER: "Other" };

/** Open = still in play; a closed bid has an outcome. */
export const OPEN_BID_STATUSES: readonly BidStatus[] = ["TRACKING", "INVITED", "DECIDING", "ESTIMATING", "READY_TO_SUBMIT", "SUBMITTED", "SHORTLISTED"];

export const BID_OUTCOME_LABEL: Record<BidOutcome, string> = {
  AWARDED: "Awarded",
  LOST: "Lost",
  NO_BID: "Passed (no bid)",
  CANCELLED: "Cancelled by the GC",
  NO_DECISION: "No decision",
  REBID: "Rebid",
};

/** What closing with an outcome must carry. */
export function closeRequires(outcome: BidOutcome): { lossReason: boolean; awardedAmount: boolean } {
  return { lossReason: outcome === "LOST", awardedAmount: outcome === "AWARDED" };
}

/** Which lead stage flag an outcome mirrors; "open" = the first open stage (a reopen). */
export function leadStageFor(outcome: BidOutcome | null): "won" | "lost" | "open" {
  if (outcome === "AWARDED") return "won";
  if (outcome === "LOST" || outcome === "NO_BID" || outcome === "CANCELLED" || outcome === "NO_DECISION") return "lost";
  return "open";
}

export function bidNumber(n: number): string {
  return `BID-${String(n).padStart(5, "0")}`;
}

export type SentPrice = { version: number; amount: number; /** Scopes it priced; empty = not recorded, read as all of them. */ scopeIds: readonly string[] };
export type ScopeQuote = { scopeId: string; quotedAmount: number | null };

/**
 * What KNU has in front of the GC: the latest price of every trade, added up.
 * Trades often go out as separate proposals, so the newest submission alone
 * may be one trade of several. A revision replaces only the trades it prices;
 * when that leaves part of an older combined price standing, the part counts
 * at its own quote, and not at all when no split is known. Null = nothing sent.
 */
export function latestAmount(submissions: readonly SentPrice[], scopes: readonly ScopeQuote[]): number | null {
  if (submissions.length === 0) return null;
  const all = scopes.map((s) => s.scopeId);
  const counted = new Set<string>();
  let total = 0;
  [...submissions]
    .sort((a, b) => b.version - a.version)
    .forEach((s, i) => {
      const covers = s.scopeIds.length ? [...s.scopeIds] : all;
      const standing = covers.filter((id) => !counted.has(id));
      // a bid without scopes has one price, its newest
      if (standing.length === covers.length && (covers.length > 0 || i === 0)) total += s.amount;
      else {
        const quotes = standing.map((id) => scopes.find((x) => x.scopeId === id)?.quotedAmount ?? null);
        if (quotes.every((q) => q !== null)) total += quotes.reduce<number>((t, q) => t + (q ?? 0), 0);
      }
      covers.forEach((id) => counted.add(id));
    });
  return Math.round(total * 100) / 100;
}

/** The scopes a price went out for, in the order given; all of them when a submission does not say. */
export function pricedScopes<T extends { scopeId: string }>(submissions: readonly { scopeIds: readonly string[] }[], scopes: readonly T[]): T[] {
  if (submissions.some((s) => s.scopeIds.length === 0)) return [...scopes];
  const sent = new Set(submissions.flatMap((s) => [...s.scopeIds]));
  const hit = scopes.filter((s) => sent.has(s.scopeId));
  return hit.length ? hit : [...scopes];
}
