import { priceOf, type RateSchedule } from "./rates";
import { round2, roundHalfEven } from "./round";
import { emptyRows, type Labor, type Material, type Rows, type Source } from "./rows";
import { STUD_LABEL, type DrywallTakeoff, type Wall, type WallKind } from "./takeoff-schema";

/**
 * Walls, ceilings and finishes → material, labor and equipment rows, by the
 * planhub-bid skill's rules (commit 83b452c). Each wall prices its own studs,
 * so a spacing change moves stud counts and nothing else; labor stays by the
 * square foot, as the method prices it.
 *
 * Two places differ from the skill on purpose:
 *   - 3-5/8" track uses the track price (the skill's template multiplied the
 *     stud price);
 *   - a wall with no length or height gives unresolved rows, never zero.
 *
 * Pure and client-safe.
 */
const FRAMING_RATE: Record<WallKind, number> = { DECK: 75, PARTITION: 100, FURRING: 90, HEADER: 60 };
const EXTRA_STUDS: Record<WallKind, (lf: number) => number> = { DECK: (lf) => Math.floor(lf / 10) * 2 + 30, PARTITION: () => 12, FURRING: () => 6, HEADER: () => 8 };
const INSULATION_PRICE = { R11: "batt_r11", R19: "batt_r19", SAB: "batt_sab" } as const;
const CEILING_RETURNS = 1.15;

/** A null anywhere in the inputs makes the answer null. */
function calc(fn: (...n: number[]) => number, ...inputs: (number | null)[]): number | null {
  return inputs.some((x) => x === null) ? null : fn(...(inputs as number[]));
}
const add = (xs: (number | null)[]): number | null => (xs.some((x) => x === null) ? null : (xs as number[]).reduce((t, x) => t + x, 0));
const ceil = Math.ceil;

export const usualExtraStuds = (kind: WallKind, lf: number) => EXTRA_STUDS[kind](lf);
export const wallArea = (w: Pick<Wall, "lf" | "height">) => calc((lf, h) => lf * h, w.lf, w.height);

export type DrywallQuantities = { boards: number | null; mrBoards: number | null; plywood: number | null; boardSf: number | null; finishSf: number | null };

export function drywallRows(t: DrywallTakeoff, rates: RateSchedule): { rows: Rows; quantities: DrywallQuantities } {
  const rows = emptyRows();
  const price = (key: string) => priceOf(rates, key);
  const studUp = t.trueGauge ? rates.trueGaugeStud : 1;
  const trackUp = t.trueGauge ? rates.trueGaugeTrack : 1;
  const mat = (key: string, section: string, item: string, qty: number | null, unit: string, priceKey: string, ref: string, opts: { unitCost?: (p: number) => number; note?: string; source?: Source } = {}) => {
    const p = price(priceKey);
    if (qty === 0) return;
    rows.material.push({ key, section, item, qty, unit, unitCost: p ? (opts.unitCost ? opts.unitCost(p.price) : p.price) : null, source: opts.source ?? p?.source ?? "ASSUME", ref, quoteKey: p?.quoteKey ?? null, note: opts.note ?? "" } satisfies Material);
  };
  const lab = (key: string, section: string, task: string, hours: number | null, ref = "", source: Source = "ASSUME", note = "") => {
    if (hours === 0) return;
    rows.labor.push({ key, section, task, hours, source, ref, quoteKey: null, note } satisfies Labor);
  };
  const hoursAt = (sf: number | null, perHour: number) => calc((x) => roundHalfEven(x / perHour), sf);
  const ft = (n: number | null) => (n === null ? "?" : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));

  // ── Walls ──────────────────────────────────────────────────────────────
  for (const w of t.walls) {
    const extra = w.extraStuds ?? (w.lf === null ? null : w.lf === 0 ? 0 : EXTRA_STUDS[w.kind](w.lf));
    const studs = calc((lf, x) => (lf === 0 ? 0 : ceil((lf * 12) / w.spacing) + x), w.lf, extra);
    const len = calc((h) => (w.kind === "DECK" ? ceil(h + 0.5) : w.kind === "HEADER" ? ceil(h + 1) : ceil(h)), w.height);
    const studPrice = (p: number) => (len === null ? null : round2(p * studUp * len)) as number;
    const name = STUD_LABEL[w.stud];
    const trackKey = w.stud === "600_20" ? "track_600" : "track_362";
    const trackName = w.stud === "600_20" ? "6\" track 10'" : "3-5/8\" track 10'";
    const track10 = (p: number) => round2(p * trackUp * 10);
    const at = `@ ${w.spacing}" o.c.`;
    if (w.kind === "HEADER") {
      mat(`wall:${w.key}:studs`, "Framing", `${w.label}: ${name} stud ${len ?? "?"}' ${at}, with track`, calc((s, lf) => s + ceil(lf * 0.22), studs, w.lf), "EA", `stud_${w.stud}`, w.ref, { unitCost: studPrice });
    } else {
      mat(`wall:${w.key}:studs`, "Framing", `${w.label}: ${name} stud ${len ?? "?"}' ${at}`, studs, "EA", `stud_${w.stud}`, w.ref, { unitCost: studPrice });
      if (w.kind === "DECK") {
        mat(`wall:${w.key}:track`, "Framing", `${w.label}: ${trackName}`, calc((lf) => ceil((lf * 1.1) / 10), w.lf), "EA", trackKey, w.ref, { unitCost: track10 });
        mat(`wall:${w.key}:slip`, "Framing", `${w.label}: deflection / slip track at deck`, calc((lf) => ceil(lf * 1.1), w.lf), "LF", "slip_track", w.ref);
        mat(`wall:${w.key}:kickers`, "Framing", `${w.label}: bracing kickers @ 4' / blocking at deck`, calc((lf) => ceil(lf / 4), w.lf), "EA", "kicker", w.ref);
      }
      if (w.kind === "FURRING") mat(`wall:${w.key}:clips`, "Framing", `${w.label}: furring clip angles + anchors`, calc((lf) => ceil(lf / 4), w.lf), "EA", "furring_clip", w.ref);
    }
    const sf = wallArea(w);
    lab(`wall:${w.key}:frame`, "Framing", `${w.label}: frame ${ft(sf)} SF @ ${FRAMING_RATE[w.kind]}`, hoursAt(sf, FRAMING_RATE[w.kind]), w.ref);
  }
  // Short walls share one order of track per stud width.
  for (const [width, trackKey, trackName] of [["362", "track_362", "3-5/8\" track 10'"], ["600", "track_600", "6\" track 10'"]] as const) {
    const short = t.walls.filter((w) => (w.kind === "PARTITION" || w.kind === "FURRING") && w.stud.startsWith(width));
    if (short.length) mat(`track:${width}`, "Framing", `${trackName} (partitions + furring)`, calc((lf) => ceil((lf * 2.2) / 10), add(short.map((w) => w.lf))), "EA", trackKey, "", { unitCost: (p) => round2(p * trackUp * 10) });
  }
  mat("ceiling:frame", "Framing", "GWB ceiling framing: CRC + hat channel, wire, anchors", t.ceilingSf, "SF", "clg_frame", t.ceilingRef);
  mat("blocking", "Framing", "FRT blocking / flat strap", t.blockingLf, "LF", "blocking", t.blockingRef, { source: "ALLOW" });

  // ── Insulation ─────────────────────────────────────────────────────────
  for (const kind of ["R19", "R11", "SAB"] as const) {
    const walls = t.walls.filter((w) => w.insulation === kind);
    // Furring stops a foot short of its studs.
    const sf = add(walls.map((w) => calc((lf, h) => lf * (w.kind === "FURRING" ? Math.max(0, h - 1) : h), w.lf, w.height)));
    if (walls.length) mat(`insulation:${kind}`, "Insulation", `${price(INSULATION_PRICE[kind])?.label ?? kind} (${walls.map((w) => w.label).join(", ")})`.slice(0, 200), calc(roundHalfEven, sf), "SF", INSULATION_PRICE[kind], "");
  }
  const insulated = t.walls.filter((w) => w.insulation !== "NONE");

  // ── Board ──────────────────────────────────────────────────────────────
  const faceSf = (w: Wall) => calc((a) => a * w.faces, wallArea(w));
  const boardSfOf = (walls: Wall[]) => add(walls.map((w) => calc((a) => a * w.layers, faceSf(w))));
  const ceilingBoard = calc((sf) => sf * CEILING_RETURNS, t.ceilingSf);
  const wallBoard = boardSfOf(t.walls);
  const boardSf = add([wallBoard, ceilingBoard]);
  const typeX = add([boardSfOf(t.walls.filter((w) => w.board === "TYPE_X")), ceilingBoard]);
  const mrSf = add([boardSfOf(t.walls.filter((w) => w.board === "MR")), t.mrOverExistingSf]);
  const sheets = (sf: number | null, size: number, waste: number) => calc((x) => ceil((x * (1 + waste)) / size), sf);
  const boards = sheets(typeX, 48, rates.boardWaste);
  const mrBoards = sheets(mrSf, 48, rates.boardWaste);
  const plywood = calc((lf) => ceil((lf * 4 * 1.05) / 32), t.plywoodLf);
  const waste = `${Math.round(rates.boardWaste * 100)}% waste`;
  mat("board:x", "Board", "5/8\" Type X 4'x12'", boards, "EA", "board_x", "", { note: waste });
  mat("board:mr", "Board", "5/8\" moisture-resistant 4'x12'", mrBoards, "EA", "board_mr", t.mrRef, { note: waste });
  mat("plywood", "Plywood", "5/8\" FRT plywood 4'x8' to 4' AFF", plywood, "EA", "ply_frt", t.plywoodRef);
  const allBoards = add([boards, mrBoards]);
  mat("screws", "Fasteners", "Drywall screws (8M box)", calc((b) => ceil(b / 40), allBoards), "BOX", "screws_board", "");
  if (t.walls.length) {
    const kit = [["screws_frame", 6], ["pins", 6], ["sealant", 40]] as const;
    const parts = kit.map(([k, n]) => { const p = price(k); return p ? n * p.price : null; });
    rows.material.push({ key: "fasteners", section: "Fasteners", item: "Framing screws, PAF pins, acoustical sealant", qty: 1, unit: "LS", unitCost: add(parts), source: "QUOTE", ref: "", quoteKey: price("screws_frame")?.quoteKey ?? null, note: "6 boxes + 6 boxes + 40 tubes" });
  }

  // ── Finish ─────────────────────────────────────────────────────────────
  const faces = add([add(t.walls.map(faceSf)), ceilingBoard, t.mrOverExistingSf]);
  const finishSf = calc((f, off) => Math.max(0, roundHalfEven(f - off)), faces, t.unfinishedSf);
  const some = (n: number | null, fn: (x: number) => number) => calc((x) => (x === 0 ? 0 : fn(x)), n);
  mat("mud", "Finish", "Joint compound (1 pail / 400 SF)", some(finishSf, (x) => ceil(x / 400) + 3), "PAIL", "mud", "");
  mat("setting", "Finish", "Setting compound", some(finishSf, () => 15), "BAG", "setting", "");
  mat("tape", "Finish", "Joint tape 500'", some(finishSf, (x) => ceil(x / 1300) + 2), "ROLL", "tape", "");
  mat("bead", "Finish", "Corner bead", t.cornerBeadLf, "LF", "bead", t.trimRef);
  mat("lbead", "Finish", "L-bead 10'", calc((x) => ceil(x / 10), t.lBeadLf), "EA", "lbead", t.trimRef);
  mat("cj", "Finish", "Zinc control joint 10'", calc((x) => ceil(x / 10), t.controlJointLf), "EA", "control_joint", t.trimRef);
  mat("level5", "Finish", "Level 5 compound (+7% on the Level 5 area)", calc((x) => round2((x / 400) * 0.07), t.level5Sf), "PAIL", "mud", t.level5Ref);

  // ── Acoustical ceilings and carpentry ──────────────────────────────────
  mat("act", "ACT", "ACT tile + 15/16\" grid, wire, angle", t.actSf, "SF", "act", t.actRef);
  const specialty = add([t.specialtyAllowance, t.carpentrySundries]);
  if (specialty !== 0) rows.material.push({ key: "specialty", section: "Carpentry", item: `${t.specialtyLabel || "Specialty items"} (allowance) + install sundries`, qty: 1, unit: "LS", unitCost: specialty, source: "ALLOW", ref: t.carpentryRef, quoteKey: null, note: "" });

  // ── Labor ──────────────────────────────────────────────────────────────
  lab("mobilization", "Mobilization", "Layout, stocking, lift set-up", t.mobilizationHours);
  lab("ceiling:labor", "Framing", `GWB ceiling framing ${ft(t.ceilingSf)} SF @ 30`, hoursAt(t.ceilingSf, 30), t.ceilingRef);
  lab("blocking:labor", "Framing", `Blocking ${ft(t.blockingLf)} LF @ 15`, hoursAt(t.blockingLf, 15), t.blockingRef, "ALLOW");
  lab("insulation:labor", "Insulation", "Batts @ 250 SF/hr", hoursAt(add(insulated.map(wallArea)), 250));
  lab("hang:walls", "Hang", `Hang walls ${ft(wallBoard)} SF @ 130`, hoursAt(wallBoard, 130));
  lab("hang:ceilings", "Hang", `Hang ceilings ${ft(ceilingBoard)} SF @ 60`, hoursAt(ceilingBoard, 60), t.ceilingRef);
  lab("hang:mr", "Hang", `Moisture-resistant board over existing studs ${ft(t.mrOverExistingSf)} SF @ 110`, hoursAt(t.mrOverExistingSf, 110), t.mrRef);
  lab("plywood:labor", "Plywood", "FRT plywood @ 80 SF/hr", hoursAt(calc((lf) => lf * 4, t.plywoodLf), 80), t.plywoodRef);
  lab("cleanup", "Cleanup", "Daily cleanup + punch (0.08 hr/board)", calc((b) => roundHalfEven(b * 0.08), allBoards));
  lab("finish:l4", "Finish", `Tape and finish, Level 4, ${ft(finishSf)} SF @ 110`, hoursAt(finishSf, 110), "", "SPEC");
  lab("finish:beads", "Finish", "Corner bead + L-bead @ 45 LF/hr", hoursAt(add([t.cornerBeadLf, t.lBeadLf]), 45), t.trimRef, "SPEC");
  lab("finish:cj", "Finish", "Control joints @ 30 LF/hr", hoursAt(t.controlJointLf, 30), t.trimRef, "SPEC");
  lab("finish:l5", "Finish", `Level 5 adder: +36% on ${ft(t.level5Sf)} SF`, calc((x) => Number(((x / 110) * 0.36).toFixed(1)), t.level5Sf), t.level5Ref, "SPEC");
  lab("finish:pointup", "Finish", "Final sand / point-up after primer", t.pointUpHours);
  lab("act:labor", "ACT", `ACT ${ft(t.actSf)} SF @ 45`, hoursAt(t.actSf, 45), t.actRef);
  lab("doors", "Carpentry", `Doors, frames and hardware: ${ft(t.doors)} @ 4 hr`, calc((d) => d * 4, t.doors), t.carpentryRef, "SPEC");
  lab("accessories", "Carpentry", "Accessories @ 0.75 + corner guards @ 0.5 hr", calc((acc, cg) => roundHalfEven(acc * 0.75 + cg * 0.5), t.accessories, t.cornerGuards), t.carpentryRef, "SPEC");
  lab("frp", "Carpentry", `FRP / wall protection ${ft(t.frpSf)} SF @ 30`, hoursAt(t.frpSf, 30), t.carpentryRef, "ALLOW");
  lab("millwork", "Carpentry", "Millwork, signage and other scope-letter items", t.millworkHours, t.carpentryRef, "SPEC");

  // ── Equipment and freight: lifts serve framing and finishing equally ───
  const other = (key: string, line: string, category: string, item: string, value: number | null) => {
    if (value !== 0) rows.other.push({ key, line, category, item, amount: value, source: "ASSUME", ref: "", quoteKey: null, note: "" });
  };
  const lift = price("lift_month")?.price ?? null;
  const liftHalf = calc((n, mo, p) => (n * mo * p) / 2, t.lifts, t.liftMonths, lift);
  other("lifts:framing", "framing", "Equipment", `Scissor lifts: ${ft(t.lifts)} for ${ft(t.liftMonths)} month(s), framing half`, liftHalf);
  other("lifts:finishing", "finishing", "Equipment", `Scissor lifts: ${ft(t.lifts)} for ${ft(t.liftMonths)} month(s), finishing half`, liftHalf);
  other("lifts:delivery", "framing", "Equipment", "Lift delivery", calc((n, p) => (n > 0 ? p : 0), t.lifts, price("lift_delivery")?.price ?? null));
  other("tools:framing", "framing", "Equipment", "Small tools, framing share", calc((x) => round2(x * 0.625), t.smallTools));
  other("tools:finishing", "finishing", "Equipment", "Small tools, finishing share", calc((x) => round2(x * 0.375), t.smallTools));
  other("freight", "framing", "Freight", `Supplier delivery: ${ft(t.deliveries)} drop(s)`, calc((n, p) => n * p, t.deliveries, price("drywall_drop")?.price ?? null));

  return { rows, quantities: { boards, mrBoards, plywood, boardSf: calc(roundHalfEven, boardSf), finishSf } };
}

/** The same takeoff with some walls (or all) at another stud spacing — the 24" value-engineering question. */
export function withSpacing(t: DrywallTakeoff, spacing: Wall["spacing"], wallKeys?: readonly string[]): DrywallTakeoff {
  return { ...t, walls: t.walls.map((w) => (!wallKeys || wallKeys.includes(w.key) ? { ...w, spacing } : w)) };
}
