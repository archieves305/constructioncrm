import { describe, expect, it } from "vitest";
import { HttpError } from "@/lib/fetch-json";
import { createSendOnce } from "./send-once";

function harness() {
  let n = 0;
  const keys: string[] = [];
  const replies: { resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
  const once = createSendOnce(() => `key-${++n}`);
  const press = (body: string) =>
    once("/api/x", { method: "POST", body }, (_url, init) => {
      keys.push((init.headers as Record<string, string>)["Idempotency-Key"]!);
      return new Promise((resolve, reject) => replies.push({ resolve, reject }));
    });
  return { press, keys, replies };
}

describe("createSendOnce", () => {
  it("sends a double click once and gives both the same answer", async () => {
    const h = harness();
    const a = h.press("1");
    const b = h.press("1");
    h.replies[0]!.resolve("ok");
    expect(await Promise.all([a, b])).toEqual(["ok", "ok"]);
    expect(h.keys).toEqual(["key-1"]);
  });

  it("uses a new key for the next write after a success", async () => {
    const h = harness();
    const a = h.press("1");
    h.replies[0]!.resolve("ok");
    await a;
    void h.press("1");
    expect(h.keys).toEqual(["key-1", "key-2"]);
  });

  it("keeps the key when the answer never arrived, so a retry is recognised", async () => {
    for (const fault of [new TypeError("network"), new HttpError(502, "bad gateway"), new HttpError(409, "running", { code: "in_progress" })]) {
      const h = harness();
      const a = h.press("1");
      h.replies[0]!.reject(fault);
      await expect(a).rejects.toBe(fault);
      void h.press("1");
      expect(h.keys).toEqual(["key-1", "key-1"]);
    }
  });

  it("uses a new key after a refusal, or when the form changed", async () => {
    const h = harness();
    const a = h.press("1");
    h.replies[0]!.reject(new HttpError(409, "closed"));
    await expect(a).rejects.toThrow("closed");
    const b = h.press("1");
    h.replies[1]!.reject(new TypeError("network"));
    await expect(b).rejects.toThrow();
    void h.press("2");
    expect(h.keys).toEqual(["key-1", "key-2", "key-3"]);
  });
});
