import type { PriceItem, RateSchedule } from "./rates";

/**
 * Rate schedule version 1: the numbers of the planhub-bid skill at commit
 * 83b452c. SERVER, SEED AND TESTS ONLY — importing this into a client
 * component would publish KNU's crew rates and margins in a script anyone can
 * download (default-rates.test.ts fails if one does).
 */
const GATOR_NOV = "gator-4007092";
const GATOR_JAN = "gator-3085231";
const FERG_PVC = "ferguson-2026-12-09";
const FERG_NOV = "ferguson-2026-11-18";
const q = (key: string, label: string, unit: string, price: number, quoteKey: string): PriceItem => ({ key, label, unit, price, source: quoteKey.startsWith("ferguson") ? "FERG" : "QUOTE", quoteKey });
const a = (key: string, label: string, unit: string, price: number): PriceItem => ({ key, label, unit, price, source: "ASSUME", quoteKey: null });

export const DEFAULT_RATES: RateSchedule = {
  crewRate: { drywall: 50, plumbing: 55 },
  supervisionRate: 75,
  supervisionShare: 0.1,
  salesTax: 0.07,
  contingency: { drywall: 0, plumbing: 0.05 },
  margin: { entry: { drywall: 0.12, plumbing: 0.15 }, standard: { drywall: 0.18, plumbing: 0.18 }, preferred: { drywall: 0.21, plumbing: 0.21 } },
  materialMarkup: { entry: 0.05, standard: 0.08, preferred: 0.1 },
  trueGaugeStud: 1.15,
  trueGaugeTrack: 1.25,
  boardWaste: 0.1,
  quotes: [
    { key: GATOR_NOV, vendor: "Gator (GMS Southeast)", number: "4007092", quotedOn: "2026-11-11", acceptBy: "2026-12-11", note: "5/8\" Type X 4x12 only" },
    { key: GATOR_JAN, vendor: "Gator (GMS Southeast)", number: "3085231", quotedOn: "2026-01-28", acceptBy: null, note: "Full line-item sheet" },
    { key: FERG_PVC, vendor: "Ferguson account prices", number: "", quotedOn: "2026-12-09", acceptBy: null, note: "PVC Sch 40 DWV" },
    { key: FERG_NOV, vendor: "Ferguson account prices", number: "", quotedOn: "2026-11-18", acceptBy: null, note: "Copper and fixtures" },
  ],
  prices: [
    q("board_x", "5/8\" Type X 4'x12'", "EA", 22.08, GATOR_NOV),
    q("board_mr", "5/8\" moisture-resistant (Gold Bond XP) 4'x12'", "EA", 27.36, GATOR_JAN),
    q("ply_frt", "5/8\" FRT plywood 4'x8'", "EA", 43.2, GATOR_JAN),
    q("batt_r19", "R-19 6\" batt", "SF", 0.53, GATOR_JAN),
    q("batt_r11", "R-11 3-1/2\" batt", "SF", 0.34, GATOR_JAN),
    q("batt_sab", "3-1/2\" mineral wool (SAB)", "SF", 0.9, GATOR_JAN),
    q("stud_600_20", "6\" 20 ga stud", "LF", 0.779, GATOR_JAN),
    q("track_600", "6\" track", "LF", 0.648, GATOR_JAN),
    q("stud_362_20", "3-5/8\" 20 ga stud", "LF", 0.547, GATOR_JAN),
    q("stud_362_25", "3-5/8\" 25 ga stud", "LF", 0.395, GATOR_JAN),
    q("track_362", "3-5/8\" track", "LF", 0.39, GATOR_JAN),
    q("mud", "Joint compound, 5 gal", "PAIL", 21.1, GATOR_JAN),
    q("setting", "Setting compound", "BAG", 10.95, GATOR_JAN),
    q("tape", "Joint tape 500'", "ROLL", 7.5, GATOR_JAN),
    q("bead", "Corner bead", "LF", 0.226, GATOR_JAN),
    q("lbead", "L-bead 10'", "EA", 1.8, GATOR_JAN),
    q("screws_board", "Drywall screws (8M box)", "BOX", 55.93, GATOR_JAN),
    q("screws_frame", "Framing screws (15M box)", "BOX", 116.7, GATOR_JAN),
    q("pins", "Powder-actuated pins", "BOX", 82.3, GATOR_JAN),
    q("sealant", "Acoustical sealant", "EA", 10.5, GATOR_JAN),
    a("slip_track", "Deflection / slip track at deck", "LF", 3.75),
    a("kicker", "Bracing kicker / blocking at deck", "EA", 9.5),
    a("furring_clip", "Furring clip angle + anchor", "EA", 6.5),
    a("clg_frame", "GWB ceiling framing: CRC, hat channel, wire, anchors", "SF", 1.2),
    a("blocking", "FRT blocking / flat strap", "LF", 2.4),
    a("control_joint", "Zinc control joint 10'", "EA", 11),
    a("act", "ACT tile + 15/16\" grid, wire, angle", "SF", 2.4),
    a("lift_month", "26' scissor lift, one month", "MO", 1100),
    a("lift_delivery", "Lift delivery", "LS", 300),
    a("drywall_drop", "Supplier delivery, one drop", "EA", 200),
    q("pvc_2", "2\" PVC Sch 40 DWV", "LF", 1.07, FERG_PVC),
    q("pvc_3", "3\" PVC Sch 40 DWV", "LF", 2.15, FERG_PVC),
    q("pvc_4", "4\" PVC Sch 40 DWV", "LF", 2.92, FERG_PVC),
    q("pvc_6", "6\" PVC Sch 40 DWV", "LF", 5.72, FERG_PVC),
    q("cu_050", "1/2\" Type L copper", "LF", 3.63, FERG_NOV),
    q("cu_075", "3/4\" Type L copper", "LF", 5.95, FERG_NOV),
    q("cu_100", "1\" Type L copper", "LF", 8.88, FERG_NOV),
    q("cu_150", "1-1/2\" Type L copper", "LF", 23.21, FERG_NOV),
    a("pipe_insulation", "Pipe insulation", "LF", 3.25),
    a("saw_day", "Saw / breaker, one day", "DAY", 175),
    a("compactor_day", "Compactor, one day", "DAY", 95),
    a("camera_scope", "Sewer camera scope", "EA", 550),
  ],
};
