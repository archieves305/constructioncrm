import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * One job with one step, kept in memory: enough of Prisma for `tick` to claim
 * it, and for another process to take it away while the step is running.
 */
type Step = { id: string; status: string; lockToken: string | null; lockedAt: Date | null; result?: unknown; error?: string | null };
const h = vi.hoisted(() => ({ step: {} as Step, during: (() => undefined) as (ctx: { assertHeld: () => Promise<void> }) => unknown }));

vi.mock("@/lib/db/prisma", () => {
  const matches = (w: { id?: string; status?: string; lockToken?: string }) => (w.id === undefined || w.id === h.step.id) && (w.status === undefined || w.status === h.step.status) && (w.lockToken === undefined || w.lockToken === h.step.lockToken);
  return {
    prisma: {
      // the claim: token is the first bound value
      $queryRaw: async (_sql: TemplateStringsArray, token: string) => {
        if (h.step.status !== "PENDING") return [];
        Object.assign(h.step, { status: "RUNNING", lockToken: token, lockedAt: new Date() });
        return [{ id: h.step.id, step_key: "specs", attempts: 1 }];
      },
      planJobStep: {
        updateMany: async ({ where, data }: { where: { id?: string; status?: string; lockToken?: string; lockedAt?: { lt: Date } }; data: Partial<Step> }) => {
          if (!matches(where) || (where.lockedAt && !(h.step.lockedAt && h.step.lockedAt < where.lockedAt.lt))) return { count: 0 };
          Object.assign(h.step, data);
          return { count: 1 };
        },
        count: async ({ where }: { where: { id?: string; status?: string; lockToken?: string } }) => (where.id && matches(where) ? 1 : 0),
        findMany: async () => [{ stepKey: "specs", status: h.step.status, dependsOn: [] }],
      },
      planJob: {
        findUnique: async () => ({ id: "j", status: "RUNNING", kind: "ANALYZE_TAKEOFF", planDocumentId: null, takeoffId: "t", requestedByUserId: "u", startedAt: new Date(), steps: [{ stepKey: "specs", status: h.step.status, dependsOn: [], error: null }] }),
        update: async () => undefined,
      },
      takeoff: { findUnique: async () => null },
    },
  };
});
vi.mock("./analyze-handlers", () => ({ runAnalyzeStep: async (ctx: { assertHeld: () => Promise<void> }) => h.during(ctx) }));
vi.mock("./handlers", () => ({ runIndexStep: async () => ({}) }));

import { tick } from "./runner";

describe("tick", () => {
  beforeEach(() => {
    h.step = { id: "s", status: "PENDING", lockToken: null, lockedAt: null };
  });

  it("records the outcome of a step it still holds", async () => {
    h.during = async (ctx) => {
      await ctx.assertHeld();
      return { read: 1 };
    };
    await tick("j");
    expect(h.step).toMatchObject({ status: "DONE", result: { read: 1 }, lockToken: null });
  });

  it("leaves a newer run's result alone when its own arrives late", async () => {
    h.during = () => {
      Object.assign(h.step, { status: "DONE", lockToken: null, result: { read: "newer" } });
      return { read: "late" };
    };
    const r = await tick("j");
    expect(h.step.result).toEqual({ read: "newer" });
    expect(r.ran).toBe(0);
  });

  it("does not fail or restart a step another run has taken over", async () => {
    h.during = () => {
      Object.assign(h.step, { lockToken: "someone-else" });
      throw new Error("late failure");
    };
    await tick("j");
    expect(h.step).toMatchObject({ status: "RUNNING", lockToken: "someone-else" });
    expect(h.step.error).toBeUndefined();
  });

  it("keeps a cancelled step cancelled, and stops it before it saves anything", async () => {
    let saved = false;
    h.during = async (ctx) => {
      Object.assign(h.step, { status: "SKIPPED", lockToken: null });
      await ctx.assertHeld();
      saved = true;
      return {};
    };
    await tick("j");
    expect(saved).toBe(false);
    expect(h.step.status).toBe("SKIPPED");
  });
});
