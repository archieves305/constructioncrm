"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { Callout } from "@/components/shared/callout";
import { useConfirm, usePrompt } from "@/components/shared/confirm-provider";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Pill } from "@/components/bids/pill";
import { compose, type EstimateContent } from "@/lib/bid-estimates/content";
import { reviewEstimate } from "@/lib/bid-estimates/policy";
import { ApprovalCard, ChecksCard, HistoryTab, PriceCard } from "./approval-panel";
import { CostsTab } from "./costs-tab";
import { DocumentsTab } from "./documents-panel";
import { Pick, usd0, useWarnUnsaved } from "./inputs";
import { ProposalTab } from "./proposal-tab";
import { TakeoffTab } from "./takeoff-tab";
import { STATUS_LABEL, STATUS_TONE, useEstimateAction, type Estimate } from "./use-estimate";

const YES_NO = [{ value: "", label: "Not answered" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const asText = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");

/**
 * One estimate, start to proposal. Typing changes a local copy priced by the
 * same code the server runs; nothing counts until it is saved, and the server
 * works the totals out again.
 */
export function EstimateWorkspace({ estimate: e }: { estimate: Estimate }) {
  const ask = usePrompt();
  const confirm = useConfirm();
  const saved = e.content as EstimateContent;
  const [draft, setDraft] = useState<{ base: number; content: EstimateContent } | null>(null);
  const editable = e.revision.status === "DRAFT";
  const content = (editable && draft?.content) || saved;
  const dirty = editable && draft !== null;
  const behind = dirty && draft.base !== e.revision.lockVersion;
  useWarnUnsaved(dirty);
  const composed = useMemo(() => compose(content, e.rates.data), [content, e.rates.data]);
  const review = useMemo(() => reviewEstimate(content, composed, e.policy, e.facts), [content, composed, e.policy, e.facts]);
  const save = useEstimateAction<{ lockVersion: number; content: EstimateContent }, { lockVersion: number; bidTotal: number }>(`/api/bid-estimates/${e.id}`, "PUT", (r) => `Saved at ${usd0(r.bidTotal)}`);
  const rates = useEstimateAction<{ lockVersion: number }>(`/api/bid-estimates/${e.id}/rates`, "POST", "Priced with the current rates");
  const change = (patch: Partial<EstimateContent>) => setDraft((d) => ({ base: d?.base ?? e.revision.lockVersion, content: { ...(d?.content ?? saved), ...patch } }));
  // What is typed while a save is on its way stays a change.
  const saveNow = () => {
    const sent = content;
    save.mutate({ lockVersion: draft?.base ?? e.revision.lockVersion, content: sent }, { onSuccess: (r) => setDraft((d) => (d && d.content !== sent ? { base: r.lockVersion, content: d.content } : null)) });
  };
  const gcs = e.project.opportunities.filter((o) => o.scopes.some((s) => s.scopeId === e.scope.id)).map((o) => ({ id: o.organization.id, name: o.organization.name }));
  const due = e.project.opportunities.find((o) => o.bidDueAt)?.bidDueAt ?? null;
  const quotes = [...e.rates.data.quotes.filter((q) => !content.quotes.some((x) => x.key === q.key)), ...content.quotes];
  const waiting = e.documents.filter((d) => d.asks && !d.answer).length;

  async function oneOff(kind: "marginOverride" | "crewRateOverride") {
    const margin = kind === "marginOverride";
    const typed = await ask({ title: margin ? "Use a different margin on this bid?" : "Use a different crew rate on this bid?", description: margin ? "It always goes to the approver." : "For a job with set wages.", label: margin ? "Margin (%)" : "Dollars per hour", confirmLabel: "Next" });
    const n = typed === null ? NaN : Number(typed.replace(/[%$,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return;
    const reason = await ask({ title: "Why?", label: "Reason", confirmLabel: "Use it" });
    if (!reason || reason.length < 3) return;
    change(margin ? { marginOverride: { margin: n / 100, reason } } : { crewRateOverride: { rate: n, reason } });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${e.tradeLabel}: ${e.project.name}`}
        badge={<Pill tone={STATUS_TONE[e.revision.status]}>{STATUS_LABEL[e.revision.status]}</Pill>}
        breadcrumb={[{ label: "PlanHub Bids", href: "/planhub" }, { label: e.project.number, href: `/planhub/projects/${e.project.id}` }, { label: `${e.code} R${e.revision.number}` }]}
        description={[e.packageLabel, `estimator ${e.owner.firstName} ${e.owner.lastName}`, due ? `due ${format(new Date(due), "EEE, MMM d, h:mm a")}` : "no due date"].join(" · ")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" render={<a href={`/api/bid-estimates/${e.id}/proposal`} target="_blank" rel="noreferrer" />} nativeButton={false} title={dirty ? "Shows the last saved version" : undefined}>Preview proposal</Button>
            {editable && dirty && <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "Discard your changes?", description: "Everything since the last save is lost.", confirmLabel: "Discard", tone: "danger" })) setDraft(null); }}>Discard</Button>}
            {editable && <Button size="sm" variant="brand" disabled={!dirty || behind || save.isPending} onClick={saveNow}>{save.isPending ? "Saving…" : dirty ? "Save" : "Saved"}</Button>}
          </div>
        }
      />
      {behind && !save.isPending && <Callout tone="danger" title="Someone else saved this estimate">Your changes cannot be saved over theirs. Note what you changed, then discard to see the latest version.</Callout>}
      {e.revision.reason && editable && <Callout tone="info" title="Why this revision was started">{e.revision.reason}</Callout>}
      {waiting > 0 && <Callout tone="warning" title={`${waiting} ${waiting === 1 ? "document has" : "documents have"} not been checked against this price`}>Open the Documents tab and answer {waiting === 1 ? "it" : "each one"}. Nothing can go out until then.</Callout>}
      {editable && e.rates.newer && <Callout tone="info" title="Rates have changed since this was priced" action={<Button size="sm" variant="outline" disabled={dirty || rates.isPending} onClick={() => rates.mutate({ lockVersion: e.revision.lockVersion })}>Use the current rates</Button>}>This estimate still uses version {e.rates.version}.</Callout>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Tabs defaultValue="takeoff" className="min-w-0">
          <div className="overflow-x-auto"><TabsList><TabsTrigger value="takeoff">Takeoff</TabsTrigger><TabsTrigger value="costs">Costs</TabsTrigger><TabsTrigger value="job">Job</TabsTrigger><TabsTrigger value="proposal">Proposal</TabsTrigger><TabsTrigger value="documents">Documents{waiting > 0 ? ` (${waiting})` : ""}</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList></div>
          <TabsContent value="takeoff" className="mt-4"><TakeoffTab takeoff={content.takeoff} composed={composed} rates={e.rates.data} disabled={!editable} onChange={(takeoff) => change({ takeoff })} /></TabsContent>
          <TabsContent value="costs" className="mt-4"><CostsTab content={content} composed={composed} quotes={quotes} disabled={!editable} onChange={change} /></TabsContent>
          <TabsContent value="job" className="mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">About the job</CardTitle></CardHeader>
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
                {([["publicWork", "Is it public work?"], ["prevailingWage", "Are wages set (Davis-Bacon or similar)?"], ["bondRequired", "Is a bond required?"]] as const).map(([k, label]) => <label key={k} className="grid gap-1">{label}<Pick label={label} disabled={!editable} value={asText(content.conditions[k])} options={YES_NO} onChange={(v) => change({ conditions: { ...content.conditions, [k]: v === "" ? null : v === "yes" } })} /></label>)}
                <label className="grid gap-1">Kind of building<Pick label="Kind of building" disabled={!editable} value={content.buildingType} options={[{ value: "residential" as const, label: "Residential" }, { value: "commercial" as const, label: "Commercial" }, { value: "retail" as const, label: "Retail" }]} onChange={(buildingType) => change({ buildingType })} /></label>
                <OneOff label="Margin" value={content.marginOverride ? `${(content.marginOverride.margin * 100).toFixed(1)}%: ${content.marginOverride.reason}` : `${(composed.carriedMargin * 100).toFixed(0)}% from the price level`} set={Boolean(content.marginOverride)} disabled={!editable} onSet={() => void oneOff("marginOverride")} onClear={() => change({ marginOverride: null })} />
                <OneOff label="Crew rate" value={content.crewRateOverride ? `$${content.crewRateOverride.rate} an hour: ${content.crewRateOverride.reason}` : `$${e.rates.data.crewRate[composed.trade]} an hour`} set={Boolean(content.crewRateOverride)} disabled={!editable} onSet={() => void oneOff("crewRateOverride")} onClear={() => change({ crewRateOverride: null })} />
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="proposal" className="mt-4"><ProposalTab estimateId={e.id} content={content} composed={composed} gcs={gcs} disabled={!editable} onChange={change} /></TabsContent>
          <TabsContent value="documents" className="mt-4"><DocumentsTab estimate={e} dirty={dirty} /></TabsContent>
          <TabsContent value="history" className="mt-4"><HistoryTab estimate={e} /></TabsContent>
        </Tabs>
        <aside className="space-y-4"><PriceCard composed={composed} /><ApprovalCard estimate={e} review={review} dirty={dirty} /><ChecksCard review={review} /><Link className="text-sm underline" href={`/planhub/projects/${e.project.id}`}>Back to the project</Link></aside>
      </div>
    </div>
  );
}

const OneOff = ({ label, value, set, onSet, onClear, disabled }: { label: string; value: string; set: boolean; onSet: () => void; onClear: () => void; disabled: boolean }) => (
  <div className="grid gap-1"><span>{label}</span><div className="flex flex-wrap items-center gap-2"><span className="text-muted-foreground">{value}</span><Button size="sm" variant="ghost" disabled={disabled} onClick={set ? onClear : onSet}>{set ? "Use the usual one" : "Change…"}</Button></div></div>
);
