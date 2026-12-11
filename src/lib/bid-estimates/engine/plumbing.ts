import { priceOf, type RateSchedule } from "./rates";
import { emptyRows, type Rows, type Source } from "./rows";
import { PIPE_SYSTEM_LABEL, type PipeSystem, type PlumbingTakeoff } from "./takeoff-schema";

/**
 * Pipe, fixtures and services → rows, at the planhub-bid skill's labor rates
 * (commit 83b452c). Underground and above-ground pipe are separate systems
 * with their own rows. Fittings are counted, never a percentage of pipe. Pure.
 */
const SECTION: Record<PipeSystem, string> = { UNDERGROUND: "Underground", WASTE: "Waste", VENT: "Vent", WATER: "Water", GAS: "Gas" };
export const HOURS_PER_LF: Record<PipeSystem, number> = { UNDERGROUND: 0.2, WASTE: 0.23, VENT: 0.2, WATER: 0.21, GAS: 0.25 };
const TRENCH_HOURS_PER_LF = 0.35;
const INSULATION_HOURS_PER_LF = 0.05;

const calc = (fn: (...n: number[]) => number, ...xs: (number | null)[]): number | null => (xs.some((x) => x === null) ? null : fn(...(xs as number[])));
/** Whole hours, always up; the guard keeps 0.2 × 80 at 16, not 17. */
const hoursUp = (x: number) => Math.ceil(x - 1e-9);

export type PlumbingQuantities = { fixtures: number; undergroundLf: number | null; aboveGroundLf: number | null };

export function plumbingRows(t: PlumbingTakeoff, rates: RateSchedule): { rows: Rows; quantities: PlumbingQuantities } {
  const rows = emptyRows();
  const price = (key: string) => priceOf(rates, key)?.price ?? null;
  const lab = (key: string, section: string, task: string, hours: number | null, ref = "", source: Source = "PLAN") => {
    if (hours !== 0) rows.labor.push({ key, section, task, hours, source, ref, quoteKey: null, note: "" });
  };
  for (const p of t.pipes) {
    const listed = p.priceKey ? priceOf(rates, p.priceKey) : null;
    if (p.lf !== 0) rows.material.push({ key: `pipe:${p.key}`, section: SECTION[p.system], item: p.label, qty: p.lf, unit: "LF", unitCost: p.unitCost ?? listed?.price ?? null, source: p.unitCost !== null ? (p.quoteKey ? "QUOTE" : "ASSUME") : (listed?.source ?? "ASSUME"), ref: p.ref, quoteKey: p.unitCost !== null ? p.quoteKey : (listed?.quoteKey ?? null), note: "" });
  }
  for (const f of t.fittings) if (f.amount !== 0) rows.material.push({ key: `fittings:${f.key}`, section: SECTION[f.system], item: f.label, qty: 1, unit: "LS", unitCost: f.amount, source: "ASSUME", ref: f.ref, quoteKey: null, note: "Counted by receptor, not a share of the pipe cost" });
  if (t.insulationLf !== 0) rows.material.push({ key: "insulation", section: "Insulation", item: "Pipe insulation", qty: t.insulationLf, unit: "LF", unitCost: price("pipe_insulation"), source: "SPEC", ref: t.insulationRef, quoteKey: null, note: "" });
  for (const f of t.fixtures) {
    const section = f.group === "FIXTURE" ? "Fixtures" : "Equipment";
    const name = [f.tag, f.label].filter(Boolean).join(" ");
    if (f.qty === 0) continue;
    rows.material.push({ key: `fixture:${f.key}`, section, item: name, qty: f.qty, unit: "EA", unitCost: f.unitCost, source: f.quoteKey ? (f.quoteKey.startsWith("ferguson") ? "FERG" : "QUOTE") : "ASSUME", ref: f.ref, quoteKey: f.quoteKey, note: "" });
    lab(`fixture:${f.key}:set`, section, `Set ${name}`, calc((q, h) => Number((q * h).toFixed(2)), f.qty, f.hoursEach), f.ref, "SPEC");
  }
  if (t.demoMaterials !== 0) rows.material.push({ key: "demo:materials", section: "Demo", item: "Caps, plugs, misc", qty: 1, unit: "LS", unitCost: t.demoMaterials, source: "ASSUME", ref: t.demoRef, quoteKey: null, note: "" });

  lab("precon", "Pre-con", "Verify existing services, layout", t.preconHours, "", "SPEC");
  lab("demo", "Demo", "Remove fixtures / piping, cap", t.demoHours, t.demoRef);
  lab("trench", "Underground", `Saw-cut, trench, backfill ${t.trenchLf ?? "?"} LF @ ${TRENCH_HOURS_PER_LF}`, calc((lf) => hoursUp(lf * TRENCH_HOURS_PER_LF), t.trenchLf), t.trenchRef);
  for (const system of ["UNDERGROUND", "WASTE", "VENT", "WATER", "GAS"] as const) {
    // Pipe at the usual rate is one task per system; a pipe with its own rate is its own task.
    const usual = t.pipes.filter((p) => p.system === system && p.hoursPerLf === null);
    if (usual.length) {
      const lf = usual.some((p) => p.lf === null) ? null : usual.reduce((s, p) => s + (p.lf ?? 0), 0);
      lab(`pipe:${system}`, SECTION[system], `${PIPE_SYSTEM_LABEL[system]} ${lf ?? "?"} LF @ ${HOURS_PER_LF[system]}`, calc((x) => hoursUp(x * HOURS_PER_LF[system]), lf));
    }
    for (const p of t.pipes.filter((x) => x.system === system && x.hoursPerLf !== null)) lab(`pipe:${p.key}:labor`, SECTION[system], `${p.label} ${p.lf ?? "?"} LF @ ${p.hoursPerLf}`, calc((x) => hoursUp(x * p.hoursPerLf!), p.lf), p.ref);
  }
  lab("insulation:labor", "Insulation", `Insulation ${t.insulationLf ?? "?"} LF @ ${INSULATION_HOURS_PER_LF}`, calc((lf) => hoursUp(lf * INSULATION_HOURS_PER_LF), t.insulationLf), t.insulationRef, "SPEC");
  lab("closeout", "Closeout", "Tests, chlorination, commissioning, as-builts, mobilizations", t.closeoutHours, "", "SPEC");

  const other = (key: string, category: string, item: string, amount: number | null, source: Source = "ASSUME") => {
    if (amount !== 0) rows.other.push({ key, line: "plumbing", category, item, amount, source, ref: "", quoteKey: null, note: "" });
  };
  other("saw", "Equipment", `Saw / breaker, ${t.sawDays ?? "?"} day(s)`, calc((d, p) => d * p, t.sawDays, price("saw_day")));
  other("compactor", "Equipment", `Compactor, ${t.compactorDays ?? "?"} day(s)`, calc((d, p) => d * p, t.compactorDays, price("compactor_day")));
  other("camera", "Subcontract", `Sewer camera scope x ${t.cameraScopes ?? "?"}`, calc((n, p) => n * p, t.cameraScopes, price("camera_scope")));
  other("jetting", "Subcontract", "Line jetting (allowance)", t.jettingAllowance, "ALLOW");
  other("permit", "Permits", "Plumbing permit (allowance)", t.permitAllowance, "ALLOW");
  other("runner", "Permits", `Permit runner, ${t.permitRunnerHours ?? "?"} hr`, calc((h) => h * rates.supervisionRate, t.permitRunnerHours));
  other("freight", "Freight", "Supplier deliveries", t.deliveries);

  const lfOf = (systems: PipeSystem[]) => { const ps = t.pipes.filter((p) => systems.includes(p.system)); return ps.some((p) => p.lf === null) ? null : ps.reduce((s, p) => s + (p.lf ?? 0), 0); };
  return { rows, quantities: { fixtures: t.fixtures.filter((f) => f.group === "FIXTURE").reduce((s, f) => s + (f.qty ?? 0), 0), undergroundLf: lfOf(["UNDERGROUND"]), aboveGroundLf: lfOf(["WASTE", "VENT", "WATER", "GAS"]) } };
}
