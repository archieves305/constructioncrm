import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/**
 * The estimating routes carry no access check of their own: each service they
 * call starts with one. This reads the services and fails on one that does not.
 */
it("every estimating service that takes a viewer checks them first", () => {
  const missing: string[] = [];
  let seen = 0;
  for (const f of ["service.ts", "documents.ts", "issue.ts"]) {
    const src = readFileSync(path.join(__dirname, f), "utf8");
    for (const m of src.matchAll(/export async function (\w+)\(viewer: Viewer[\s\S]*?\n}\n/g)) {
      seen += 1;
      if (!/(requireEstimate|requireEstimateProject|canEstimateProject)\(viewer/.test(m[0].split("\n").slice(0, 4).join("\n"))) missing.push(`${f}: ${m[1]}`);
    }
  }
  expect(missing).toEqual([]);
  expect(seen).toBeGreaterThan(15);
});

it("a route hands a service nothing but the viewer it signed in", () => {
  const root = path.resolve(__dirname, "../../app/api/bid-estimates");
  const routes = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts"));
  expect(routes.length).toBeGreaterThan(10);
  for (const f of routes) expect(readFileSync(path.join(root, f), "utf8")).not.toContain("prisma.");
});
