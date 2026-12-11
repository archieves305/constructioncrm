/**
 * Which submissions an award came from. Drywall and plumbing often go to one
 * GC as separate proposals, so "the latest submission" may be the other trade:
 * each awarded scope is traced to the newest submission that priced it. Pure
 * and client-safe.
 */
export type AwardSubmission = {
  id: string;
  version: number;
  amount: number;
  /** Scopes it priced; empty = not recorded, read as every scope the GC bids. */
  scopeIds: readonly string[];
  /** Our cost when it went out, for everything it priced. */
  cost: number | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const covers = (s: AwardSubmission, bidScopeIds: readonly string[]) => (s.scopeIds.length ? s.scopeIds : bidScopeIds);

/**
 * The submissions behind the awarded scopes, newest first. `exact` is true when
 * together they priced the awarded scopes and nothing else, each scope once:
 * only then do their figures (cost, estimate, amount) describe the award.
 */
export function awardSource<T extends AwardSubmission>(submissions: readonly T[], awardedScopeIds: readonly string[], bidScopeIds: readonly string[]): { picks: T[]; exact: boolean; cost: number | null } {
  const newest = [...submissions].sort((a, b) => b.version - a.version);
  const picks: T[] = [];
  let complete = awardedScopeIds.length > 0;
  for (const scope of awardedScopeIds) {
    const hit = newest.find((s) => covers(s, bidScopeIds).includes(scope));
    if (!hit) complete = false;
    else if (!picks.includes(hit)) picks.push(hit);
  }
  picks.sort((a, b) => b.version - a.version);
  const priced = picks.flatMap((s) => [...covers(s, bidScopeIds)]);
  const exact = complete && priced.length === awardedScopeIds.length && priced.every((s) => awardedScopeIds.includes(s));
  const cost = exact && picks.every((s) => s.cost !== null) ? round2(picks.reduce((t, s) => t + (s.cost ?? 0), 0)) : null;
  return { picks, exact, cost };
}

/** What KNU quoted for the awarded scopes: the submissions' own totals when they match, else the per-scope quotes; null when neither says. */
export function quotedForAward(submissions: readonly AwardSubmission[], scopes: readonly { scopeId: string; quotedAmount: number | null }[], awardedScopeIds: readonly string[]): number | null {
  const { picks, exact } = awardSource(submissions, awardedScopeIds, scopes.map((s) => s.scopeId));
  if (exact) return round2(picks.reduce((t, s) => t + s.amount, 0));
  const rows = scopes.filter((s) => awardedScopeIds.includes(s.scopeId));
  if (rows.length === 0 || rows.some((s) => s.quotedAmount === null)) return null;
  return round2(rows.reduce((t, s) => t + (s.quotedAmount ?? 0), 0));
}
