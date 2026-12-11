import { z } from "zod";

/**
 * What a person measures, per trade. A null means "not answered yet" and
 * leaves the rows it drives unresolved; a zero means "none". Pure.
 */
const key = z.string().trim().min(1).max(40);
const label = z.string().trim().min(1).max(160);
/** Where the number came from: sheet, spec section, addendum, quote. */
const ref = z.string().trim().max(200).default("");
const amount = z.number().min(0).max(10_000_000).nullable();
const count = z.number().min(0).max(1_000_000).nullable();

export const WALL_KINDS = ["DECK", "PARTITION", "FURRING", "HEADER"] as const;
export type WallKind = (typeof WALL_KINDS)[number];
export const WALL_KIND_LABEL: Record<WallKind, string> = { DECK: "Full height to deck", PARTITION: "Partial-height partition", FURRING: "Furring, one face", HEADER: "Header / storefront wall" };
export const STUDS = ["600_20", "362_20", "362_25"] as const;
export type Stud = (typeof STUDS)[number];
export const STUD_LABEL: Record<Stud, string> = { "600_20": "6\" 20 ga", "362_20": "3-5/8\" 20 ga", "362_25": "3-5/8\" 25 ga" };
export const SPACINGS = [12, 16, 24] as const;
export const INSULATIONS = ["NONE", "R11", "R19", "SAB"] as const;
export const INSULATION_LABEL: Record<(typeof INSULATIONS)[number], string> = { NONE: "None", R11: "R-11 batt", R19: "R-19 batt", SAB: "Mineral wool" };

export const wallSchema = z.object({
  key,
  label,
  kind: z.enum(WALL_KINDS),
  lf: count,
  height: z.number().min(0).max(80).nullable(),
  stud: z.enum(STUDS),
  spacing: z.union([z.literal(12), z.literal(16), z.literal(24)]),
  faces: z.union([z.literal(1), z.literal(2)]),
  layers: z.union([z.literal(1), z.literal(2)]),
  board: z.enum(["TYPE_X", "MR"]),
  insulation: z.enum(INSULATIONS),
  /** Studs beyond the spacing, for corners and openings; null = the usual allowance for this kind of wall. */
  extraStuds: count,
  /** The rated assembly when the plans tag one (UL U419). */
  rating: z.string().trim().max(80).default(""),
  ref,
});
export type Wall = z.infer<typeof wallSchema>;

export const drywallTakeoffSchema = z.object({
  trade: z.literal("drywall"),
  /** True = the plans ask for true-gauge studs (no equivalents). */
  trueGauge: z.boolean(),
  walls: z.array(wallSchema).max(60),
  ceilingSf: count, ceilingRef: ref,
  mrOverExistingSf: count, mrRef: ref,
  plywoodLf: count, plywoodRef: ref,
  blockingLf: count, blockingRef: ref,
  actSf: count, actRef: ref,
  level5Sf: count, level5Ref: ref,
  /** Board above ceilings that is hung but not finished. */
  unfinishedSf: count,
  cornerBeadLf: count, lBeadLf: count, controlJointLf: count, trimRef: ref,
  doors: count, accessories: count, cornerGuards: count, frpSf: count, millworkHours: count, carpentryRef: ref,
  specialtyAllowance: amount, specialtyLabel: z.string().trim().max(160).default(""),
  carpentrySundries: amount,
  mobilizationHours: count, pointUpHours: count,
  lifts: count, liftMonths: count, smallTools: amount, deliveries: count,
});
export type DrywallTakeoff = z.infer<typeof drywallTakeoffSchema>;

export const PIPE_SYSTEMS = ["UNDERGROUND", "WASTE", "VENT", "WATER", "GAS"] as const;
export type PipeSystem = (typeof PIPE_SYSTEMS)[number];
export const PIPE_SYSTEM_LABEL: Record<PipeSystem, string> = { UNDERGROUND: "Underground waste", WASTE: "Above-ground waste", VENT: "Vent", WATER: "Domestic water", GAS: "Gas" };

export const pipeSchema = z.object({
  key, label, system: z.enum(PIPE_SYSTEMS),
  lf: count,
  /** A price on the rate schedule, or null to type one. */
  priceKey: z.string().max(40).nullable(),
  unitCost: amount,
  /** Hours per LF; null = the usual rate for the system. */
  hoursPerLf: z.number().min(0).max(20).nullable(),
  quoteKey: z.string().max(40).nullable().default(null),
  ref,
});
export type Pipe = z.infer<typeof pipeSchema>;

export const fixtureSchema = z.object({
  key, label,
  tag: z.string().trim().max(20).default(""),
  group: z.enum(["FIXTURE", "EQUIPMENT"]),
  qty: count,
  unitCost: amount,
  hoursEach: z.number().min(0).max(500).nullable(),
  quoteKey: z.string().max(40).nullable().default(null),
  ref,
});
export type Fixture = z.infer<typeof fixtureSchema>;

export const fittingSchema = z.object({ key, label, system: z.enum(PIPE_SYSTEMS), amount, ref });

export const plumbingTakeoffSchema = z.object({
  trade: z.literal("plumbing"),
  pipes: z.array(pipeSchema).max(80),
  fittings: z.array(fittingSchema).max(40),
  trenchLf: count, trenchRef: ref,
  insulationLf: count, insulationRef: ref,
  fixtures: z.array(fixtureSchema).max(120),
  preconHours: count, demoHours: count, demoMaterials: amount, demoRef: ref,
  closeoutHours: count,
  sawDays: count, compactorDays: count, cameraScopes: count,
  jettingAllowance: amount, permitAllowance: amount, permitRunnerHours: count, deliveries: amount,
});
export type PlumbingTakeoff = z.infer<typeof plumbingTakeoffSchema>;

export const takeoffSchema = z.discriminatedUnion("trade", [drywallTakeoffSchema, plumbingTakeoffSchema]);
export type Takeoff = z.infer<typeof takeoffSchema>;
