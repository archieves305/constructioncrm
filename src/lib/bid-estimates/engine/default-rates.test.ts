import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/** KNU's rates must never be in a script the browser downloads. */
it("no page, component or browser-shared module imports the default rates", () => {
  const root = path.resolve(__dirname, "../../..");
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("generated") && !/\.test\.tsx?$/.test(f));
  const offenders = files.filter((f) => readFileSync(path.join(root, f), "utf8").includes("engine/default-rates\"") || readFileSync(path.join(root, f), "utf8").includes("\"./default-rates\""));
  expect(offenders.filter((f) => f !== path.join("lib", "bid-estimates", "settings.ts"))).toEqual([]);
});
