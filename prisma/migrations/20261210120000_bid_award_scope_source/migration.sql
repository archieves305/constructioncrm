-- Which scopes a submission priced, and our cost typed at an award. Additive.
ALTER TABLE "bid_submissions" ADD COLUMN "scope_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "bid_awards" ADD COLUMN "expected_cost" DECIMAL(12,2);

-- Submissions already recorded: the scopes their proposal version prices among
-- those the GC bids. A version with an unsplit base line covers everything, so
-- it stays empty.
UPDATE "bid_submissions" s
   SET "scope_ids" = x.ids
  FROM (
    SELECT s2.id, array_agg(DISTINCT l.scope_id) AS ids
      FROM "bid_submissions" s2
      JOIN "bid_proposal_lines" l ON l.version_id = s2.proposal_version_id AND l.kind = 'BASE'
      JOIN "bid_opportunity_scopes" o ON o.bid_invitation_id = s2.bid_invitation_id AND o.scope_id = l.scope_id
     WHERE NOT EXISTS (SELECT 1 FROM "bid_proposal_lines" n WHERE n.version_id = s2.proposal_version_id AND n.kind = 'BASE' AND n.scope_id IS NULL)
     GROUP BY s2.id
  ) x
 WHERE x.id = s.id;
