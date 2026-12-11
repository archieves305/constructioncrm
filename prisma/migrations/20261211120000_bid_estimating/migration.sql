-- CreateEnum
CREATE TYPE "BidEstimateStatus" AS ENUM ('DRAFT', 'IN_APPROVAL', 'APPROVED', 'RETURNED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "BidDocumentKind" AS ENUM ('PLANS', 'SPECS', 'ADDENDUM', 'RFI_ANSWER', 'QUOTE', 'OTHER');

-- CreateEnum
CREATE TYPE "BidDocumentAnswer" AS ENUM ('INCLUDED', 'NO_CHANGE');

-- CreateEnum
CREATE TYPE "BidApprovalAction" AS ENUM ('REQUESTED', 'WITHDRAWN', 'RETURNED', 'APPROVED', 'ISSUED');

-- CreateEnum
CREATE TYPE "BidEstimatingKind" AS ENUM ('RATES', 'POLICY');

-- CreateEnum
CREATE TYPE "BidReleaseStatus" AS ENUM ('APPROVED', 'NOT_APPROVED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "can_estimate_bids" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "bid_submissions" ADD COLUMN     "release_status" "BidReleaseStatus";

-- AlterTable
ALTER TABLE "bid_proposals" ADD COLUMN     "bid_estimate_id" TEXT;

-- AlterTable
ALTER TABLE "bid_proposal_versions" ADD COLUMN     "estimate_revision_id" TEXT,
ADD COLUMN     "word_file_id" TEXT;

-- CreateTable
CREATE TABLE "bid_estimates" (
    "id" TEXT NOT NULL,
    "bid_project_id" TEXT NOT NULL,
    "scope_id" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "package_label" TEXT NOT NULL DEFAULT 'Base bid',
    "owner_user_id" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bid_estimates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_estimate_revisions" (
    "id" TEXT NOT NULL,
    "estimate_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "parent_id" TEXT,
    "status" "BidEstimateStatus" NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "rates_version_id" TEXT NOT NULL,
    "policy_version_id" TEXT NOT NULL,
    "bid_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "direct_cost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "content_hash" TEXT,
    "document_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lock_version" INTEGER NOT NULL DEFAULT 0,
    "created_by_user_id" TEXT NOT NULL,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bid_estimate_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_estimate_issues" (
    "id" TEXT NOT NULL,
    "estimate_id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "exposure" DECIMAL(12,2),
    "blocking" BOOLEAN NOT NULL DEFAULT false,
    "resolution" TEXT,
    "resolved_at" TIMESTAMP(3),
    "resolved_by_user_id" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bid_estimate_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_documents" (
    "id" TEXT NOT NULL,
    "bid_project_id" TEXT NOT NULL,
    "file_id" TEXT,
    "location" TEXT,
    "kind" "BidDocumentKind" NOT NULL,
    "label" TEXT NOT NULL,
    "issued_on" TIMESTAMP(3),
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bid_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_document_reviews" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "estimate_id" TEXT NOT NULL,
    "answer" "BidDocumentAnswer" NOT NULL,
    "note" TEXT,
    "by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bid_document_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_estimate_approvals" (
    "id" TEXT NOT NULL,
    "revision_id" TEXT NOT NULL,
    "action" "BidApprovalAction" NOT NULL,
    "content_hash" TEXT,
    "actor_user_id" TEXT NOT NULL,
    "note" TEXT,
    "overrides" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bid_estimate_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bid_estimating_versions" (
    "id" TEXT NOT NULL,
    "kind" "BidEstimatingKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bid_estimating_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bid_estimates_code_key" ON "bid_estimates"("code");

-- CreateIndex
CREATE INDEX "bid_estimates_owner_user_id_idx" ON "bid_estimates"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "bid_estimates_bid_project_id_scope_id_package_label_key" ON "bid_estimates"("bid_project_id", "scope_id", "package_label");

-- CreateIndex
CREATE INDEX "bid_estimate_revisions_status_idx" ON "bid_estimate_revisions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "bid_estimate_revisions_estimate_id_number_key" ON "bid_estimate_revisions"("estimate_id", "number");

-- CreateIndex
CREATE INDEX "bid_estimate_issues_estimate_id_idx" ON "bid_estimate_issues"("estimate_id");

-- CreateIndex
CREATE UNIQUE INDEX "bid_documents_file_id_key" ON "bid_documents"("file_id");

-- CreateIndex
CREATE INDEX "bid_documents_bid_project_id_idx" ON "bid_documents"("bid_project_id");

-- CreateIndex
CREATE UNIQUE INDEX "bid_document_reviews_document_id_estimate_id_key" ON "bid_document_reviews"("document_id", "estimate_id");

-- CreateIndex
CREATE INDEX "bid_estimate_approvals_revision_id_idx" ON "bid_estimate_approvals"("revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "bid_estimating_versions_kind_version_key" ON "bid_estimating_versions"("kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "bid_proposals_bid_estimate_id_key" ON "bid_proposals"("bid_estimate_id");

-- AddForeignKey
ALTER TABLE "bid_proposals" ADD CONSTRAINT "bid_proposals_bid_estimate_id_fkey" FOREIGN KEY ("bid_estimate_id") REFERENCES "bid_estimates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_proposal_versions" ADD CONSTRAINT "bid_proposal_versions_estimate_revision_id_fkey" FOREIGN KEY ("estimate_revision_id") REFERENCES "bid_estimate_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimates" ADD CONSTRAINT "bid_estimates_bid_project_id_fkey" FOREIGN KEY ("bid_project_id") REFERENCES "bid_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimates" ADD CONSTRAINT "bid_estimates_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "bid_project_scopes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimates" ADD CONSTRAINT "bid_estimates_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimates" ADD CONSTRAINT "bid_estimates_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimate_revisions" ADD CONSTRAINT "bid_estimate_revisions_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "bid_estimates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimate_revisions" ADD CONSTRAINT "bid_estimate_revisions_rates_version_id_fkey" FOREIGN KEY ("rates_version_id") REFERENCES "bid_estimating_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimate_revisions" ADD CONSTRAINT "bid_estimate_revisions_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "bid_estimating_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimate_issues" ADD CONSTRAINT "bid_estimate_issues_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "bid_estimates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_documents" ADD CONSTRAINT "bid_documents_bid_project_id_fkey" FOREIGN KEY ("bid_project_id") REFERENCES "bid_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_documents" ADD CONSTRAINT "bid_documents_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_document_reviews" ADD CONSTRAINT "bid_document_reviews_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "bid_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_document_reviews" ADD CONSTRAINT "bid_document_reviews_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "bid_estimates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bid_estimate_approvals" ADD CONSTRAINT "bid_estimate_approvals_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "bid_estimate_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "bid_proposal_versions" ADD CONSTRAINT "bid_proposal_versions_word_file_id_fkey" FOREIGN KEY ("word_file_id") REFERENCES "files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: one open revision per estimate, and values the app relies on.
CREATE UNIQUE INDEX "bid_estimate_revisions_one_open" ON "bid_estimate_revisions"("estimate_id") WHERE "status" IN ('DRAFT', 'IN_APPROVAL', 'APPROVED');
ALTER TABLE "bid_estimates" ADD CONSTRAINT "bid_estimates_trade_chk" CHECK ("trade" IN ('drywall', 'plumbing'));
ALTER TABLE "bid_estimate_revisions" ADD CONSTRAINT "bid_estimate_revisions_number_chk" CHECK ("number" >= 1);
-- A revision past DRAFT always carries the fingerprint it was judged on.
ALTER TABLE "bid_estimate_revisions" ADD CONSTRAINT "bid_estimate_revisions_hash_chk" CHECK ("status" IN ('DRAFT', 'SUPERSEDED') OR "content_hash" IS NOT NULL);
-- A document is a file or says where it is kept.
ALTER TABLE "bid_documents" ADD CONSTRAINT "bid_documents_source_chk" CHECK ("file_id" IS NOT NULL OR "location" IS NOT NULL);
