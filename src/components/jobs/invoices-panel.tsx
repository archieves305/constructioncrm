"use client";

import { useMemo, useState } from "react";
import { Term } from "@/components/shared/term";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { useSession } from "@/lib/auth/session-client";
import { fetchJson } from "@/lib/fetch-json";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FileText, Plus, Pencil, Trash2, AlertTriangle, ListChecks } from "lucide-react";
import { AddTaskDialog } from "@/components/tasks/add-task-dialog";
import { TaskCountBadge } from "@/components/tasks/task-count-badge";
import { useTasks } from "@/components/tasks/use-tasks";
import { isPast, isToday } from "date-fns";
import { computeApplication, type ComputedApplication } from "@/lib/billing/g702";
import { useConfirm } from "@/components/shared/confirm-provider";
import { Field } from "@/components/ui/field";
import { StatusBadge } from "@/components/shared/status-badge";
import type { LumpSumStatement } from "@/lib/billing/lump-sum-statement";

type InvoicePayment = {
  id: string;
  amount: string;
  receivedDate: string | null;
  method: string | null;
};

type Invoice = {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  amount: string;
  status: "DRAFT" | "SENT" | "PAID" | "VOID";
  paidAt: string | null;
  applicationNumber: number | null;
  periodFrom: string | null;
  periodTo: string | null;
  payments: InvoicePayment[];
  changeOrder: { number: number } | null;
  /** Lump-sum jobs: the invoice's standing in the job's running account. */
  account: { state: "DRAFT" | "VOID" | "OPEN" | "PAID" | "SUPERSEDED"; remaining: number; supersededBy: string | null } | null;
};

type SovLine = {
  id: string;
  itemNo: number;
  description: string;
  scheduledValue: number;
  sortOrder: number;
  /** Set when an approved change order added the line; its value follows the change order. */
  changeOrderNumber: number | null;
};

type ApplicationSummary = {
  id: string;
  applicationNumber: number;
  status: Invoice["status"];
  computed: ComputedApplication;
};

type BillingSummary = {
  billingMethod: "LUMP_SUM" | "PROGRESS";
  retainagePercent: number;
  effectiveRetainagePercent: number;
  retainageReleasedOn: number | null;
  contractSum: number;
  sovLines: SovLine[];
  sovTotal: number;
  sovMatchesContract: boolean;
  applications: ApplicationSummary[];
  totals: {
    completedToDate: number;
    retainageHeld: number;
    retainageReleased: number;
    billedToDate: number;
    collected: number;
    openReceivable: number;
    balanceToFinish: number;
  };
  hasDraft: boolean;
  nextApplicationNumber: number;
  nextPeriodFrom: string | null;
};

const STATUSES = ["DRAFT", "SENT", "PAID", "VOID"] as const;
const BILLING_ROLES = ["ADMIN", "MANAGER", "OFFICE_STAFF"];

const money = (n: number | string) =>
  `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money0 = (n: number | string) => `$${Number(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const endOfMonth = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return end.toISOString().slice(0, 10);
};

export function InvoicesPanel({
  jobId,
  billingMethod,
  retainagePercent,
}: {
  jobId: string;
  billingMethod: "LUMP_SUM" | "PROGRESS";
  retainagePercent: number;
}) {
  const confirmAction = useConfirm();
  const qc = useQueryClient();
  const { data: session } = useSession();
  const canManage = BILLING_ROLES.includes(session?.user?.role ?? "");
  const isProgress = billingMethod === "PROGRESS";

  const { data: invoices = [], isLoading } = useQuery<Invoice[]>({
    queryKey: ["invoices", jobId],
    queryFn: () => fetchJson(`/api/jobs/${jobId}/invoices`),
  });

  const { data: billing } = useQuery<BillingSummary>({
    queryKey: ["billing", jobId],
    queryFn: () => fetchJson(`/api/jobs/${jobId}/billing`),
    enabled: isProgress,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["invoices", jobId] });
    qc.invalidateQueries({ queryKey: ["billing", jobId] });
    qc.invalidateQueries({ queryKey: ["job", jobId] });
  };

  // ── Billing settings ──────────────────────────────────────────────────────
  const [retainageDraft, setRetainageDraft] = useState<string | null>(null);
  const saveSettings = useMutation({
    mutationFn: (data: { billingMethod?: string; retainagePercent?: number }) =>
      fetchJson(`/api/jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      refresh();
      setRetainageDraft(null);
      toast.success("Billing settings saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // ── Lump-sum invoice ──────────────────────────────────────────────────────
  // "New Invoice" first shows the statement — contract, each payment received,
  // amount due — and creates the invoice for that amount on confirm.
  const [newInvoiceOpen, setNewInvoiceOpen] = useState(false);
  const {
    data: statement,
    isLoading: statementLoading,
    error: statementError,
  } = useQuery<LumpSumStatement>({
    queryKey: ["invoice-statement", jobId],
    queryFn: () => fetchJson(`/api/jobs/${jobId}/invoices/statement`),
    enabled: newInvoiceOpen && !isProgress,
  });
  const create = useMutation({
    mutationFn: (amount: number) =>
      fetchJson(`/api/jobs/${jobId}/invoices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      }),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ["invoice-statement", jobId] });
      setNewInvoiceOpen(false);
      toast.success("Invoice created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetchJson(`/api/invoices/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  function paidTotal(inv: Invoice) {
    return inv.payments.reduce((s, p) => s + Number(p.amount), 0);
  }

  // One list query for the whole job, grouped per invoice — never a query
  // per row.
  const { data: jobTasks = [] } = useTasks({ jobId });
  const tasksByInvoice = useMemo(() => {
    const m = new Map<string, { open: number; overdue: number }>();
    for (const t of jobTasks) {
      if (!t.invoice) continue;
      const e = m.get(t.invoice.id) ?? { open: 0, overdue: 0 };
      e.open++;
      if (t.dueAt && isPast(new Date(t.dueAt)) && !isToday(new Date(t.dueAt))) e.overdue++;
      m.set(t.invoice.id, e);
    }
    return m;
  }, [jobTasks]);
  const [taskFor, setTaskFor] = useState<Invoice | null>(null);
  const taskDefaults = useMemo(() => {
    if (!taskFor) return undefined;
    const pastDue = taskFor.status === "SENT" && taskFor.dueDate && new Date(taskFor.dueDate) < new Date();
    return { title: pastDue ? `Follow up on ${taskFor.invoiceNumber} — past due` : "" };
  }, [taskFor]);

  async function changeStatus(inv: Invoice, status: string) {
    // Payments drive status — warn if marking PAID without covering payments.
    if (status === "PAID" && paidTotal(inv) < Number(inv.amount)) {
      const ok = await confirmAction({
        title: "Mark this invoice paid without a payment?",
        description: "No payment covers it yet, so marking it Paid here won't record money received or lower the balance. To record money received, use the Payments tab instead.",
        confirmLabel: "Mark paid anyway",
        tone: "warning",
      });
      if (!ok) return;
    }
    updateStatus.mutate({ id: inv.id, status });
  }

  // ── Schedule of values ────────────────────────────────────────────────────
  const [newLineDesc, setNewLineDesc] = useState("");
  const [newLineValue, setNewLineValue] = useState("");
  const [editingLine, setEditingLine] = useState<SovLine | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editValue, setEditValue] = useState("");

  const addLine = useMutation({
    mutationFn: () =>
      fetchJson(`/api/jobs/${jobId}/sov`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: newLineDesc, scheduledValue: Number(newLineValue) }),
      }),
    onSuccess: () => {
      refresh();
      setNewLineDesc("");
      setNewLineValue("");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const saveLine = useMutation({
    mutationFn: (line: SovLine) =>
      fetchJson(`/api/sov/${line.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // A change-order line's value follows the change order; only the description is editable.
        body: JSON.stringify(
          line.changeOrderNumber !== null
            ? { description: editDesc }
            : { description: editDesc, scheduledValue: Number(editValue) },
        ),
      }),
    onSuccess: () => {
      refresh();
      setEditingLine(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const removeLine = useMutation({
    mutationFn: (id: string) => fetchJson(`/api/sov/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  // ── New / edit application dialog ─────────────────────────────────────────
  const [appOpen, setAppOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<Invoice | null>(null);
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [work, setWork] = useState<Record<string, string>>({});
  const [appNotes, setAppNotes] = useState("");
  const [sendNow, setSendNow] = useState(false);
  // Rate this application withholds at. Lower than the effective rate = a
  // retainage release (0 = release everything held).
  const [appRetainage, setAppRetainage] = useState("");

  function openNewApp() {
    if (!billing) return;
    const from = billing.nextPeriodFrom ?? new Date().toISOString().slice(0, 10);
    setEditingApp(null);
    setPeriodFrom(from);
    setPeriodTo(endOfMonth(from));
    setWork({});
    setAppNotes("");
    setSendNow(false);
    setAppRetainage(String(billing.effectiveRetainagePercent));
    setAppOpen(true);
  }

  function openEditApp(inv: Invoice) {
    if (!billing) return;
    const app = billing.applications.find((a) => a.id === inv.id);
    setEditingApp(inv);
    setPeriodFrom(inv.periodFrom ?? "");
    setPeriodTo(inv.periodTo ?? "");
    const w: Record<string, string> = {};
    for (const l of app?.computed.lines ?? []) if (l.thisPeriod > 0) w[l.sovLineId] = String(l.thisPeriod);
    setWork(w);
    setAppNotes("");
    setSendNow(false);
    setAppRetainage(String(app?.computed.retainagePercent ?? billing.effectiveRetainagePercent));
    setAppOpen(true);
  }

  // Live G702 preview from the issued applications plus what's being typed.
  const preview = useMemo(() => {
    if (!billing) return null;
    const previousByLine: Record<string, number> = {};
    for (const a of billing.applications) {
      if (a.status === "VOID" || a.status === "DRAFT") continue;
      for (const l of a.computed.lines)
        previousByLine[l.sovLineId] = (previousByLine[l.sovLineId] ?? 0) + l.thisPeriod;
    }
    const rate = Number(appRetainage);
    return computeApplication({
      contractSum: billing.contractSum,
      retainagePercent: Number.isFinite(rate) ? rate : billing.effectiveRetainagePercent,
      previousRetainagePercent: billing.effectiveRetainagePercent,
      sovLines: billing.sovLines,
      previousByLine,
      previousCertificates: billing.totals.billedToDate,
      thisPeriod: billing.sovLines.map((s) => ({
        sovLineId: s.id,
        workCompleted: Number(work[s.id] || 0) || 0,
      })),
    });
  }, [billing, work, appRetainage]);

  const saveApp = useMutation({
    mutationFn: () => {
      const lines = Object.entries(work)
        .map(([sovLineId, v]) => ({ sovLineId, workCompleted: Number(v) || 0 }))
        .filter((l) => l.workCompleted > 0);
      if (editingApp) {
        return fetchJson(`/api/invoices/${editingApp.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            periodFrom: periodFrom || null,
            periodTo,
            lines,
            retainagePercent: Number(appRetainage),
            ...(sendNow ? { status: "SENT" } : {}),
          }),
        });
      }
      return fetchJson(`/api/jobs/${jobId}/applications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodFrom: periodFrom || null,
          periodTo,
          lines,
          retainagePercent: Number(appRetainage),
          notes: appNotes || null,
          status: sendNow ? "SENT" : "DRAFT",
        }),
      });
    },
    onSuccess: () => {
      refresh();
      setAppOpen(false);
      toast.success(editingApp ? "Application updated" : "Application created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const overBilled = preview?.lines.some((l) => l.toDate > l.scheduledValue + 0.005) ?? false;
  const nothingBilled = (preview?.completedThisPeriod ?? 0) <= 0 && (preview?.retainageReleased ?? 0) <= 0;
  const rateValue = Number(appRetainage);
  const badRate = !Number.isFinite(rateValue) || rateValue < 0 || rateValue > 100;
  const isRelease = (preview?.retainageReleased ?? 0) > 0;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Settings + primary action */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">Billing method</Label>
            {canManage ? (
              <Select
                value={billingMethod}
                onValueChange={async (v: string | null) => {
                  if (!v || v === billingMethod) return;
                  if (
                    v === "LUMP_SUM" &&
                    (billing?.applications.length ?? 0) > 0 &&
                    !(await confirmAction({ title: "Switch this job to lump-sum billing?", description: "Its payment applications are kept, but no new ones can be made.", confirmLabel: "Switch to lump sum", tone: "warning" }))
                  )
                    return;
                  saveSettings.mutate({ billingMethod: v });
                }}
              >
                <SelectTrigger className="h-8 w-[200px] text-xs">
                  <SelectValue>
                    {(v: string) =>
                      (v || billingMethod) === "PROGRESS" ? "Progress (applications)" : "Lump sum"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LUMP_SUM">Lump sum</SelectItem>
                  <SelectItem value="PROGRESS">Progress (applications)</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <div className="text-sm">{isProgress ? "Progress (applications)" : "Lump sum"}</div>
            )}
          </div>
          {isProgress && (
            <div>
              <Label className="text-xs"><Term k="retainage">Retainage</Term> %</Label>
              {canManage ? (
                <div className="flex items-center gap-1">
                  <Input
                    inputMode="decimal"
                    className="h-8 w-20 text-xs"
                    value={retainageDraft ?? String(retainagePercent)}
                    onChange={(e) => setRetainageDraft(e.target.value)}
                  />
                  {retainageDraft !== null && retainageDraft !== String(retainagePercent) && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={saveSettings.isPending}
                      onClick={() => saveSettings.mutate({ retainagePercent: Number(retainageDraft) })}
                    >
                      Save
                    </Button>
                  )}
                </div>
              ) : (
                <div className="text-sm">{retainagePercent}%</div>
              )}
            </div>
          )}
        </div>
        {isProgress ? (
          canManage && (
            <Button
              size="sm"
              disabled={!billing || billing.hasDraft || billing.sovLines.length === 0}
              title={billing?.hasDraft ? "Finish or void the draft application first" : undefined}
              onClick={openNewApp}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Application{billing ? ` #${billing.nextApplicationNumber}` : ""}
            </Button>
          )
        ) : (
          canManage && (
            <Button size="sm" onClick={() => setNewInvoiceOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New Invoice (balance due)
            </Button>
          )
        )}
      </div>

      {/* G702 totals */}
      {isProgress && billing && (
        <Card>
          <CardContent className="grid grid-cols-2 gap-x-6 gap-y-2 p-4 text-sm md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Contract sum" value={money0(billing.contractSum)} />
            <Stat
              label="Completed to date"
              value={money0(billing.totals.completedToDate)}
              sub={pct(billing.contractSum > 0 ? billing.totals.completedToDate / billing.contractSum : 0)}
            />
            <Stat
              label={`Retainage held (${billing.effectiveRetainagePercent}%)`}
              value={money0(billing.totals.retainageHeld)}
              sub={
                billing.retainageReleasedOn !== null
                  ? `${money0(billing.totals.retainageReleased)} released on app #${billing.retainageReleasedOn}`
                  : undefined
              }
            />
            <Stat label="Billed to date" value={money0(billing.totals.billedToDate)} sub="net of retainage" />
            <Stat
              label="Open receivable"
              value={money0(billing.totals.openReceivable)}
              sub={`${money0(billing.totals.collected)} collected`}
              tone={billing.totals.openReceivable > 0 ? "warn" : "ok"}
            />
            <Stat label="Balance to finish" value={money0(billing.totals.balanceToFinish)} sub="incl. retainage" />
          </CardContent>
        </Card>
      )}

      {/* Schedule of values */}
      {isProgress && billing && (
        <Card>
          <CardContent className="p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-medium">Schedule of values</div>
              {!billing.sovMatchesContract && (
                <div className="flex items-center gap-1 text-xs text-tone-warning-fg">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Lines total {money0(billing.sovTotal)} vs contract {money0(billing.contractSum)}
                </div>
              )}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Scheduled value</TableHead>
                  <TableHead className="text-right">Completed to date</TableHead>
                  <TableHead className="w-14 text-right">%</TableHead>
                  {canManage && <TableHead className="w-20" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {billing.sovLines.map((line) => {
                  const done = lineToDate(billing, line.id);
                  const editing = editingLine?.id === line.id;
                  return (
                    <TableRow key={line.id}>
                      <TableCell className="text-muted-foreground">{line.itemNo}</TableCell>
                      <TableCell>
                        {editing ? (
                          <Input className="h-8" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            {line.description}
                            {line.changeOrderNumber !== null && (
                              <Badge variant="outline" className="text-3xs" title="Added by an approved change order; its value follows the change order">
                                CO-{line.changeOrderNumber}
                              </Badge>
                            )}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {editing && line.changeOrderNumber === null ? (
                          <Input
                            className="h-8 text-right"
                            inputMode="decimal"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                          />
                        ) : (
                          money(line.scheduledValue)
                        )}
                      </TableCell>
                      <TableCell className="text-right">{money(done)}</TableCell>
                      <TableCell className="text-right">
                        {pct(line.scheduledValue > 0 ? done / line.scheduledValue : 0)}
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right">
                          {editing ? (
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setEditingLine(null)}>
                                Cancel
                              </Button>
                              <Button size="sm" className="h-7 px-2" disabled={saveLine.isPending} onClick={() => saveLine.mutate(line)}>
                                Save
                              </Button>
                            </div>
                          ) : (
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                className="rounded p-1 hover:bg-surface-muted"
                                title="Edit line"
                                onClick={() => {
                                  setEditingLine(line);
                                  setEditDesc(line.description);
                                  setEditValue(String(line.scheduledValue));
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {done === 0 && line.changeOrderNumber === null && (
                                <button
                                  type="button"
                                  className="rounded p-1 text-tone-danger-fg hover:bg-tone-danger-soft"
                                  title="Remove line"
                                  onClick={() => removeLine.mutate(line.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
                {canManage && (
                  <TableRow>
                    <TableCell className="text-muted-foreground">+</TableCell>
                    <TableCell>
                      <Input
                        className="h-8"
                        placeholder="New line (e.g. CO#2 — added scope)"
                        value={newLineDesc}
                        onChange={(e) => setNewLineDesc(e.target.value)}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        className="h-8 text-right"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={newLineValue}
                        onChange={(e) => setNewLineValue(e.target.value)}
                      />
                    </TableCell>
                    <TableCell colSpan={2} />
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2"
                        disabled={!newLineDesc.trim() || !newLineValue || addLine.isPending}
                        onClick={() => addLine.mutate()}
                      >
                        Add
                      </Button>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Invoice / application list */}
      {isLoading ? (
        <p className="py-4 text-sm text-muted-foreground">Loading…</p>
      ) : invoices.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {isProgress ? "No payment applications yet." : "No invoices yet."}
        </p>
      ) : (
        <div className="space-y-2">
          {invoices.map((inv) => {
            const app = billing?.applications.find((a) => a.id === inv.id);
            return (
              <Card key={inv.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      {inv.applicationNumber != null && (
                        <span className="text-sm font-semibold">App #{inv.applicationNumber}</span>
                      )}
                      <span className="font-mono text-sm font-medium">{inv.invoiceNumber}</span>
                      <span className="text-sm font-medium">{money0(inv.amount)}</span>
                      <StatusBadge
                        kind="invoice"
                        value={inv.account ? (inv.account.state === "OPEN" ? inv.status : inv.account.state) : inv.status}
                      />
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {inv.periodTo && (
                        <>
                          Period {inv.periodFrom ? `${fmt(inv.periodFrom)} – ` : "to "}
                          {fmt(inv.periodTo)} ·{" "}
                        </>
                      )}
                      Issued {format(new Date(inv.issueDate), "MMM d, yyyy")}
                      {inv.dueDate && ` · Due ${format(new Date(inv.dueDate), "MMM d, yyyy")}`}
                      {inv.changeOrder && ` · from CO-${inv.changeOrder.number}`}
                    </div>
                    {app && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Work this period {money0(app.computed.completedThisPeriod)} · to date{" "}
                        {money0(app.computed.completedToDate)} ({pct(app.computed.contractSum > 0 ? app.computed.completedToDate / app.computed.contractSum : 0)})
                        {" · "}retainage {money0(app.computed.retainage)} ({app.computed.retainagePercent}%)
                        {app.computed.retainageReleased > 0 && (
                          <span className="ml-1 rounded bg-tone-success-soft px-1.5 py-0.5 font-medium text-tone-success-fg">
                            releases {money0(app.computed.retainageReleased)} retainage
                          </span>
                        )}
                      </div>
                    )}
                    {inv.account?.state === "OPEN" && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Still owed {money0(inv.account.remaining)}
                        {inv.account.remaining < Number(inv.amount) ? ` of ${money0(inv.amount)}` : ""} · payments on the job count toward it
                      </div>
                    )}
                    {inv.account?.state === "SUPERSEDED" && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Replaced by {inv.account.supersededBy ?? "a newer invoice"} — not counted again
                      </div>
                    )}
                    {inv.account?.state === "PAID" && inv.status !== "PAID" && (
                      <div className="mt-1 text-xs text-tone-success-fg">Paid — the job&apos;s payments cover it</div>
                    )}
                    {!inv.account && inv.payments.length > 0 && (
                      <div className="mt-1 text-xs text-tone-success-fg">
                        Paid {money0(paidTotal(inv))} of {money0(inv.amount)}
                        {" · "}
                        {inv.payments.length} payment{inv.payments.length > 1 ? "s" : ""}
                        {inv.paidAt && ` · settled ${format(new Date(inv.paidAt), "MMM d, yyyy")}`}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {app && inv.status === "DRAFT" && canManage && (
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openEditApp(inv)}>
                        <Pencil className="mr-1 h-3 w-3" /> Edit
                      </Button>
                    )}
                    <Select
                      value={inv.status}
                      onValueChange={(v: string | null) => v && changeStatus(inv, v)}
                    >
                      <SelectTrigger className="h-7 w-[100px] text-xs">
                        <SelectValue>{(v: string) => v || inv.status}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <a
                      href={`/api/invoices/${inv.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded border px-2 py-1 text-xs hover:bg-surface-subtle"
                    >
                      PDF
                    </a>
                    {(() => {
                      const c = tasksByInvoice.get(inv.id);
                      return c ? <TaskCountBadge open={c.open} overdue={c.overdue} compact /> : null;
                    })()}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title="Add a task for this invoice"
                      aria-label="Add a task for this invoice"
                      onClick={() => setTaskFor(inv)}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AddTaskDialog
        open={Boolean(taskFor)}
        onOpenChange={(o) => !o && setTaskFor(null)}
        context={
          taskFor
            ? { invoiceId: taskFor.id, jobId, label: `Invoice ${taskFor.invoiceNumber}`, href: `/jobs/${jobId}` }
            : undefined
        }
        defaults={taskDefaults}
        invalidateKeys={[["job", jobId]]}
      />

      {/* New / edit application */}
      <Dialog open={newInvoiceOpen} onOpenChange={setNewInvoiceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New invoice — balance due</DialogTitle>
          </DialogHeader>
          {statementLoading ? (
            <p className="text-sm text-muted-foreground">Loading payments…</p>
          ) : statementError || !statement ? (
            <p className="text-sm text-destructive">
              {(statementError as Error | null)?.message ?? "Couldn't load the payments."}
            </p>
          ) : (
            <div className="space-y-1 text-sm">
              <div className="text-xs font-medium uppercase text-muted-foreground">Charges</div>
              <ul className="divide-y">
                {statement.charges.map((c) => (
                  <li key={c.key} className="flex justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span>{c.label}</span>
                      {c.date && (
                        <span className="block text-xs text-muted-foreground">
                          {format(new Date(c.date), "MMM d, yyyy")}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {c.amount < 0 ? `−${money(-c.amount)}` : money(c.amount)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between border-t pt-2 font-medium">
                <span>Total for the job</span>
                <span className="tabular-nums">{money(statement.contractAmount)}</span>
              </div>
              <div className="pt-3 text-xs font-medium uppercase text-muted-foreground">
                Payments received
              </div>
              {statement.payments.length === 0 ? (
                <p className="py-1 text-muted-foreground">No payments received yet.</p>
              ) : (
                <ul className="divide-y">
                  {statement.payments.map((p) => (
                    <li key={p.id} className="flex justify-between gap-3 py-1.5">
                      <span className="min-w-0">
                        <span>{p.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {p.receivedDate ? format(new Date(p.receivedDate), "MMM d, yyyy") : "No date"}
                          {p.method ? ` · ${p.method}` : ""}
                          {p.reference ? ` #${p.reference}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">−{money(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {statement.payments.length > 0 && (
                <div className="flex justify-between border-t pt-2 text-muted-foreground">
                  <span>Total paid</span>
                  <span className="tabular-nums">−{money(statement.totalReceived)}</span>
                </div>
              )}
              <div className="mt-2 flex items-baseline justify-between rounded-md bg-muted px-3 py-2">
                <span className="font-medium">Balance due</span>
                <span className="text-lg font-semibold tabular-nums">{money(statement.amountDue)}</span>
              </div>
              {statement.amountDue === 0 && (
                <p className="text-xs text-muted-foreground">Nothing is owed — the job is paid in full.</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewInvoiceOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!statement || statement.amountDue <= 0 || create.isPending}
              onClick={() => statement && create.mutate(statement.amountDue)}
            >
              {create.isPending
                ? "Creating…"
                : statement
                  ? `Create invoice for ${money(statement.amountDue)}`
                  : "Create invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={appOpen} onOpenChange={setAppOpen}>
        <DialogContent size="xl" className="overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>
              {editingApp
                ? `Edit application #${editingApp.applicationNumber}`
                : `Payment application #${billing?.nextApplicationNumber ?? ""}`}
            </DialogTitle>
          </DialogHeader>
          {billing && preview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Period from">
                  <Input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} />
                </Field>
                <Field label="Period to" required>
                  <Input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} />
                </Field>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">#</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Scheduled</TableHead>
                    <TableHead className="text-right">Previous</TableHead>
                    <TableHead className="w-36 text-right">This period</TableHead>
                    <TableHead className="text-right">To date</TableHead>
                    <TableHead className="w-14 text-right">%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.lines.map((l) => {
                    const over = l.toDate > l.scheduledValue + 0.005;
                    return (
                      <TableRow key={l.sovLineId}>
                        <TableCell className="text-muted-foreground">{l.itemNo}</TableCell>
                        <TableCell>{l.description}</TableCell>
                        <TableCell className="text-right">{money(l.scheduledValue)}</TableCell>
                        <TableCell className="text-right">{money(l.previous)}</TableCell>
                        <TableCell className="text-right">
                          <Input
                            className={`h-8 text-right ${over ? "border-tone-danger" : ""}`}
                            inputMode="decimal"
                            placeholder="0.00"
                            value={work[l.sovLineId] ?? ""}
                            onChange={(e) => setWork((w) => ({ ...w, [l.sovLineId]: e.target.value }))}
                          />
                        </TableCell>
                        <TableCell className={`text-right ${over ? "text-tone-danger-fg" : ""}`}>{money(l.toDate)}</TableCell>
                        <TableCell className={`text-right ${over ? "text-tone-danger-fg" : ""}`}>{pct(l.percent)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="rounded border p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Retainage % on this application">
                    <Input
                      inputMode="decimal"
                      className={`h-8 w-24 ${badRate ? "border-tone-danger" : ""}`}
                      value={appRetainage}
                      onChange={(e) => setAppRetainage(e.target.value)}
                    />
                  </Field>
                  {billing.effectiveRetainagePercent > 0 && preview.previousRetainage > 0 && (
                    <div className="flex gap-2 pb-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => setAppRetainage(String(billing.effectiveRetainagePercent / 2))}
                      >
                        Release half ({billing.effectiveRetainagePercent / 2}%)
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setAppRetainage("0")}>
                        Release all (0%)
                      </Button>
                      {rateValue !== billing.effectiveRetainagePercent && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs"
                          onClick={() => setAppRetainage(String(billing.effectiveRetainagePercent))}
                        >
                          Keep {billing.effectiveRetainagePercent}%
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {isRelease
                    ? `Lowering the rate from ${billing.effectiveRetainagePercent}% releases ${money(preview.retainageReleased)} of retainage on this application. Later applications withhold at the new rate.`
                    : `The last issued application withheld ${billing.effectiveRetainagePercent}%. Lower it here to release retainage (0% releases everything held).`}
                </p>
              </div>

              <div className="rounded border bg-surface-subtle p-3 text-sm">
                <Row label="Total completed to date" value={money(preview.completedToDate)} />
                <Row label={`Less retainage (${preview.retainagePercent}%)`} value={`−${money(preview.retainage)}`} />
                {isRelease && <Row label="Retainage released on this application" value={money(preview.retainageReleased)} />}
                <Row label="Total earned less retainage" value={money(preview.earnedLessRetainage)} />
                <Row label="Less previous certificates" value={`−${money(preview.previousCertificates)}`} />
                <Row label="Current payment due" value={money(preview.currentDue)} bold />
                <Row label="Balance to finish (incl. retainage)" value={money(preview.balanceToFinish)} muted />
              </div>

              {!editingApp && (
                <Field label="Notes (printed on the application)">
                  <Textarea rows={2} value={appNotes} onChange={(e) => setAppNotes(e.target.value)} />
                </Field>
              )}

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={sendNow} onChange={(e) => setSendNow(e.target.checked)} />
                Mark as sent (ages into A/R immediately)
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={saveApp.isPending || !periodTo || overBilled || nothingBilled || badRate || (preview?.currentDue ?? 0) < 0}
              onClick={() => saveApp.mutate()}
            >
              {saveApp.isPending
                ? "Saving…"
                : editingApp
                  ? "Save changes"
                  : isRelease && (preview?.completedThisPeriod ?? 0) <= 0
                    ? sendNow ? "Release retainage & send" : "Create release draft"
                    : sendNow ? "Create & send" : "Create draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function fmt(iso: string) {
  return format(new Date(`${iso.slice(0, 10)}T12:00:00`), "MMM d, yyyy");
}

/** Work billed to date on one SOV line, from the issued applications. */
function lineToDate(billing: BillingSummary, sovLineId: string): number {
  let total = 0;
  for (const a of billing.applications) {
    if (a.status === "VOID" || a.status === "DRAFT") continue;
    total += a.computed.lines.find((l) => l.sovLineId === sovLineId)?.thisPeriod ?? 0;
  }
  return Math.round(total * 100) / 100;
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "warn" | "ok";
}) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-lg font-semibold ${tone === "warn" ? "text-tone-danger-fg" : tone === "ok" ? "text-tone-success-fg" : ""}`}>
        {value}
      </div>
      {sub && <div className="text-2xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Row({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between py-0.5 ${bold ? "font-semibold" : ""} ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
