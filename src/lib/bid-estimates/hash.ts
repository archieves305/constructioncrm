import { createHash } from "node:crypto";

/** JSON with its keys sorted at every level: Postgres reorders them, and a fingerprint must not care. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** What an approval is an approval of. */
export function revisionHash(input: { content: unknown; ratesVersionId: string; documentIds: readonly string[] }): string {
  return createHash("sha256").update(canonicalJson({ content: input.content, rates: input.ratesVersionId, documents: [...input.documentIds].sort() })).digest("hex");
}
