import { z } from "zod";

const id = z.string().trim().min(1).max(40);
const note = z.string().trim().max(2000).nullish().transform((v) => v || null);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use a date").nullish().transform((v) => v || null);

export const createEstimateSchema = z.object({ scopeId: id, packageLabel: z.string().trim().min(1).max(80).default("Base bid"), ownerUserId: id.nullish().transform((v) => v || null) });
/** `content` is checked in the service against estimateContentSchema, so its message names the field. */
export const saveDraftSchema = z.object({ lockVersion: z.number().int().min(0), content: z.unknown() });
export const wordingSuggestionSchema = z.object({ content: z.unknown() });
export const requestSchema = z.object({ lockVersion: z.number().int().min(0), note });
export const decideSchema = z.object({ approve: z.boolean(), hash: z.string().length(64), note, passes: z.array(z.object({ code: z.string().min(1).max(40), reason: z.string().trim().min(3, "say why").max(1000) })).max(20).default([]) });
export const revisionSchema = z.object({ reason: z.string().trim().min(3, "say what changed").max(1000) });
export const ownerSchema = z.object({ ownerUserId: id });
export const ratesSchema = z.object({ lockVersion: z.number().int().min(0) });
export const issueSchema = z.object({ organizationId: id.nullish().transform((v) => v || null) });
export const questionSchema = z.object({ question: z.string().trim().min(3).max(2000), exposure: z.number().min(0).max(10_000_000).nullish().transform((v) => v ?? null), blocking: z.boolean().default(false) });
export const resolveSchema = z.object({ resolution: z.string().trim().min(2, "say what the answer was").max(2000) });
export const answerSchema = z.object({ answer: z.enum(["INCLUDED", "NO_CHANGE"]), note });
export const voidSchema = z.object({ reason: z.string().trim().min(3, "say why").max(500) });
export const documentFieldsSchema = z.object({ kind: z.enum(["PLANS", "SPECS", "ADDENDUM", "RFI_ANSWER", "QUOTE", "OTHER"]), label: z.string().trim().min(1, "name the document").max(160), issuedOn: dayKey, location: z.string().trim().max(300).nullish().transform((v) => v || null) });
export const settingsVersionSchema = z.object({ kind: z.enum(["RATES", "POLICY"]), baseVersion: z.number().int().min(1), data: z.unknown(), note: z.string().trim().min(3, "say what changed").max(500) });
