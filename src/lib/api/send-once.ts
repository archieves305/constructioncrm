import { HttpError } from "@/lib/fetch-json";

/**
 * Sends a write once, however many times the button is pressed. Client-side
 * half of `withIdempotency`: each distinct write gets one Idempotency-Key.
 *
 *   - the same write pressed again while it is running shares its answer;
 *   - after a network fault or a 5xx the key is kept, so a retry of a write
 *     that did get through is answered with the first result;
 *   - after a success, a refusal (4xx) or a change to the form, the key is new.
 */
export function createSendOnce(newKey: () => string = () => crypto.randomUUID()) {
  let last: { signature: string; key: string; running: Promise<unknown> | null } | null = null;
  return function sendOnce<T>(url: string, init: RequestInit & { body?: string }, send: (url: string, init: RequestInit) => Promise<T>): Promise<T> {
    const signature = `${init.method ?? "GET"} ${url} ${init.body ?? ""}`;
    if (last?.signature === signature && last.running) return last.running as Promise<T>;
    const entry = last?.signature === signature ? last : { signature, key: newKey(), running: null as Promise<unknown> | null };
    last = entry;
    const forget = () => {
      if (last === entry) last = null;
    };
    const running = send(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), "Idempotency-Key": entry.key } }).then(
      (r) => {
        forget();
        return r;
      },
      (e) => {
        entry.running = null;
        const stillRunning = e instanceof HttpError && (e.body as { code?: string } | null)?.code === "in_progress";
        if (e instanceof HttpError && e.status < 500 && !stillRunning) forget();
        throw e;
      },
    );
    entry.running = running;
    return running;
  };
}
