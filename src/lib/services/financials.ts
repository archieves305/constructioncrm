import { prisma } from "@/lib/db/prisma";
import { loadLumpSumAccounts } from "@/lib/billing/lump-sum-account-load";
import { openCommitmentsByJob } from "@/lib/vendors/commitment-service";
import { getBillingSummary, round2 } from "@/lib/services/progress-billing";
import { formatAddressLine } from "@/lib/labels/address";

const MS_PER_DAY = 86400000;

export type AgingBucket = "current" | "d1_30" | "d31_60" | "d61_90" | "d90plus";

export type ArAgingRow = {
  invoiceId: string;
  invoiceNumber: string;
  jobId: string;
  jobNumber: string;
  customer: string;
  remaining: number;
  dueDate: string | null;
  ageDays: number; // days past due (0 if not yet due)
  bucket: AgingBucket;
};

export type ArAging = {
  rows: ArAgingRow[];
  buckets: Record<AgingBucket, number>;
  totalOutstanding: number;
  totalOverdue: number;
};

function bucketFor(ageDays: number): AgingBucket {
  if (ageDays <= 0) return "current";
  if (ageDays <= 30) return "d1_30";
  if (ageDays <= 60) return "d31_60";
  if (ageDays <= 90) return "d61_90";
  return "d90plus";
}

/**
 * Accounts-receivable aging from unpaid invoices. The receivable is an invoice
 * in SENT status with payments not yet covering it; each is aged by days past
 * its due date (falling back to issue date) and bucketed. PAID/VOID/DRAFT
 * invoices are excluded. On a lump-sum job the running account decides
 * (lib/billing/lump-sum-account): a superseded or settled invoice is not owed,
 * and an open one is owed only what the account still asks of it.
 */
export async function getArAging(now = new Date()): Promise<ArAging> {
  const invoices = await prisma.invoice.findMany({
    where: { status: "SENT" },
    select: {
      id: true,
      invoiceNumber: true,
      amount: true,
      dueDate: true,
      issueDate: true,
      jobId: true,
      job: { select: { jobNumber: true, lead: { select: { fullName: true } } } },
      payments: { where: { status: "RECEIVED" }, select: { amount: true } },
    },
  });

  const accounts = await loadLumpSumAccounts([...new Set(invoices.map((i) => i.jobId))]);

  const rows: ArAgingRow[] = [];
  const buckets: Record<AgingBucket, number> = {
    current: 0,
    d1_30: 0,
    d31_60: 0,
    d61_90: 0,
    d90plus: 0,
  };
  let totalOutstanding = 0;
  let totalOverdue = 0;

  for (const inv of invoices) {
    const account = accounts.get(inv.jobId)?.invoices[inv.id];
    const applied = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
    const remaining = account ? (account.state === "OPEN" ? account.remaining : 0) : Number(inv.amount) - applied;
    if (remaining <= 0) continue;

    const ref = inv.dueDate ?? inv.issueDate;
    const ageDays = Math.max(
      0,
      Math.floor((now.getTime() - ref.getTime()) / MS_PER_DAY),
    );
    const bucket = bucketFor(ageDays);

    buckets[bucket] += remaining;
    totalOutstanding += remaining;
    if (ageDays > 0) totalOverdue += remaining;

    rows.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      jobId: inv.jobId,
      jobNumber: inv.job.jobNumber,
      customer: inv.job.lead.fullName,
      remaining,
      dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
      ageDays,
      bucket,
    });
  }

  rows.sort((a, b) => b.ageDays - a.ageDays);
  return { rows, buckets, totalOutstanding, totalOverdue };
}

export type JobProfitability = {
  jobId: string;
  jobNumber: string;
  /** Street + city from the lead; empty when the lead has no real street. */
  address: string;
  title: string;
  jobType: string;
  revenue: number;
  cost: number;
  contractLaborCost: number; // lump-sum labor contracts (Job.laborCost)
  fieldLaborCost: number; // hourly field-labor actuals (DailyLaborEntry)
  expensesCost: number;
  profit: number;
  margin: number; // fraction, e.g. 0.18
};

export type FinancialSummary = {
  totalContracted: number;
  totalCollected: number;
  totalOutstandingAR: number;
  jobs: JobProfitability[];
};

/**
 * Company financial summary: contracted/collected/outstanding totals plus
 * per-job profitability (revenue − labor − expenses). Owned-rehab jobs are
 * excluded from profitability since they're never billed to a client.
 *
 * Cost has three streams: contract labor (lump-sum LaborContracts rolled
 * into Job.laborCost), field labor (hourly DailyLaborEntry actuals — drafts
 * included, since cost is incurred when worked), and expenses. Field labor
 * is deliberately separate from Job.laborCost so hourly in-house crews and
 * lump-sum subcontracts never double count.
 */
export async function getFinancialSummary(): Promise<FinancialSummary> {
  const [jobs, fieldLabor, commitmentsByJob] = await Promise.all([
    prisma.job.findMany({
      select: {
        id: true,
        jobNumber: true,
        title: true,
        jobType: true,
        contractAmount: true,
        balanceDue: true,
        laborCost: true,
        lead: { select: { propertyAddress1: true, propertyAddress2: true, city: true } },
        // Mirrors `payments` below: only reviewed money counts toward cost
        // and profit. An unapproved charge would understate margin on a job
        // nobody has agreed actually owes it.
        expenses: { where: { status: "APPROVED" }, select: { amount: true } },
        payments: { where: { status: "RECEIVED" }, select: { amount: true } },
      },
    }),
    prisma.dailyLaborEntry.groupBy({
      by: ["jobId"],
      // Entries covered by a payroll payment are excluded — their cost now
      // flows through the posted LABOR JobExpense rows instead (otherwise
      // paid labor would double count).
      where: { isAbsent: false, payrollPaymentId: null },
      _sum: { totalCost: true },
    }),
    // Promised to vendors and not yet paid — the same figure the job's cost
    // summary adds to "committed", so the two never disagree.
    openCommitmentsByJob(),
  ]);
  const fieldLaborByJob = new Map(
    fieldLabor.map((f) => [f.jobId, Number(f._sum.totalCost ?? 0)]),
  );

  let totalContracted = 0;
  let totalCollected = 0;
  let totalOutstandingAR = 0;
  const profitability: JobProfitability[] = [];

  for (const j of jobs) {
    // Our own flips and rentals are never billed; their "contract" is their cost.
    if (j.jobType === "OWNED_REHAB") continue;
    const contract = Number(j.contractAmount);
    const collected = j.payments.reduce((s, p) => s + Number(p.amount), 0);
    totalContracted += contract;
    totalCollected += collected;
    totalOutstandingAR += Number(j.balanceDue);

    const expensesTotal = j.expenses.reduce((s, e) => s + Number(e.amount), 0);
    const contractLaborCost = Number(j.laborCost ?? 0);
    const fieldLaborCost = fieldLaborByJob.get(j.id) ?? 0;
    const cost = contractLaborCost + fieldLaborCost + expensesTotal + (commitmentsByJob.get(j.id) ?? 0);
    const profit = contract - cost;
    profitability.push({
      jobId: j.id,
      jobNumber: j.jobNumber,
      address: formatAddressLine(j.lead),
      title: j.title,
      jobType: j.jobType,
      revenue: contract,
      cost,
      contractLaborCost,
      fieldLaborCost,
      expensesCost: expensesTotal,
      profit,
      margin: contract > 0 ? profit / contract : 0,
    });
  }

  profitability.sort((a, b) => a.margin - b.margin); // worst margins first
  return {
    totalContracted,
    totalCollected,
    totalOutstandingAR,
    jobs: profitability,
  };
}

// ─── Progress-billed jobs ────────────────────────────────────────────────────

export type ProgressPosition = {
  jobId: string;
  jobNumber: string;
  title: string;
  customer: string;
  contractSum: number;
  completedToDate: number;
  /** Σ certificates, net of retainage. */
  billedToDate: number;
  collected: number;
  /** Certificates issued and not yet paid. */
  openReceivable: number;
  retainagePercent: number;
  retainageHeld: number;
  /** Contract sum − completed to date: work not yet done or billed. */
  balanceToFinish: number;
  /** Job.balanceDue as stored — equals openReceivable + retainageHeld + balanceToFinish. */
  balanceDue: number;
  applications: number;
  hasDraft: boolean;
};

export type ProgressPositions = {
  rows: ProgressPosition[];
  totals: { openReceivable: number; retainageHeld: number; balanceToFinish: number; balanceDue: number };
};

/**
 * What `Job.balanceDue` on a PROGRESS job is really made of. The stored
 * number is contract − payments received, which on an AIA-billed job sums
 * three things nobody should add together: certificates awaiting payment
 * (A/R), retainage earned but withheld, and work not yet done. Collections
 * reads them apart here rather than changing `recomputeJobBalance`.
 */
export async function getProgressPositions(): Promise<ProgressPositions> {
  const jobs = await prisma.job.findMany({
    where: { billingMethod: "PROGRESS" },
    select: { id: true, jobNumber: true, title: true, balanceDue: true, lead: { select: { fullName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const rows: ProgressPosition[] = [];
  const totals = { openReceivable: 0, retainageHeld: 0, balanceToFinish: 0, balanceDue: 0 };
  for (const j of jobs) {
    const s = await getBillingSummary(j.id);
    if (!s) continue;
    const row: ProgressPosition = {
      jobId: j.id,
      jobNumber: j.jobNumber,
      title: j.title,
      customer: j.lead.fullName,
      contractSum: s.contractSum,
      completedToDate: s.totals.completedToDate,
      billedToDate: s.totals.billedToDate,
      collected: s.totals.collected,
      openReceivable: s.totals.openReceivable,
      retainagePercent: s.effectiveRetainagePercent,
      retainageHeld: s.totals.retainageHeld,
      balanceToFinish: s.totals.balanceToFinish,
      balanceDue: Number(j.balanceDue),
      applications: s.applications.filter((a) => a.status !== "VOID").length,
      hasDraft: s.hasDraft,
    };
    rows.push(row);
    totals.openReceivable = round2(totals.openReceivable + row.openReceivable);
    totals.retainageHeld = round2(totals.retainageHeld + row.retainageHeld);
    totals.balanceToFinish = round2(totals.balanceToFinish + row.balanceToFinish);
    totals.balanceDue = round2(totals.balanceDue + row.balanceDue);
  }
  return { rows, totals };
}
