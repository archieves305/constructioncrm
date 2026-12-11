"use client";

import { useState } from "react";
import { format } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Trash2 } from "lucide-react";
import { NumberInput, Pick } from "@/components/bid-estimates/inputs";
import { useEstimateAction } from "@/components/bid-estimates/use-estimate";
import { Callout } from "@/components/shared/callout";
import { usePrompt } from "@/components/shared/confirm-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TIER_LABEL, TIERS, TRADE_LABEL, TRADES, type RateSchedule } from "@/lib/bid-estimates/engine/rates";
import type { ApprovalPolicy } from "@/lib/bid-estimates/policy";
import { fetchJson, retryServerErrors } from "@/lib/fetch-json";

type Versioned<T> = { version: number; data: T; note: string; createdAt: string };
type Settings = { rates: Versioned<RateSchedule>; policy: Versioned<ApprovalPolicy>; history: { id: string; kind: "RATES" | "POLICY"; version: number; note: string; createdAt: string }[]; people: { id: string; firstName: string; lastName: string }[]; canEdit: boolean };

export default function BidEstimatingSettingsPage() {
  const q = useQuery<Settings>({ queryKey: ["bid-estimating-settings"], queryFn: () => fetchJson("/api/admin/bid-estimating"), retry: retryServerErrors });
  if (q.isLoading) return <ListSkeleton rows={6} />;
  if (!q.data) return <EmptyState icon={Calculator} title="These settings could not be loaded" description={(q.error as Error | null)?.message ?? ""} />;
  const s = q.data;
  const approver = s.people.find((p) => p.id === s.policy.data.approverUserId);
  return (
    <div className="space-y-4">
      <PageHeader title="Bid Estimating" description="What drywall and plumbing bids are priced with, and who may send a price out. Every change is a new version; estimates already priced keep the version they used." />
      {!s.policy.data.approverUserId && <Callout tone="warning" title="No approver is set">Until one is named, no bid can be sent for approval. After that only the approver can change this page.</Callout>}
      {!s.canEdit && <Callout tone="info">Only {approver ? `${approver.firstName} ${approver.lastName}` : "the approver"} can change these.</Callout>}
      <PolicyForm key={`p${s.policy.version}`} settings={s} />
      <RatesForm key={`r${s.rates.version}`} settings={s} />
      <Card><CardHeader><CardTitle className="text-base">Changes</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{s.history.map((h) => <p key={h.id}>{h.kind === "RATES" ? "Rates" : "Limits"} v{h.version} · {format(new Date(h.createdAt), "MMM d, yyyy")}: {h.note}</p>)}</CardContent></Card>
    </div>
  );
}

function useSave(kind: "RATES" | "POLICY", baseVersion: number) {
  const ask = usePrompt();
  const qc = useQueryClient();
  const save = useEstimateAction<{ kind: string; baseVersion: number; data: unknown; note: string }>("/api/admin/bid-estimating", "POST", "Saved as a new version");
  return { pending: save.isPending, run: async (data: unknown) => {
    const note = await ask({ title: "Save this as a new version?", label: "What changed", confirmLabel: "Save" });
    if (note && note.length >= 3) save.mutate({ kind, baseVersion, data, note }, { onSuccess: () => void qc.invalidateQueries({ queryKey: ["bid-estimating-settings"] }) });
  } };
}

const Row = ({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-48 flex-1">{label}{help && <span className="block text-xs text-muted-foreground">{help}</span>}</span><div className="flex items-center gap-2">{children}</div></div>;
const pct = (n: number) => Math.round(n * 10000) / 100;

function PolicyForm({ settings: s }: { settings: Settings }) {
  const [p, setP] = useState(s.policy.data);
  const save = useSave("POLICY", s.policy.version);
  const off = !s.canEdit;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Who may send a price out</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <Row label="Approver" help="Approves anything over the limits, public work, set wages and introductory pricing"><Pick className="w-56" label="Approver" disabled={off} value={p.approverUserId ?? ""} options={[{ value: "", label: "Not set" }, ...s.people.map((x) => ({ value: x.id, label: `${x.firstName} ${x.lastName}` }))]} onChange={(v) => setP({ ...p, approverUserId: v || null })} /></Row>
        {TRADES.map((t) => (
          <div key={t} className="space-y-3 border-t pt-3">
            <Row label={`${TRADE_LABEL[t]}: pilot`} help="While on, the approver approves every bid"><label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={off} checked={p.pilot[t]} onChange={(e) => setP({ ...p, pilot: { ...p.pilot, [t]: e.target.checked } })} /> On</label></Row>
            <Row label={`${TRADE_LABEL[t]}: the estimator may release up to ($)`} help="Applies once the pilot is off"><NumberInput className="w-28" aria-label={`${TRADE_LABEL[t]} limit`} disabled={off} value={p.releaseLimit[t]} onChange={(v) => setP({ ...p, releaseLimit: { ...p.releaseLimit, [t]: v ?? 0 } })} /></Row>
          </div>
        ))}
        <div className="space-y-3 border-t pt-3">
          <Row label="Largest single allowance without approval ($)"><NumberInput className="w-28" aria-label="Largest allowance" disabled={off} value={p.allowanceEach} onChange={(v) => setP({ ...p, allowanceEach: v ?? 0 })} /></Row>
          <Row label="All allowances, as a share of direct cost (%)"><NumberInput className="w-28" aria-label="Allowance share" disabled={off} value={pct(p.allowanceShare)} onChange={(v) => setP({ ...p, allowanceShare: (v ?? 0) / 100 })} /></Row>
          <Row label="Warn when a supplier quote is older than (days)"><NumberInput className="w-28" aria-label="Quote age" disabled={off} value={p.staleQuoteDays} onChange={(v) => setP({ ...p, staleQuoteDays: Math.max(1, Math.round(v ?? 90)) })} /></Row>
        </div>
        {!off && <Button variant="brand" size="sm" disabled={save.pending || p === s.policy.data || !p.approverUserId} onClick={() => void save.run(p)}>Save limits…</Button>}
      </CardContent>
    </Card>
  );
}

function RatesForm({ settings: s }: { settings: Settings }) {
  const [r, setR] = useState(s.rates.data);
  const [find, setFind] = useState("");
  const save = useSave("RATES", s.rates.version);
  const off = !s.canEdit;
  const share = (label: string, value: number, on: (v: number) => void) => <NumberInput className="w-20" aria-label={label} disabled={off} value={pct(value)} onChange={(v) => on((v ?? 0) / 100)} />;
  const shown = r.prices.filter((p) => p.label.toLowerCase().includes(find.trim().toLowerCase()));
  const quoteOptions = [{ value: "", label: "No quote" }, ...r.quotes.map((q) => ({ value: q.key, label: `${q.vendor} ${q.number}`.trim() }))];
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Rates and prices (version {s.rates.version})</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
          {TRADES.map((t) => <Row key={t} label={`${TRADE_LABEL[t]} crew rate ($ an hour)`}><NumberInput className="w-20" aria-label={`${TRADE_LABEL[t]} crew rate`} disabled={off} value={r.crewRate[t]} onChange={(v) => setR({ ...r, crewRate: { ...r.crewRate, [t]: v ?? 0 } })} /></Row>)}
          <Row label="Supervision rate ($ an hour)"><NumberInput className="w-20" aria-label="Supervision rate" disabled={off} value={r.supervisionRate} onChange={(v) => setR({ ...r, supervisionRate: v ?? 0 })} /></Row>
          <Row label="Supervision hours, share of field hours (%)">{share("Supervision share", r.supervisionShare, (supervisionShare) => setR({ ...r, supervisionShare }))}</Row>
          <Row label="Sales tax on material (%)">{share("Sales tax", r.salesTax, (salesTax) => setR({ ...r, salesTax }))}</Row>
          <Row label="Board waste (%)">{share("Board waste", r.boardWaste, (boardWaste) => setR({ ...r, boardWaste }))}</Row>
          {TRADES.map((t) => <Row key={t} label={`${TRADE_LABEL[t]} contingency (%)`}>{share(`${TRADE_LABEL[t]} contingency`, r.contingency[t], (v) => setR({ ...r, contingency: { ...r.contingency, [t]: v } }))}</Row>)}
          {TIERS.flatMap((tier) => TRADES.map((t) => <Row key={`${tier}${t}`} label={`${TIER_LABEL[tier]} margin, ${TRADE_LABEL[t].toLowerCase()} (%)`}>{share(`${TIER_LABEL[tier]} ${t} margin`, r.margin[tier][t], (v) => setR({ ...r, margin: { ...r.margin, [tier]: { ...r.margin[tier], [t]: v } } }))}</Row>))}
        </div>
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-sm font-medium">Supplier quotes</h3>
          {r.quotes.map((q) => {
            const set = (patch: Partial<typeof q>) => setR({ ...r, quotes: r.quotes.map((x) => (x.key === q.key ? { ...x, ...patch } : x)) });
            return <div key={q.key} className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr]"><Input className="h-8" aria-label="Supplier" disabled={off} value={q.vendor} onChange={(e) => set({ vendor: e.target.value })} /><Input className="h-8" aria-label={`${q.vendor}: quote number`} disabled={off} value={q.number} onChange={(e) => set({ number: e.target.value })} /><label className="text-xs text-muted-foreground">Quoted<Input type="date" className="h-8" disabled={off} value={q.quotedOn ?? ""} onChange={(e) => set({ quotedOn: e.target.value || null })} /></label><label className="text-xs text-muted-foreground">Held to<Input type="date" className="h-8" disabled={off} value={q.acceptBy ?? ""} onChange={(e) => set({ acceptBy: e.target.value || null })} /></label></div>;
          })}
          {!off && <Button size="sm" variant="ghost" onClick={() => setR({ ...r, quotes: [...r.quotes, { key: freeKey("quote", r.quotes.map((q) => q.key)), vendor: "New supplier", number: "", quotedOn: null, acceptBy: null, note: "" }] })}>Add a quote</Button>}
        </div>
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-medium">Material prices</h3><Input className="h-8 w-56" placeholder="Find a material" value={find} onChange={(e) => setFind(e.target.value)} /></div>
          <div className="relative max-h-[28rem] overflow-auto rounded-md border"><table className="w-full text-sm"><thead className="sticky top-0 bg-background"><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2 font-medium">Material</th><th className="font-medium">Unit</th><th className="text-right font-medium">Price</th><th className="px-2 font-medium">From</th><th /></tr></thead><tbody>
            {shown.map((p) => {
              const set = (patch: Partial<typeof p>) => setR({ ...r, prices: r.prices.map((x) => (x.key === p.key ? { ...x, ...patch } : x)) });
              const added = !s.rates.data.prices.some((x) => x.key === p.key);
              return <tr key={p.key} className="border-b last:border-0"><td className="p-2">{added ? <Input className="h-8" aria-label="Material" value={p.label} onChange={(e) => set({ label: e.target.value })} /> : p.label}</td><td>{added ? <Input className="h-8 w-16" aria-label="Unit" value={p.unit} onChange={(e) => set({ unit: e.target.value })} /> : p.unit}</td><td className="text-right"><NumberInput className="ml-auto w-24" aria-label={`${p.label}: price`} disabled={off} value={p.price} onChange={(v) => set({ price: v ?? 0 })} /></td><td className="px-2"><Pick className="min-w-44" label={`${p.label}: quote`} disabled={off} value={p.quoteKey ?? ""} options={p.quoteKey ? quoteOptions : [{ value: "", label: p.source === "FERG" ? "Ferguson price" : p.source === "QUOTE" ? "Quote" : "Assumed" }, ...quoteOptions.slice(1)]} onChange={(v) => set({ quoteKey: v || null, source: v ? "QUOTE" : "ASSUME" })} /></td><td>{added && <Button size="icon" variant="ghost" aria-label={`Remove ${p.label}`} onClick={() => setR({ ...r, prices: r.prices.filter((x) => x.key !== p.key) })}><Trash2 className="size-4" /></Button>}</td></tr>;
            })}
          </tbody></table></div>
          {!off && <div className="flex flex-wrap gap-2">{([["pvc_", "pipe"], ["item_", "other material"]] as const).map(([prefix, name]) => <Button key={prefix} size="sm" variant="ghost" onClick={() => { setFind(""); setR({ ...r, prices: [{ key: freeKey(`${prefix}x`, r.prices.map((p) => p.key)), label: `New ${name}`, unit: prefix === "pvc_" ? "LF" : "EA", price: 0, source: "ASSUME", quoteKey: null }, ...r.prices] }); }}>Add {name}</Button>)}</div>}
        </div>
        {!off && <Button variant="brand" size="sm" disabled={save.pending || r === s.rates.data} onClick={() => void save.run(r)}>Save rates…</Button>}
      </CardContent>
    </Card>
  );
}

function freeKey(prefix: string, taken: string[]): string {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}
