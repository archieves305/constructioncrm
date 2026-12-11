import type { DrywallTakeoff, PlumbingTakeoff } from "../takeoff-schema";

/** The planhub-bid skill's own example job (commit 83b452c), entered as a takeoff. */
export const SKILL_DRYWALL: DrywallTakeoff = {
  trade: "drywall",
  trueGauge: true,
  walls: [
    { key: "t1", label: "Type 1", kind: "DECK", lf: 245, height: 21.375, stud: "600_20", spacing: 16, faces: 2, layers: 1, board: "TYPE_X", insulation: "R19", extraStuds: null, rating: "", ref: "A1.0, A3.0" },
    { key: "t2", label: "Type 2", kind: "PARTITION", lf: 35, height: 10, stud: "362_20", spacing: 16, faces: 2, layers: 1, board: "TYPE_X", insulation: "R11", extraStuds: null, rating: "", ref: "A1.0" },
    { key: "f1", label: "Perimeter furring", kind: "FURRING", lf: 135, height: 14, stud: "362_20", spacing: 16, faces: 1, layers: 1, board: "TYPE_X", insulation: "R11", extraStuds: null, rating: "", ref: "A1.0" },
    { key: "h1", label: "Header wall", kind: "HEADER", lf: 105, height: 11, stud: "600_20", spacing: 16, faces: 1, layers: 1, board: "TYPE_X", insulation: "NONE", extraStuds: null, rating: "", ref: "A6.1" },
  ],
  ceilingSf: 500, ceilingRef: "A1.4", mrOverExistingSf: 1400, mrRef: "Note 106", plywoodLf: 320, plywoodRef: "Note 103", blockingLf: 400, blockingRef: "",
  actSf: 800, actRef: "A1.4/A4.0", level5Sf: 490, level5Ref: "", unfinishedSf: 800, cornerBeadLf: 1200, lBeadLf: 800, controlJointLf: 420, trimRef: "",
  doors: 12, accessories: 30, cornerGuards: 60, frpSf: 1200, millworkHours: 56, carpentryRef: "Scope letter", specialtyAllowance: 1500, specialtyLabel: "Fitting room mirrors", carpentrySundries: 900,
  mobilizationHours: 16, pointUpHours: 20, lifts: 2, liftMonths: 2, smallTools: 400, deliveries: 3,
};

const pipe = (key: string, label: string, system: PlumbingTakeoff["pipes"][number]["system"], lf: number, priceKey: string | null, unitCost: number | null = null) => ({ key, label, system, lf, priceKey, unitCost, hoursPerLf: null, quoteKey: null, ref: "" });
const fix = (key: string, label: string, qty: number, unitCost: number, hoursEach: number, group: "FIXTURE" | "EQUIPMENT" = "FIXTURE") => ({ key, label, tag: "", group, qty, unitCost, hoursEach, quoteKey: "ferguson-2026-11-18", ref: "" });

export const SKILL_PLUMBING: PlumbingTakeoff = {
  trade: "plumbing",
  pipes: [
    pipe("ug4", "4\" PVC Sch 40 DWV", "UNDERGROUND", 40, "pvc_4"), pipe("ug3", "3\" PVC Sch 40 DWV", "UNDERGROUND", 45, "pvc_3"), pipe("ug2", "2\" PVC Sch 40 DWV", "UNDERGROUND", 60, "pvc_2"),
    pipe("v", "2\"/3\" PVC vent + fittings", "VENT", 80, null, 7.25),
    pipe("w15", "1-1/2\" Type L copper", "WATER", 30, "cu_150"), pipe("w1", "1\" Type L copper", "WATER", 60, "cu_100"), pipe("w34", "3/4\" Type L copper", "WATER", 140, "cu_075"), pipe("w12", "1/2\" Type L copper", "WATER", 90, "cu_050"),
  ],
  fittings: [{ key: "ug", label: "DWV fittings, closet flanges, test tees, bedding", system: "UNDERGROUND", amount: 1210, ref: "" }, { key: "w", label: "Fittings, hangers, valves, WHAs", system: "WATER", amount: 1723, ref: "" }],
  trenchLf: 95, trenchRef: "", insulationLf: 320, insulationRef: "",
  fixtures: [fix("wc1", "WC-1 incl. seat + supply", 2, 353, 3), fix("wc2", "WC-2 ADA incl. seat + supply", 2, 378, 3), fix("lav", "LAV + carrier + sensor faucet + TMV + trap guard", 4, 1232.43, 5), fix("ewc", "EWC bi-level w/ bottle filler + carrier", 1, 3427.89, 5), fix("brk", "Break sink + faucet", 1, 791.34, 3), fix("mop", "Mop sink + faucet", 1, 471, 4), fix("fd", "FD, cleanouts, HB/FPHB, existing FD refurb", 1, 1781, 10), fix("wh", "Water heater + exp. tank + recirc pump", 1, 2567, 10, "EQUIPMENT")],
  preconHours: 8, demoHours: 24, demoMaterials: 250, demoRef: "", closeoutHours: 38, sawDays: 3, compactorDays: 1, cameraScopes: 2, jettingAllowance: 1200, permitAllowance: 1500, permitRunnerHours: 4, deliveries: 200,
};
