"use client";

import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Pill } from "@/components/bids/pill";
import { usePrompt } from "@/components/shared/confirm-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { nextKey, type Composed, type EstimateContent, type OVERRIDE_FIELDS, type Shown } from "@/lib/bid-estimates/content";
import type { VendorQuote } from "@/lib/bid-estimates/engine/rates";
import { SOURCE_LABEL, type Labor, type Material, type Other } from "@/lib/bid-estimates/engine/rows";
import { asOptions, num, NumberInput, Pick, usd0 } from "./inputs";

type AnyRow = Shown<Material> | Shown<Labor> | Shown<Other>;
type FieldName = (typeof OVERRIDE_FIELDS)[number];
type Kind = "material" | "labor" | "other";
const FIELD_LABEL: Record<FieldName, string> = { qty: "quantity", unitCost: "unit cost", hours: "hours", amount: "amount" };
const textOf = (r: AnyRow) => ("task" in r ? r.task : r.item);
const money2 = (n: number | null) => (n === null ? "?" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));

/**
 * The cost rows the takeoff makes, and what a person changed. A change keeps
 * what the takeoff said and why it was changed; a row the takeoff has since
 * moved is flagged rather than quietly kept.
 */
export function CostsTab({ content, composed, quotes, onChange, disabled }: { content: EstimateContent; composed: Composed; quotes: VendorQuote[]; onChange: (patch: Partial<EstimateContent>) => void; disabled: boolean }) {
  const ask = usePrompt();
  const sections = composed.lineDefs.flatMap((l) => l.sections).map((value) => ({ value, label: value }));
  const lines = composed.lineDefs.map((l) => ({ value: l.key, label: l.name }));
  const taken = [...content.manual.material, ...content.manual.labor, ...content.manual.other].map((r) => r.key);

  async function change(row: AnyRow, field: FieldName) {
    const now = (row as unknown as Record<FieldName, number | null>)[field];
    const typed = await ask({ title: `Change the ${FIELD_LABEL[field]} of "${textOf(row)}"`, label: `New ${FIELD_LABEL[field]}`, defaultValue: now === null ? "" : String(now), confirmLabel: "Next" });
    if (typed === null) return;
    const value = Number(typed.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(value) || value < 0) return;
    const reason = await ask({ title: "Why is it different from the takeoff?", label: "Reason", confirmLabel: "Change it", multiline: true });
    if (!reason || reason.length < 3) return;
    const before = content.overrides.find((o) => o.key === row.key && o.field === field);
    const was = before && !row.override?.stale ? before.was : now;
    onChange({ overrides: [...content.overrides.filter((o) => !(o.key === row.key && o.field === field)), { key: row.key, field, value, was, reason }] });
  }
  async function remove(row: AnyRow) {
    const reason = await ask({ title: `Leave out "${textOf(row)}"?`, label: "Reason", confirmLabel: "Leave it out" });
    if (!reason || reason.length < 3) return;
    onChange({ removed: [...content.removed, { key: row.key, reason }], overrides: content.overrides.filter((o) => o.key !== row.key) });
  }
  const putBack = (key: string) => onChange({ overrides: content.overrides.filter((o) => o.key !== key) });
  const setManual = (kind: Kind, key: string, patch: object) => onChange({ manual: { ...content.manual, [kind]: (content.manual[kind] as { key: string }[]).map((r) => (r.key === key ? { ...r, ...patch } : r)) } as EstimateContent["manual"] });
  const dropManual = (kind: Kind, key: string) => onChange({ manual: { ...content.manual, [kind]: (content.manual[kind] as { key: string }[]).filter((r) => r.key !== key) } as EstimateContent["manual"] });
  const trace = { source: "ASSUME" as const, ref: "", quoteKey: null, note: "" };
  const addRow = (kind: Kind) => {
    const key = nextKey("m", taken);
    const section = sections[0]!.value;
    const row = kind === "material" ? { key, section, item: "New material", qty: null, unit: "EA", unitCost: null, ...trace } : kind === "labor" ? { key, section, task: "New task", hours: null, ...trace } : { key, line: lines[0]!.value, category: "Equipment", item: "New cost", amount: null, ...trace };
    onChange({ manual: { ...content.manual, [kind]: [...content.manual[kind], row] } as EstimateContent["manual"] });
  };
  const quoteOptions = [{ value: "", label: "No quote" }, ...quotes.map((q) => ({ value: q.key, label: `${q.vendor} ${q.number}`.trim() }))];

  const cell = (row: AnyRow, field: FieldName, kind: Kind, show: (n: number | null) => string) => {
    const value = (row as unknown as Record<FieldName, number | null>)[field];
    if (row.origin === "manual") return <NumberInput className="w-24" aria-label={`${textOf(row)}: ${FIELD_LABEL[field]}`} disabled={disabled} value={value} onChange={(v) => setManual(kind, row.key, { [field]: v })} />;
    const changed = content.overrides.some((o) => o.key === row.key && o.field === field);
    return <button type="button" disabled={disabled} onClick={() => change(row, field)} title={disabled ? undefined : `Change the ${FIELD_LABEL[field]}`} className={`rounded px-1 tabular-nums enabled:hover:bg-muted enabled:hover:underline ${changed ? "font-semibold" : ""}`}>{show(value)}</button>;
  };
  const what = (row: AnyRow, kind: Kind) => (
    <div className="min-w-48 space-y-1">
      {row.origin === "manual" ? <Input className="h-8" aria-label="Description" disabled={disabled} value={textOf(row)} onChange={(e) => setManual(kind, row.key, { [kind === "labor" ? "task" : "item"]: e.target.value })} /> : <span>{textOf(row)}</span>}
      {(row.ref || row.note) && row.origin === "takeoff" && <p className="text-xs text-muted-foreground">{[row.ref, row.note].filter(Boolean).join(" · ")}</p>}
      {row.override && <p className={`text-xs ${row.override.stale ? "text-tone-danger-fg" : "text-muted-foreground"}`}>{row.override.stale ? "The takeoff has changed since this was typed over. " : ""}{content.overrides.filter((o) => o.key === row.key).map((o) => `${FIELD_LABEL[o.field]} was ${o.was ?? "not priced"}: ${o.reason}`).join("; ")}</p>}
    </div>
  );
  const source = (row: AnyRow, kind: Kind) => row.origin === "manual"
    ? <div className="grid w-36 gap-1"><Pick label="Source" disabled={disabled} value={row.source} options={asOptions(SOURCE_LABEL)} onChange={(s) => setManual(kind, row.key, { source: s })} />{row.source === "QUOTE" && <Pick label="Quote" disabled={disabled} value={row.quoteKey ?? ""} options={quoteOptions} onChange={(v) => setManual(kind, row.key, { quoteKey: v || null })} />}</div>
    : <Pill tone={row.source === "ASSUME" ? "warning" : row.source === "ALLOW" ? "info" : "neutral"}>{SOURCE_LABEL[row.source]}</Pill>;
  const tools = (row: AnyRow, kind: Kind) => (
    <div className="flex justify-end">
      {row.override && <Button size="icon" variant="ghost" disabled={disabled} aria-label={`Use the takeoff's number for ${textOf(row)}`} title="Use the takeoff's number" onClick={() => putBack(row.key)}><RotateCcw className="size-4" /></Button>}
      <Button size="icon" variant="ghost" disabled={disabled} aria-label={`Remove ${textOf(row)}`} onClick={() => (row.origin === "manual" ? dropManual(kind, row.key) : void remove(row))}><Trash2 className="size-4" /></Button>
    </div>
  );
  const place = (row: AnyRow, kind: Kind) => ("line" in row
    ? row.origin === "manual" ? <Pick label="Bid line" disabled={disabled} value={row.line} options={lines} onChange={(line) => setManual(kind, row.key, { line })} className="w-36" /> : lines.find((l) => l.value === row.line)?.label
    : row.origin === "manual" ? <Pick label="Section" disabled={disabled} value={row.section} options={sections} onChange={(section) => setManual(kind, row.key, { section })} className="w-36" /> : row.section);

  const table = (title: string, kind: Kind, rows: AnyRow[], cols: string[], cells: (r: AnyRow) => React.ReactNode[], add: string) => (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="text-base">{title}</CardTitle><Button size="sm" variant="outline" disabled={disabled} onClick={() => addRow(kind)}><Plus className="mr-1 size-4" />{add}</Button></CardHeader>
      <CardContent className="relative overflow-x-auto">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing here yet. Rows appear as the takeoff is filled in.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-1 pr-2 font-medium">Section</th><th className="pr-2 font-medium">Item</th>{cols.map((c) => <th key={c} className="px-2 text-right font-medium">{c}</th>)}<th className="px-2 font-medium">Source</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key} className="border-b align-top last:border-0"><td className="py-1.5 pr-2 whitespace-nowrap text-muted-foreground">{place(r, kind)}</td><td className="py-1.5 pr-2">{what(r, kind)}</td>{cells(r).map((c, i) => <td key={i} className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">{c}</td>)}<td className="px-2 py-1.5">{source(r, kind)}</td><td>{tools(r, kind)}</td></tr>)}</tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Click a number to change it. You will be asked why, and the takeoff&rsquo;s own number is kept beside it.</p>
      {table("Material", "material", composed.rows.material, ["Qty", "Unit cost", "Total"], (r) => {
        const m = r as Shown<Material>;
        return [<>{cell(m, "qty", "material", (n) => num(n, 2))} {m.origin === "manual" ? <Input className="mt-1 ml-auto h-8 w-16" aria-label="Unit" disabled={disabled} value={m.unit} onChange={(e) => setManual("material", m.key, { unit: e.target.value })} /> : m.unit}</>, cell(m, "unitCost", "material", (n) => (n === null ? "?" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 3 })}`)), m.qty === null || m.unitCost === null ? "?" : money2(m.qty * m.unitCost)];
      }, "Add material")}
      {table("Labor", "labor", composed.rows.labor, ["Hours"], (r) => [cell(r, "hours", "labor", (n) => num(n, 1))], "Add labor")}
      {table("Equipment and other costs", "other", composed.rows.other, ["Amount"], (r) => [cell(r, "amount", "other", usd0)], "Add a cost")}
      {(content.removed.length > 0 || composed.orphanOverrides.length > 0) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Left out</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {content.removed.map((r) => <div key={r.key} className="flex items-center justify-between gap-2"><span>{r.key}: {r.reason}</span><Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange({ removed: content.removed.filter((x) => x.key !== r.key) })}>Put it back</Button></div>)}
            {composed.orphanOverrides.map((o) => <div key={`${o.key}${o.field}`} className="flex items-center justify-between gap-2"><span>A change to {o.key} ({o.reason}) no longer has a row.</span><Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange({ overrides: content.overrides.filter((x) => x !== o) })}>Clear it</Button></div>)}
          </CardContent>
        </Card>
      )}
      <Quotes content={content} disabled={disabled} onChange={onChange} used={composed.quotesUsed} today={quotes} />
    </div>
  );
}

/** Supplier quotes: the rate schedule's, plus any got for this job. */
function Quotes({ content, used, today: all, onChange, disabled }: { content: EstimateContent; used: VendorQuote[]; today: VendorQuote[]; onChange: (patch: Partial<EstimateContent>) => void; disabled: boolean }) {
  const set = (key: string, patch: Partial<VendorQuote>) => onChange({ quotes: content.quotes.map((q) => (q.key === key ? { ...q, ...patch } : q)) });
  const own = new Set(content.quotes.map((q) => q.key));
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="text-base">Supplier quotes</CardTitle><Button size="sm" variant="outline" disabled={disabled} onClick={() => onChange({ quotes: [...content.quotes, { key: nextKey("job_q", all.map((q) => q.key)), vendor: "New supplier", number: "", quotedOn: null, acceptBy: null, note: "" }] })}><Plus className="mr-1 size-4" />Add a quote</Button></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {used.filter((q) => !own.has(q.key)).map((q) => <div key={q.key} className="flex flex-wrap justify-between gap-2"><span>{q.vendor} {q.number}</span><span className="flex flex-wrap items-center gap-2 text-muted-foreground">{q.quotedOn && `quoted ${q.quotedOn}`}{q.acceptBy && ` · price held to ${q.acceptBy}`}<Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange({ quotes: [...content.quotes, { ...q }] })}>Renewed? Update the dates</Button></span></div>)}
        {content.quotes.map((q) => (
          <div key={q.key} className="grid grid-cols-2 items-end gap-2 rounded-md border p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
            <label className="grid gap-1 text-xs text-muted-foreground">Supplier<Input className="h-8" disabled={disabled} value={q.vendor} onChange={(e) => set(q.key, { vendor: e.target.value })} /></label>
            <label className="grid gap-1 text-xs text-muted-foreground">Quote number<Input className="h-8" disabled={disabled} value={q.number} onChange={(e) => set(q.key, { number: e.target.value })} /></label>
            <label className="grid gap-1 text-xs text-muted-foreground">Quoted on<Input type="date" className="h-8" disabled={disabled} value={q.quotedOn ?? ""} onChange={(e) => set(q.key, { quotedOn: e.target.value || null })} /></label>
            <label className="grid gap-1 text-xs text-muted-foreground">Price held to<Input type="date" className="h-8" disabled={disabled} value={q.acceptBy ?? ""} onChange={(e) => set(q.key, { acceptBy: e.target.value || null })} /></label>
            <Button size="icon" variant="ghost" disabled={disabled} aria-label={`Remove ${q.vendor}`} onClick={() => onChange({ quotes: content.quotes.filter((x) => x.key !== q.key) })}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {used.length === 0 && content.quotes.length === 0 && <p className="text-muted-foreground">No quoted price is used yet.</p>}
      </CardContent>
    </Card>
  );
}
