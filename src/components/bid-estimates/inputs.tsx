"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * A number someone measures. Empty is "not answered yet" (and stops approval);
 * 0 is "none". The text typed is kept as typed until it is left.
 */
export function NumberInput({ value, onChange, className, disabled, step, ...rest }: { value: number | null; onChange: (v: number | null) => void; className?: string; disabled?: boolean; step?: string; id?: string; "aria-label"?: string; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? "" : String(value));
  const parsed = shown.trim() === "" ? null : Number(shown.replace(/[$,\s]/g, ""));
  const bad = parsed !== null && !Number.isFinite(parsed);
  return (
    <Input
      {...rest}
      inputMode="decimal"
      data-step={step}
      className={cn("h-8 text-right tabular-nums", value === null && "border-tone-warning-fg/50 bg-tone-warning-soft", className)}
      aria-invalid={bad || undefined}
      disabled={disabled}
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        const raw = e.target.value.trim();
        const n = raw === "" ? null : Number(raw.replace(/[$,\s]/g, ""));
        if (n === null || Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => setText(null)}
    />
  );
}

/** A small native select: the takeoff tables have dozens, and a phone shows its own picker. */
export function Pick<T extends string | number>({ value, options, onChange, disabled, label, className }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean; label: string; className?: string }) {
  return (
    <select
      aria-label={label}
      disabled={disabled}
      className={cn("h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60", className)}
      value={String(value)}
      onChange={(e) => { const hit = options.find((o) => String(o.value) === e.target.value); if (hit) onChange(hit.value); }}
    >
      {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
    </select>
  );
}

export const asOptions = <T extends string>(labels: Record<T, string>): { value: T; label: string }[] => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/** Warn before a tab with unsaved changes is closed. */
export function useWarnUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

export const usd0 = (n: number | null | undefined) => (n == null ? "?" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
export const num = (n: number | null | undefined, digits = 1) => (n == null ? "?" : n.toLocaleString("en-US", { maximumFractionDigits: digits }));
