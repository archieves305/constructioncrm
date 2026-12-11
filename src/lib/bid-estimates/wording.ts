import type { Composed, EstimateContent, Wording } from "./content";
import { priceOf, type RateSchedule, type Trade } from "./engine/rates";
import { STUD_LABEL, PIPE_SYSTEM_LABEL, type DrywallTakeoff, type PlumbingTakeoff } from "./engine/takeoff-schema";

/**
 * The proposal's starting words, written from the takeoff by KNU's proposal
 * standards. Anything the takeoff cannot say is left as a [blank], and a
 * [blank] stops approval. Pure.
 */
export const TRADE_TITLE: Record<Trade, string> = { drywall: "Drywall, Metal Framing, Finishing, Acoustical Ceilings & Carpentry", plumbing: "Plumbing" };
export const TRADE_TAGLINE: Record<Trade, string> = { drywall: "Metal Framing · Drywall · Taping & Finishing · Acoustical Ceilings · Carpentry", plumbing: "Plumbing · Commercial Tenant Improvement · Service" };

const n = (x: number | null | undefined) => (x === null || x === undefined ? "[quantity]" : Math.round(x).toLocaleString("en-US"));
const feet = (ft: number | null) => {
  if (ft === null) return "[height]";
  const inches = Math.round(ft * 12);
  return `${Math.floor(inches / 12)}'-${inches % 12}"`;
};
const usd2 = (x: number) => x.toLocaleString("en-US", { style: "currency", currency: "USD" });
const quarter = (x: number) => Math.round(x * 4) / 4;
const cite = (ref: string) => (ref ? ` (${ref})` : "");

const SCHEDULE = { title: "Schedule and access", text: "Pricing assumes normal weekday working hours, continuous access to the work areas, and temporary power, water, lighting and toilets furnished by the General Contractor." };
const DOCUMENTS = { title: "Documents", text: "Addenda, revisions and deferred submittals issued after the documents listed above are priced at the unit prices or by written change order." };
const MATERIAL = { title: "Material pricing", text: "Material increases of more than 5% after the validity date are passed through with supplier documentation." };

const DRYWALL_PAYMENTS = [["Mobilization, submittals and layout", 10], ["Framing and insulation complete", 25], ["Board hung (walls and ceilings) complete", 25], ["Taping and finishing complete", 20], ["Acoustical ceilings and carpentry complete", 12], ["Punch list and closeout", 8]] as const;
const DRYWALL_ONLY_PAYMENTS = [["Mobilization, submittals and layout", 10], ["Framing and insulation complete", 30], ["Board hung (walls and ceilings) complete", 30], ["Taping and finishing complete", 22], ["Punch list and closeout", 8]] as const;
const PLUMBING_PAYMENTS = [["Mobilization, permit, submittals", 10], ["Underground complete and inspected", 30], ["Rough-in complete and inspected", 30], ["Fixtures set, final inspection", 20], ["Commissioning and closeout", 10]] as const;

function drywallScope(t: DrywallTakeoff, c: Composed): Wording["scope"] {
  const out: Wording["scope"] = [];
  for (const w of t.walls) {
    const board = w.board === "MR" ? "moisture-resistant gypsum board" : "5/8\" Type X gypsum board";
    const tail = [w.kind === "DECK" ? "to the underside of deck with deflection track and bracing" : "", w.insulation !== "NONE" ? "with insulation" : "", `${w.layers === 2 ? "two layers of " : ""}${board} ${w.faces === 2 ? "both sides" : "one side"}`, w.rating ? `rated assembly ${w.rating}` : ""].filter(Boolean).join(", ");
    out.push({ title: w.label, text: `About ${n(w.lf)} LF of ${STUD_LABEL[w.stud]} metal studs at ${w.spacing}" on center, ${feet(w.height)} high, ${tail}${cite(w.ref)}.` });
  }
  const item = (qty: number | null, title: string, text: string, ref: string) => { if (qty !== 0) out.push({ title, text: `${text}${cite(ref)}.` }); };
  item(t.ceilingSf, "Gypsum board ceilings", `About ${n(t.ceilingSf)} SF of suspended 5/8" gypsum board ceilings on cold-rolled and hat channel`, t.ceilingRef);
  item(t.mrOverExistingSf, "Moisture-resistant board", `About ${n(t.mrOverExistingSf)} SF of moisture-resistant gypsum board over existing framing`, t.mrRef);
  item(t.plywoodLf, "Fire-retardant plywood", `About ${n(t.plywoodLf)} LF of 5/8" fire-retardant-treated plywood to 4'-0" above the floor`, t.plywoodRef);
  item(t.blockingLf, "Blocking", `About ${n(t.blockingLf)} LF of fire-retardant wood or 20 ga strap blocking for equipment, accessories and millwork`, t.blockingRef);
  if (c.drywall?.finishSf !== 0) out.push({ title: "Taping and finishing", text: `Tape, bed, coat and sand all new gypsum board to a Level 4 finish (about ${n(c.drywall?.finishSf)} SF), ready for primer and paint by others${t.level5Sf ? `; Level 5 at about ${n(t.level5Sf)} SF${cite(t.level5Ref)}` : ""}; corner bead, L-bead and control joints.` });
  item(t.actSf, "Acoustical ceilings", `About ${n(t.actSf)} SF of acoustical ceiling tile on 15/16" grid`, t.actRef);
  const carpentry = [t.doors ? `doors, frames and hardware (about ${n(t.doors)})` : "", t.accessories ? `accessories (about ${n(t.accessories)})` : "", t.cornerGuards ? `corner guards (about ${n(t.cornerGuards)})` : "", t.frpSf ? `wall protection panels (about ${n(t.frpSf)} SF)` : "", t.millworkHours ? "millwork and signage" : ""].filter(Boolean);
  if (carpentry.length) out.push({ title: "Carpentry installation", text: `Install GC-furnished ${carpentry.join(", ")}${cite(t.carpentryRef)}.` });
  if (t.specialtyAllowance) out.push({ title: t.specialtyLabel || "Specialty items", text: `Furnish and install ${t.specialtyLabel || "specialty items"} under an allowance of ${usd2(t.specialtyAllowance)}.` });
  return out;
}

function plumbingScope(t: PlumbingTakeoff): Wording["scope"] {
  const out: Wording["scope"] = [];
  if (t.demoHours !== 0) out.push({ title: "Plumbing demolition", text: `Remove existing fixtures and piping shown for removal; cap and plug${cite(t.demoRef)}.` });
  if (t.cameraScopes) out.push({ title: "Sanitary sewer camera scope", text: `${n(t.cameraScopes)} camera scope(s) of the existing sanitary line with video and written summary.` });
  for (const system of ["UNDERGROUND", "WASTE", "VENT", "WATER", "GAS"] as const) {
    const pipes = t.pipes.filter((p) => p.system === system && p.lf !== 0);
    if (!pipes.length) continue;
    const refs = [...new Set(pipes.map((p) => p.ref).filter(Boolean))].join(", ");
    const extra = system === "UNDERGROUND" ? "; saw-cut, trench and backfill to subgrade, slab patch by others" : system === "WATER" ? "; valves, hangers, flush and chlorination" : "";
    out.push({ title: PIPE_SYSTEM_LABEL[system], text: `${pipes.map((p) => `about ${n(p.lf)} LF of ${p.label}`).join(", ").replace(/^a/, "A")}${extra}${cite(refs)}.` });
  }
  const fixtures = t.fixtures.filter((f) => f.group === "FIXTURE" && f.qty !== 0);
  if (fixtures.length) out.push({ title: "Fixtures, furnished and installed", text: `${fixtures.map((f) => `${n(f.qty)} × ${[f.tag, f.label].filter(Boolean).join(" ")}`).join("; ")}${cite([...new Set(fixtures.map((f) => f.ref).filter(Boolean))].join(", "))}.` });
  const equipment = t.fixtures.filter((f) => f.group === "EQUIPMENT" && f.qty !== 0);
  if (equipment.length) out.push({ title: "Equipment", text: `${equipment.map((f) => `${n(f.qty)} × ${[f.tag, f.label].filter(Boolean).join(" ")}`).join("; ")}.` });
  out.push({ title: "Testing and closeout", text: "Underground, rough and final tests and inspections; O&M manuals and as-built drawings." });
  return out;
}

export function defaultWording(content: Pick<EstimateContent, "takeoff">, c: Composed, rates: RateSchedule, documents: string[]): Wording {
  const { takeoff: t } = content;
  const docs = documents.length ? documents.join("; ") : "[plan set, sheets and dates]";
  if (t.trade === "drywall") {
    const extras = Boolean(t.actSf || t.doors || t.accessories || t.cornerGuards || t.frpSf || t.millworkHours);
    // Unit prices are always at the standard level, whatever the bid carries.
    const up = 1 - rates.margin.standard.drywall;
    const crew = (rates.crewRate.drywall + rates.supervisionShare * rates.supervisionRate) / up;
    const sell = (key: string, qty: number) => ((priceOf(rates, key)?.price ?? 0) * qty * (1 + rates.salesTax)) / up;
    return {
      documents: docs,
      intro: "KNU Construction, LLC is pleased to submit the following bid for the metal framing, gypsum board, taping and finishing and related work described below. Quantities were taken off from the plans and are stated with unit prices for adjustment.",
      scope: drywallScope(t, c),
      inclusions: [
        "All framing, board and finishing materials: studs, track, insulation, gypsum board, fasteners, joint compound, tape and trim for the scope above.",
        "All labor, supervision, lifts, small tools, supplier delivery and stocking. Daily cleanup of our debris to the General Contractor's dumpster.",
        "Florida sales tax and county surtax on materials.",
      ],
      exclusions: [
        "Painting, wall coverings and fabric graphics.",
        "Supply of GC- or Owner-furnished doors, frames, hardware, accessories, millwork, corner guards, wall panels and signage.",
        "Exterior framing, sheathing and finishes; fire-rated assemblies unless listed above; firestopping of other trades' penetrations.",
        "Demolition, dumpsters, permits and bonds.",
      ],
      clarifications: [
        { title: "Stud gauge", text: t.trueGauge ? "True-gauge studs per the plans. A deduct is offered if equivalent-gauge studs are approved." : "Equivalent-gauge (EQ) studs. An add applies if true-gauge studs are required." },
        { title: "Finish levels", text: "Level 4 throughout unless noted. Gypsum board above ceilings in non-rated walls is not finished." },
        SCHEDULE, DOCUMENTS, MATERIAL,
      ],
      unitPrices: [
        { item: "Suspended gypsum board ceiling, Level 4", unit: "SF", price: usd2(quarter(sell("clg_frame", 1) + sell("board_x", (1.15 * (1 + rates.boardWaste)) / 48) + crew * (1 / 30 + 1.15 / 60 + 1.15 / 110))) },
        ...(t.actSf ? [{ item: "Acoustical ceiling, tile and grid", unit: "SF", price: usd2(quarter(sell("act", 1) + crew / 45)) }] : []),
        { item: "Taping and finishing only, Level 4", unit: "SF", price: "$1.75" },
        { item: "Level 5 finish, added to Level 4", unit: "SF", price: "$0.25" },
        ...(t.doors ? [{ item: "Install GC-furnished door, frame and hardware", unit: "EA", price: "$265.00" }] : []),
        { item: "After-hours or weekend premium", unit: "man-hour", price: "$36.25" },
        { item: "Time and material", unit: "man-hour", price: "$78.00 + material at cost + 15%" },
      ],
      payments: (extras ? DRYWALL_PAYMENTS : DRYWALL_ONLY_PAYMENTS).map(([milestone, percent]) => ({ milestone, percent })),
      validityDays: 30,
    };
  }
  return {
    documents: docs,
    intro: "KNU Construction, LLC is pleased to submit the following bid for the plumbing work described below.",
    scope: plumbingScope(t),
    inclusions: [
      "All fixtures, carriers, trim and equipment listed above.",
      "All labor, supervision, materials, equipment and Florida sales tax.",
      ...(t.permitAllowance ? [`Plumbing permit under our license CFC1432358, with a fee allowance of ${usd2(t.permitAllowance)} reconciled to the actual fee.`] : []),
    ],
    exclusions: [
      ...(t.pipes.some((p) => p.system === "GAS" && p.lf !== 0) ? [] : ["Gas piping."]),
      "Concrete slab patching over trenches and wall or floor patching (General Contractor).",
      "Roof cutting, flashing and repairs. Lift station work. Condensate piping (mechanical).",
      "Repair of existing sanitary lines beyond flushing. Meter, backflow preventer and pressure-reducing valve.",
      "Electrical connections and power for fixtures and equipment. Hazardous-material testing and abatement; rock excavation; bonds.",
    ],
    clarifications: [
      { title: "Existing services", text: "Assumes serviceable existing sanitary, vent and water within the work area; points of connection are field-verified before work starts." },
      SCHEDULE, DOCUMENTS, MATERIAL,
    ],
    unitPrices: [
      { item: "Additional fixture rough-in (sanitary, vent, cold and hot water within 25 LF of existing)", unit: "EA", price: "$1,650.00" },
      { item: "Additional underground PVC sanitary 2\"–4\", incl. saw-cut and trench (patch by GC)", unit: "LF", price: "$55.00" },
      { item: "Additional 3/4\" Type L copper, installed and insulated", unit: "LF", price: "$24.00" },
      { item: "Additional floor cleanout", unit: "EA", price: "$385.00" },
      { item: "After-hours or weekend premium", unit: "plumber-hour", price: "$40.00" },
      { item: "Time and material", unit: "plumber-hour", price: "$95.00 + material at cost + 15%" },
    ],
    payments: PLUMBING_PAYMENTS.map(([milestone, percent]) => ({ milestone, percent })),
    validityDays: 30,
  };
}
