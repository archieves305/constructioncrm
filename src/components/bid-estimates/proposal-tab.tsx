"use client";

import { Plus, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/shared/confirm-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { nextKey, type Alternate, type Composed, type EstimateContent, type Wording } from "@/lib/bid-estimates/content";
import { TIER_LABEL, type Tier } from "@/lib/bid-estimates/engine/rates";
import { asOptions, NumberInput, Pick, usd0 } from "./inputs";
import { useEstimateAction } from "./use-estimate";

/** What the GC reads. Our cost and margin never appear here; the checks refuse them. */
export function ProposalTab({ estimateId, content, composed, gcs, onChange, disabled }: { estimateId: string; content: EstimateContent; composed: Composed; gcs: { id: string; name: string }[]; onChange: (patch: Partial<EstimateContent>) => void; disabled: boolean }) {
  const confirm = useConfirm();
  const w = content.wording;
  const set = (patch: Partial<Wording>) => onChange({ wording: { ...w, ...patch } });
  const suggest = useEstimateAction<{ content: EstimateContent }, Wording>(`/api/bid-estimates/${estimateId}/wording`, "POST", "Wording written from the takeoff. Read it, then save");
  async function rewrite() {
    const written = w.scope.length + w.inclusions.length + w.exclusions.length > 0;
    if (written && !(await confirm({ title: "Write the wording again from the takeoff?", description: "This replaces everything on this tab except the alternates and GC prices.", confirmLabel: "Replace it" }))) return;
    suggest.mutate({ content }, { onSuccess: (wording) => onChange({ wording }) });
  }
  const share = w.payments.reduce((s, p) => s + p.percent, 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-prose text-sm text-muted-foreground">Text in [brackets] is a blank for you to fill; nothing goes out while one is left.</p>
        <Button size="sm" variant="outline" disabled={disabled || suggest.isPending} onClick={rewrite}>Write it from the takeoff</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Opening">
          <Area label="Based on these documents" rows={2} value={w.documents} disabled={disabled} onChange={(documents) => set({ documents })} />
          <Area label="Introduction" rows={4} value={w.intro} disabled={disabled} onChange={(intro) => set({ intro })} />
          <label className="flex items-center gap-2 text-sm">Price good for <NumberInput className="w-20" aria-label="Days the price is good for" disabled={disabled} value={w.validityDays} onChange={(v) => set({ validityDays: Math.max(1, Math.round(v ?? 30)) })} /> days</label>
        </Section>
        <Section title="Price level">
          <label className="grid gap-1 text-xs text-muted-foreground">Price for every GC<Pick label="Price level" disabled={disabled} value={content.tier} options={tierOptions(composed)} onChange={(tier) => onChange({ tier })} /></label>
          <p className="text-xs text-muted-foreground">Introductory pricing shows as a named discount with our standard price beside it, and always needs approval.</p>
          <div className="space-y-2">
            <p className="text-sm font-medium">A different price for one GC</p>
            {content.variants.map((v) => (
              <div key={v.organizationId} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{v.name}</span><Pick className="w-56" label={`${v.name}: price level`} disabled={disabled} value={v.tier} options={tierOptions(composed)} onChange={(tier) => onChange({ variants: content.variants.map((x) => (x.organizationId === v.organizationId ? { ...x, tier } : x)) })} /><Button size="icon" variant="ghost" disabled={disabled} aria-label={`Remove the price for ${v.name}`} onClick={() => onChange({ variants: content.variants.filter((x) => x.organizationId !== v.organizationId) })}><Trash2 className="size-4" /></Button></div>
            ))}
            {gcs.some((g) => !content.variants.some((v) => v.organizationId === g.id)) && <Pick label="Add a GC with its own price" disabled={disabled} value="" options={[{ value: "", label: "Add a GC…" }, ...gcs.filter((g) => !content.variants.some((v) => v.organizationId === g.id)).map((g) => ({ value: g.id, label: g.name }))]} onChange={(id) => { const g = gcs.find((x) => x.id === id); if (g) onChange({ variants: [...content.variants, { organizationId: g.id, name: g.name, tier: "preferred" }] }); }} />}
          </div>
        </Section>
        <Titled title="Scope of work" add="Add to the scope" items={w.scope} disabled={disabled} onChange={(scope) => set({ scope })} />
        <Titled title="Clarifications" add="Add a clarification" items={w.clarifications} disabled={disabled} onChange={(clarifications) => set({ clarifications })} />
        <Lines title="Included" add="Add an inclusion" items={w.inclusions} disabled={disabled} onChange={(inclusions) => set({ inclusions })} />
        <Lines title="Not included" add="Add an exclusion" items={w.exclusions} disabled={disabled} onChange={(exclusions) => set({ exclusions })} />
        <Alternates content={content} composed={composed} disabled={disabled} onChange={(alternates) => onChange({ alternates })} />
        <Section title="Payment schedule" action={<Add disabled={disabled} onClick={() => set({ payments: [...w.payments, { milestone: "New milestone", percent: 0 }] })} label="Add a milestone" />}>
          {w.payments.map((p, i) => <div key={i} className="flex items-center gap-2"><Input className="h-8 flex-1" aria-label="Milestone" disabled={disabled} value={p.milestone} onChange={(e) => set({ payments: w.payments.map((x, j) => (j === i ? { ...x, milestone: e.target.value } : x)) })} /><NumberInput className="w-20" aria-label={`${p.milestone}: percent`} disabled={disabled} value={p.percent} onChange={(v) => set({ payments: w.payments.map((x, j) => (j === i ? { ...x, percent: v ?? 0 } : x)) })} /><span className="text-sm">%</span><Drop disabled={disabled} label={p.milestone} onClick={() => set({ payments: w.payments.filter((_, j) => j !== i) })} /></div>)}
          <p className={`text-sm ${Math.abs(share - 100) < 0.001 ? "text-muted-foreground" : "text-tone-danger-fg"}`}>Adds up to {share}%</p>
        </Section>
        <Section title="Unit prices" action={<Add disabled={disabled} onClick={() => set({ unitPrices: [...w.unitPrices, { item: "New item", unit: "EA", price: "[price]" }] })} label="Add a unit price" />}>
          {w.unitPrices.length === 0 && <p className="text-sm text-muted-foreground">None.</p>}
          {w.unitPrices.map((u, i) => <div key={i} className="flex flex-wrap items-center gap-2">{(["item", "unit", "price"] as const).map((f) => <Input key={f} className={`h-8 ${f === "item" ? "min-w-40 flex-1" : "w-24"}`} aria-label={`Unit price ${i + 1}: ${f}`} disabled={disabled} value={u[f]} onChange={(e) => set({ unitPrices: w.unitPrices.map((x, j) => (j === i ? { ...x, [f]: e.target.value } : x)) })} />)}<Drop disabled={disabled} label={u.item} onClick={() => set({ unitPrices: w.unitPrices.filter((_, j) => j !== i) })} /></div>)}
        </Section>
      </div>
    </div>
  );
}

const tierOptions = (c: Composed) => asOptions(TIER_LABEL).map((o) => ({ ...o, label: `${o.label} · ${usd0(c.byTier[o.value as Tier])}` }));
const Section = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => <Card className="min-w-0"><CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="text-base">{title}</CardTitle>{action}</CardHeader><CardContent className="space-y-3">{children}</CardContent></Card>;
const Add = ({ onClick, label, disabled }: { onClick: () => void; label: string; disabled: boolean }) => <Button size="sm" variant="ghost" disabled={disabled} onClick={onClick}><Plus className="mr-1 size-4" />{label}</Button>;
const Drop = ({ onClick, label, disabled }: { onClick: () => void; label: string; disabled: boolean }) => <Button size="icon" variant="ghost" disabled={disabled} aria-label={`Remove ${label.slice(0, 60)}`} onClick={onClick}><Trash2 className="size-4" /></Button>;
const Area = ({ label, value, onChange, rows, disabled }: { label: string; value: string; onChange: (v: string) => void; rows: number; disabled: boolean }) => <label className="grid gap-1 text-xs text-muted-foreground">{label}<Textarea rows={rows} className="text-sm text-foreground" disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} /></label>;

function Titled({ title, add, items, onChange, disabled }: { title: string; add: string; items: { title: string; text: string }[]; onChange: (x: { title: string; text: string }[]) => void; disabled: boolean }) {
  const set = (i: number, patch: object) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return <Section title={title} action={<Add disabled={disabled} label={add} onClick={() => onChange([...items, { title: "New heading", text: "" }])} />}>{items.map((x, i) => <div key={i} className="space-y-1"><div className="flex gap-2"><Input className="h-8 font-medium" aria-label={`${title} ${i + 1}: heading`} disabled={disabled} value={x.title} onChange={(e) => set(i, { title: e.target.value })} /><Drop disabled={disabled} label={x.title} onClick={() => onChange(items.filter((_, j) => j !== i))} /></div><Textarea rows={3} aria-label={`${title} ${i + 1}: text`} disabled={disabled} value={x.text} onChange={(e) => set(i, { text: e.target.value })} /></div>)}</Section>;
}
function Lines({ title, add, items, onChange, disabled }: { title: string; add: string; items: string[]; onChange: (x: string[]) => void; disabled: boolean }) {
  return <Section title={title} action={<Add disabled={disabled} label={add} onClick={() => onChange([...items, "New line"])} />}>{items.map((x, i) => <div key={i} className="flex gap-2"><Textarea rows={2} aria-label={`${title} ${i + 1}`} disabled={disabled} value={x} onChange={(e) => onChange(items.map((y, j) => (j === i ? e.target.value : y)))} /><Drop disabled={disabled} label={x} onClick={() => onChange(items.filter((_, j) => j !== i))} /></div>)}</Section>;
}

function Alternates({ content, composed, onChange, disabled }: { content: EstimateContent; composed: Composed; onChange: (a: Alternate[]) => void; disabled: boolean }) {
  const set = (key: string, patch: Partial<Alternate>) => onChange(content.alternates.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  const add = (kind: Alternate["kind"]) => onChange([...content.alternates, { key: nextKey("a", content.alternates.map((a) => a.key)), title: kind === "SPACING" ? "24\" o.c. framing" : "New alternate", text: "", kind, spacing: kind === "SPACING" ? 24 : null, wallKeys: [], amount: null, designAccepted: false, gcAccepted: false }]);
  return (
    <Section title="Alternates" action={<div className="flex">{composed.trade === "drywall" && <Add disabled={disabled} label="Stud spacing" onClick={() => add("SPACING")} />}<Add disabled={disabled} label="Add or deduct" onClick={() => add("AMOUNT")} /></div>}>
      <p className="text-xs text-muted-foreground">An alternate never changes the base price. Record the engineer&rsquo;s and the GC&rsquo;s acceptance before building it into the bid.</p>
      {content.alternates.map((a) => {
        const delta = composed.alternates.find((x) => x.key === a.key)?.delta ?? null;
        return (
          <div key={a.key} className="space-y-2 rounded-md border p-3">
            <div className="flex gap-2"><Input className="h-8 font-medium" aria-label="Alternate" disabled={disabled} value={a.title} onChange={(e) => set(a.key, { title: e.target.value })} /><Drop disabled={disabled} label={a.title} onClick={() => onChange(content.alternates.filter((x) => x.key !== a.key))} /></div>
            <Textarea rows={2} aria-label={`${a.title}: text`} disabled={disabled} value={a.text} onChange={(e) => set(a.key, { text: e.target.value })} />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {a.kind === "SPACING" ? <><Pick className="w-28" label="Spacing" disabled={disabled} value={a.spacing ?? 24} options={[12, 16, 24].map((value) => ({ value: value as 12 | 16 | 24, label: `${value}" o.c.` }))} onChange={(spacing) => set(a.key, { spacing })} /><span>{delta === null ? "Priced once the takeoff is complete" : `${delta < 0 ? "Deduct" : "Add"} ${usd0(Math.abs(delta))}`}</span></> : <label className="flex items-center gap-2">Add, or minus to deduct ($)<NumberInput className="w-28" aria-label={`${a.title}: amount`} disabled={disabled} value={a.amount} onChange={(amount) => set(a.key, { amount })} /></label>}
              <label className="flex items-center gap-1.5"><input type="checkbox" disabled={disabled} checked={a.designAccepted} onChange={(e) => set(a.key, { designAccepted: e.target.checked })} /> Engineer accepted</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" disabled={disabled} checked={a.gcAccepted} onChange={(e) => set(a.key, { gcAccepted: e.target.checked })} /> GC accepted</label>
            </div>
          </div>
        );
      })}
    </Section>
  );
}
