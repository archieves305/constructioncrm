"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { nextKey, type Composed } from "@/lib/bid-estimates/content";
import { usualExtraStuds, wallArea } from "@/lib/bid-estimates/engine/drywall";
import { HOURS_PER_LF } from "@/lib/bid-estimates/engine/plumbing";
import type { RateSchedule } from "@/lib/bid-estimates/engine/rates";
import { INSULATION_LABEL, PIPE_SYSTEM_LABEL, SPACINGS, STUD_LABEL, WALL_KIND_LABEL, type DrywallTakeoff, type Fixture, type Pipe, type PlumbingTakeoff, type Takeoff, type Wall } from "@/lib/bid-estimates/engine/takeoff-schema";
import { asOptions, num, NumberInput, Pick, usd0 } from "./inputs";

/** What was measured. Every number drives the cost rows; nothing here is a price we show a GC. */
export function TakeoffTab({ takeoff, composed, rates, onChange, disabled }: { takeoff: Takeoff; composed: Composed; rates: RateSchedule; onChange: (t: Takeoff) => void; disabled: boolean }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Leave a number empty until you know it; type 0 when there is none. Empty numbers are shaded, and the estimate cannot be approved until they are filled.</p>
      {takeoff.trade === "drywall" ? <Drywall t={takeoff} composed={composed} onChange={onChange} disabled={disabled} /> : <Plumbing t={takeoff} composed={composed} rates={rates} onChange={onChange} disabled={disabled} />}
    </div>
  );
}

const Labeled = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <label className={`grid min-w-0 gap-1 text-xs text-muted-foreground ${className ?? ""}`}><span className="truncate">{label}</span>{children}</label>
);

type NumKey<T> = { [K in keyof T]: T[K] extends number | null ? K : never }[keyof T];
type Item<T> = { key: NumKey<T>; label: string; ref?: keyof T; note?: string };

/** One measured quantity per line, with where it came from. */
function Quantities<T extends object>({ title, items, value, onChange, disabled, children }: { title: string; items: Item<T>[]; value: T; onChange: (patch: Partial<T>) => void; disabled: boolean; children?: React.ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {items.map((x) => (
          <div key={String(x.key)} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-40 flex-1">{x.label}{x.note && <span className="block text-xs text-muted-foreground">{x.note}</span>}</span>
            {x.ref && <Input className="h-8 w-32" placeholder="Sheet" aria-label={`${x.label}: sheet or source`} disabled={disabled} value={String(value[x.ref] ?? "")} onChange={(e) => onChange({ [x.ref as string]: e.target.value } as Partial<T>)} />}
            <NumberInput className="w-24" aria-label={x.label} disabled={disabled} value={value[x.key] as number | null} onChange={(v) => onChange({ [x.key]: v } as Partial<T>)} />
          </div>
        ))}
        {children}
      </CardContent>
    </Card>
  );
}

function Drywall({ t, composed, onChange, disabled }: { t: DrywallTakeoff; composed: Composed; onChange: (t: DrywallTakeoff) => void; disabled: boolean }) {
  const set = (patch: Partial<DrywallTakeoff>) => onChange({ ...t, ...patch });
  const setWall = (key: string, patch: Partial<Wall>) => set({ walls: t.walls.map((w) => (w.key === key ? { ...w, ...patch } : w)) });
  const add = () => set({ walls: [...t.walls, { key: nextKey("w", t.walls.map((w) => w.key)), label: `Wall type ${t.walls.length + 1}`, kind: "DECK", lf: null, height: null, stud: "362_20", spacing: 16, faces: 2, layers: 1, board: "TYPE_X", insulation: "NONE", extraStuds: null, rating: "", ref: "" }] });
  const d = composed.drywall;
  const P = { value: t, onChange: set, disabled };
  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Walls</CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={t.trueGauge} onChange={(e) => set({ trueGauge: e.target.checked })} /> Plans ask for true-gauge studs</label>
            <Button size="sm" variant="outline" disabled={disabled} onClick={add}><Plus className="mr-1 size-4" />Add a wall type</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {t.walls.length === 0 && <p className="text-sm text-muted-foreground">No walls yet. Add one for each wall type on the partition schedule.</p>}
          {t.walls.map((w) => (
            <div key={w.key} className="space-y-2 rounded-md border p-3">
              <div className="flex items-end gap-2">
                <Labeled label="Wall type" className="flex-1"><Input className="h-8" disabled={disabled} value={w.label} onChange={(e) => setWall(w.key, { label: e.target.value })} /></Labeled>
                <Button size="icon" variant="ghost" aria-label={`Remove ${w.label}`} disabled={disabled} onClick={() => set({ walls: t.walls.filter((x) => x.key !== w.key) })}><Trash2 className="size-4" /></Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                <Labeled label="Kind" className="col-span-2"><Pick label={`${w.label}: kind`} disabled={disabled} value={w.kind} options={asOptions(WALL_KIND_LABEL)} onChange={(kind) => setWall(w.key, { kind, ...(kind === "FURRING" || kind === "HEADER" ? { faces: 1 as const } : {}) })} /></Labeled>
                <Labeled label="Length (LF)"><NumberInput aria-label={`${w.label}: length`} disabled={disabled} value={w.lf} onChange={(lf) => setWall(w.key, { lf })} /></Labeled>
                <Labeled label="Height (ft)"><NumberInput aria-label={`${w.label}: height`} disabled={disabled} value={w.height} onChange={(height) => setWall(w.key, { height })} /></Labeled>
                <Labeled label="Stud"><Pick label={`${w.label}: stud`} disabled={disabled} value={w.stud} options={asOptions(STUD_LABEL)} onChange={(stud) => setWall(w.key, { stud })} /></Labeled>
                <Labeled label="Spacing"><Pick label={`${w.label}: spacing`} disabled={disabled} value={w.spacing} options={SPACINGS.map((value) => ({ value, label: `${value}" o.c.` }))} onChange={(spacing) => setWall(w.key, { spacing })} /></Labeled>
                <Labeled label="Sides with board"><Pick label={`${w.label}: sides`} disabled={disabled} value={w.faces} options={[{ value: 2 as const, label: "Both" }, { value: 1 as const, label: "One" }]} onChange={(faces) => setWall(w.key, { faces })} /></Labeled>
                <Labeled label="Layers per side"><Pick label={`${w.label}: layers`} disabled={disabled} value={w.layers} options={[{ value: 1 as const, label: "1" }, { value: 2 as const, label: "2" }]} onChange={(layers) => setWall(w.key, { layers })} /></Labeled>
                <Labeled label="Board"><Pick label={`${w.label}: board`} disabled={disabled} value={w.board} options={[{ value: "TYPE_X" as const, label: "5/8\" Type X" }, { value: "MR" as const, label: "Moisture-resistant" }]} onChange={(board) => setWall(w.key, { board })} /></Labeled>
                <Labeled label="Insulation"><Pick label={`${w.label}: insulation`} disabled={disabled} value={w.insulation} options={asOptions(INSULATION_LABEL)} onChange={(insulation) => setWall(w.key, { insulation })} /></Labeled>
                <Labeled label="Extra studs"><NumberInput className="border-input bg-background" placeholder={w.lf === null ? "usual" : `usual ${usualExtraStuds(w.kind, w.lf)}`} aria-label={`${w.label}: extra studs`} disabled={disabled} value={w.extraStuds} onChange={(extraStuds) => setWall(w.key, { extraStuds })} /></Labeled>
                <Labeled label="Rating"><Input className="h-8" placeholder="UL U419" disabled={disabled} value={w.rating} onChange={(e) => setWall(w.key, { rating: e.target.value })} /></Labeled>
                <Labeled label="Sheet"><Input className="h-8" placeholder="A1.0" disabled={disabled} value={w.ref} onChange={(e) => setWall(w.key, { ref: e.target.value })} /></Labeled>
              </div>
              <p className="text-xs text-muted-foreground">{num(wallArea(w), 0)} SF of wall</p>
            </div>
          ))}
          {d && t.walls.length > 0 && <p className="text-sm">{num(d.boards, 0)} sheets of Type X · {num(d.mrBoards, 0)} moisture-resistant · {num(d.finishSf, 0)} SF to finish</p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Quantities title="Ceilings and board" {...P} items={[{ key: "ceilingSf", label: "Gypsum board ceilings (SF)", ref: "ceilingRef" }, { key: "actSf", label: "Acoustical ceilings (SF)", ref: "actRef" }, { key: "mrOverExistingSf", label: "Moisture-resistant board over existing studs (SF)", ref: "mrRef" }, { key: "plywoodLf", label: "Fire-retardant plywood, 4' high (LF)", ref: "plywoodRef" }, { key: "blockingLf", label: "Blocking (LF)", ref: "blockingRef", note: "Counts as an allowance" }]} />
        <Quantities title="Finish" {...P} items={[{ key: "level5Sf", label: "Level 5 areas (SF)", ref: "level5Ref" }, { key: "unfinishedSf", label: "Hung but not finished (SF)", note: "Board above ceilings" }, { key: "cornerBeadLf", label: "Corner bead (LF)", ref: "trimRef" }, { key: "lBeadLf", label: "L-bead (LF)" }, { key: "controlJointLf", label: "Control joints (LF)" }, { key: "pointUpHours", label: "Point-up after primer (hours)" }]} />
        <Quantities title="Carpentry installation" {...P} items={[{ key: "doors", label: "Doors, frames and hardware (each)", ref: "carpentryRef" }, { key: "accessories", label: "Accessories (each)" }, { key: "cornerGuards", label: "Corner guards (each)" }, { key: "frpSf", label: "Wall protection / FRP (SF)" }, { key: "millworkHours", label: "Millwork, signage, other (hours)" }, { key: "specialtyAllowance", label: "Specialty items allowance ($)" }, { key: "carpentrySundries", label: "Install sundries ($)" }]}>
          {Boolean(t.specialtyAllowance) && <Labeled label="What the allowance is for"><Input className="h-8" disabled={disabled} value={t.specialtyLabel} onChange={(e) => set({ specialtyLabel: e.target.value })} /></Labeled>}
        </Quantities>
        <Quantities title="Set-up and equipment" {...P} items={[{ key: "mobilizationHours", label: "Layout, stocking, lift set-up (hours)" }, { key: "lifts", label: "Scissor lifts (each)" }, { key: "liftMonths", label: "Months each lift is on site" }, { key: "smallTools", label: "Small tools ($)" }, { key: "deliveries", label: "Supplier deliveries (each)" }]} />
      </div>
    </>
  );
}

function Plumbing({ t, composed, rates, onChange, disabled }: { t: PlumbingTakeoff; composed: Composed; rates: RateSchedule; onChange: (t: PlumbingTakeoff) => void; disabled: boolean }) {
  const set = (patch: Partial<PlumbingTakeoff>) => onChange({ ...t, ...patch });
  const pipe = (key: string, patch: Partial<Pipe>) => set({ pipes: t.pipes.map((p) => (p.key === key ? { ...p, ...patch } : p)) });
  const fixture = (key: string, patch: Partial<Fixture>) => set({ fixtures: t.fixtures.map((f) => (f.key === key ? { ...f, ...patch } : f)) });
  const pipePrices = rates.prices.filter((p) => p.unit === "LF" && /^(pvc|cu|ci|gas|pex|cpvc)_/.test(p.key));
  const keys = [...t.pipes, ...t.fixtures, ...t.fittings].map((x) => x.key);
  const P = { value: t, onChange: set, disabled };
  const q = composed.plumbing;
  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Pipe</CardTitle>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => set({ pipes: [...t.pipes, { key: nextKey("p", keys), label: "", system: "UNDERGROUND", lf: null, priceKey: null, unitCost: null, hoursPerLf: null, quoteKey: null, ref: "" }] })}><Plus className="mr-1 size-4" />Add pipe</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {t.pipes.length === 0 && <p className="text-sm text-muted-foreground">No pipe yet. Add one line per size and system; underground and above-ground are priced separately.</p>}
          {t.pipes.map((p) => (
            <div key={p.key} className="grid grid-cols-2 items-end gap-2 rounded-md border p-3 sm:grid-cols-4 lg:grid-cols-[1.4fr_1.1fr_1.2fr_.7fr_.8fr_.8fr_.8fr_auto]">
              <Labeled label="Pipe"><Input className="h-8" placeholder={'3" PVC Sch 40'} aria-label="Pipe" disabled={disabled} value={p.label} onChange={(e) => pipe(p.key, { label: e.target.value })} /></Labeled>
              <Labeled label="System"><Pick label="System" disabled={disabled} value={p.system} options={asOptions(PIPE_SYSTEM_LABEL)} onChange={(system) => pipe(p.key, { system })} /></Labeled>
              <Labeled label="Price"><Pick label="Price" disabled={disabled} value={p.priceKey ?? ""} options={[{ value: "", label: "Type a price" }, ...pipePrices.map((x) => ({ value: x.key, label: `${x.label} · $${x.price}` }))]} onChange={(v) => { const hit = pipePrices.find((x) => x.key === v); pipe(p.key, { priceKey: v || null, unitCost: null, ...(hit && !p.label ? { label: hit.label } : {}) }); }} /></Labeled>
              <Labeled label="Length (LF)"><NumberInput aria-label={`${p.label}: length`} disabled={disabled} value={p.lf} onChange={(lf) => pipe(p.key, { lf })} /></Labeled>
              <Labeled label="$ / LF"><NumberInput className={p.priceKey ? "border-input bg-background" : undefined} placeholder={p.priceKey ? String(pipePrices.find((x) => x.key === p.priceKey)?.price ?? "") : ""} aria-label={`${p.label}: price per foot`} disabled={disabled} value={p.unitCost} onChange={(unitCost) => pipe(p.key, { unitCost })} /></Labeled>
              <Labeled label="Hours / LF"><NumberInput className="border-input bg-background" placeholder={`usual ${HOURS_PER_LF[p.system]}`} aria-label={`${p.label}: hours per foot`} disabled={disabled} value={p.hoursPerLf} onChange={(hoursPerLf) => pipe(p.key, { hoursPerLf })} /></Labeled>
              <Labeled label="Sheet"><Input className="h-8" placeholder="P1.0" disabled={disabled} value={p.ref} onChange={(e) => pipe(p.key, { ref: e.target.value })} /></Labeled>
              <Button size="icon" variant="ghost" aria-label={`Remove ${p.label || "pipe"}`} disabled={disabled} onClick={() => set({ pipes: t.pipes.filter((x) => x.key !== p.key) })}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          {t.fittings.map((f) => (
            <div key={f.key} className="grid grid-cols-2 items-end gap-2 rounded-md border border-dashed p-3 sm:grid-cols-[1.6fr_1fr_.7fr_auto]">
              <Labeled label="Fittings"><Input className="h-8" aria-label="Fittings" disabled={disabled} value={f.label} onChange={(e) => set({ fittings: t.fittings.map((x) => (x.key === f.key ? { ...x, label: e.target.value } : x)) })} /></Labeled>
              <Labeled label="System"><Pick label="Fittings system" disabled={disabled} value={f.system} options={asOptions(PIPE_SYSTEM_LABEL)} onChange={(system) => set({ fittings: t.fittings.map((x) => (x.key === f.key ? { ...x, system } : x)) })} /></Labeled>
              <Labeled label="Cost ($)"><NumberInput aria-label={`${f.label}: cost`} disabled={disabled} value={f.amount} onChange={(amount) => set({ fittings: t.fittings.map((x) => (x.key === f.key ? { ...x, amount } : x)) })} /></Labeled>
              <Button size="icon" variant="ghost" aria-label={`Remove ${f.label}`} disabled={disabled} onClick={() => set({ fittings: t.fittings.filter((x) => x.key !== f.key) })}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => set({ fittings: [...t.fittings, { key: nextKey("f", keys), label: "Fittings, hangers and valves", system: "WATER", amount: null, ref: "" }] })}><Plus className="mr-1 size-4" />Add fittings (counted, not a share of pipe)</Button>
            {q && t.pipes.length > 0 && <span>{num(q.undergroundLf, 0)} LF underground · {num(q.aboveGroundLf, 0)} LF above ground</span>}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Fixtures and equipment</CardTitle>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => set({ fixtures: [...t.fixtures, { key: nextKey("x", keys), label: "", tag: "", group: "FIXTURE", qty: null, unitCost: null, hoursEach: null, quoteKey: null, ref: "" }] })}><Plus className="mr-1 size-4" />Add a fixture</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {t.fixtures.length === 0 && <p className="text-sm text-muted-foreground">No fixtures yet. Copy them from the fixture schedule, tag by tag.</p>}
          {t.fixtures.map((f) => (
            <div key={f.key} className="grid grid-cols-2 items-end gap-2 rounded-md border p-3 sm:grid-cols-4 lg:grid-cols-[.6fr_1.8fr_.9fr_.5fr_.8fr_.7fr_.8fr_auto]">
              <Labeled label="Tag"><Input className="h-8" placeholder="WC-1" aria-label="Tag" disabled={disabled} value={f.tag} onChange={(e) => fixture(f.key, { tag: e.target.value })} /></Labeled>
              <Labeled label="Fixture"><Input className="h-8" aria-label="Fixture" disabled={disabled} value={f.label} onChange={(e) => fixture(f.key, { label: e.target.value })} /></Labeled>
              <Labeled label="Kind"><Pick label="Kind" disabled={disabled} value={f.group} options={[{ value: "FIXTURE" as const, label: "Fixture" }, { value: "EQUIPMENT" as const, label: "Equipment" }]} onChange={(group) => fixture(f.key, { group })} /></Labeled>
              <Labeled label="Count"><NumberInput aria-label={`${f.label}: count`} disabled={disabled} value={f.qty} onChange={(qty) => fixture(f.key, { qty })} /></Labeled>
              <Labeled label="$ each"><NumberInput aria-label={`${f.label}: price`} disabled={disabled} value={f.unitCost} onChange={(unitCost) => fixture(f.key, { unitCost })} /></Labeled>
              <Labeled label="Hours each"><NumberInput aria-label={`${f.label}: hours`} disabled={disabled} value={f.hoursEach} onChange={(hoursEach) => fixture(f.key, { hoursEach })} /></Labeled>
              <Labeled label="Sheet"><Input className="h-8" placeholder="P0.1" disabled={disabled} value={f.ref} onChange={(e) => fixture(f.key, { ref: e.target.value })} /></Labeled>
              <Button size="icon" variant="ghost" aria-label={`Remove ${f.label || "fixture"}`} disabled={disabled} onClick={() => set({ fixtures: t.fixtures.filter((x) => x.key !== f.key) })}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          {q && t.fixtures.length > 0 && <p className="text-sm">{q.fixtures} fixtures · {usd0(t.fixtures.reduce<number | null>((s, f) => (s === null || f.qty === null || f.unitCost === null ? null : s + f.qty * f.unitCost), 0))} before tax</p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Quantities title="Underground and site" {...P} items={[{ key: "trenchLf", label: "Saw-cut, trench, backfill (LF)", ref: "trenchRef" }, { key: "insulationLf", label: "Pipe insulation (LF)", ref: "insulationRef" }, { key: "sawDays", label: "Saw / breaker (days)" }, { key: "compactorDays", label: "Compactor (days)" }, { key: "cameraScopes", label: "Sewer camera scopes (each)" }, { key: "jettingAllowance", label: "Line jetting allowance ($)" }]} />
        <Quantities title="Labor and permit" {...P} items={[{ key: "preconHours", label: "Verify services and layout (hours)" }, { key: "demoHours", label: "Demolition (hours)", ref: "demoRef" }, { key: "demoMaterials", label: "Demolition materials ($)" }, { key: "closeoutHours", label: "Tests, commissioning, closeout (hours)" }, { key: "permitAllowance", label: "Permit fee allowance ($)" }, { key: "permitRunnerHours", label: "Permit runner (hours)" }, { key: "deliveries", label: "Supplier deliveries ($)" }]} />
      </div>
    </>
  );
}
