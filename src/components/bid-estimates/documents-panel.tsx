"use client";

import { useState } from "react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Pill } from "@/components/bids/pill";
import { usePrompt } from "@/components/shared/confirm-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Pick } from "./inputs";
import { fetchJson } from "@/lib/fetch-json";
import { useEstimateAction, type Estimate, type ProjectEstimateList } from "./use-estimate";

type Kind = ProjectEstimateList["documents"][number]["kind"];
export const KIND_LABEL: Record<Kind, string> = { PLANS: "Plans", SPECS: "Specs", ADDENDUM: "Addendum", RFI_ANSWER: "RFI answer", QUOTE: "Supplier quote", OTHER: "Other" };
const KINDS = (Object.keys(KIND_LABEL) as Kind[]).map((value) => ({ value, label: KIND_LABEL[value] }));
/** A document's date is a calendar day held at noon UTC. */
export const day = (d: string | null) => (d ? format(new Date(`${d.slice(0, 10)}T12:00:00`), "MMM d, yyyy") : null);
const LIMIT_MB = 25;

export function AddDocumentButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1 size-4" />Add a document</Button>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent size="md">{open && <DocumentForm projectId={projectId} onClose={() => setOpen(false)} />}</DialogContent></Dialog>
    </>
  );
}

function DocumentForm({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<Kind>("ADDENDUM");
  const [label, setLabel] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  const [location, setLocation] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const big = file !== null && file.size > LIMIT_MB * 1024 * 1024;
  async function submit() {
    setBusy(true);
    try {
      const form = new FormData();
      for (const [k, v] of Object.entries({ kind, label: label.trim(), issuedOn, location: location.trim() })) if (v) form.set(k, v);
      if (file) form.set("file", file);
      await fetchJson(`/api/bid-projects/${projectId}/documents`, { method: "POST", body: form });
      toast.success(kind === "QUOTE" ? "Quote filed" : "Document filed. Each estimate now asks whether it changes the price");
      await qc.invalidateQueries({ queryKey: ["bid-estimates"] });
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <DialogHeader><DialogTitle>Add a document</DialogTitle><DialogDescription>Plans, specs, addenda and answers the price depends on. Nothing goes out until every estimate has answered each one.</DialogDescription></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">Kind<Pick label="Kind" value={kind} options={KINDS} onChange={setKind} /></label>
        <Field label="Date on it"><Input type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} /></Field>
      </div>
      <Field label="Name" required><Input value={label} placeholder={kind === "ADDENDUM" ? "Addendum 1" : "Permit set"} onChange={(e) => setLabel(e.target.value)} /></Field>
      <Field label="File" help={`Up to ${LIMIT_MB} MB`} error={big ? `This file is over ${LIMIT_MB} MB. Leave it out and say where it is kept instead` : undefined}><Input type="file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !label) setLabel(f.name.replace(/\.[a-z0-9]+$/i, "")); }} /></Field>
      <Field label="Or where it is kept" help="A large plan set can stay on PlanHub or the shared drive"><Input value={location} placeholder="PlanHub, project files" onChange={(e) => setLocation(e.target.value)} /></Field>
      <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="brand" disabled={busy || big || !label.trim() || (!file && !location.trim())}>{busy ? "Filing…" : "File it"}</Button></DialogFooter>
    </form>
  );
}

export function DocumentName({ d }: { d: { label: string; kind: Kind; issuedOn: string | null; location: string | null; file: { id: string; fileName: string } | null } }) {
  return (
    <div className="min-w-0">
      {d.file ? <a className="font-medium underline" href={`/api/files/${d.file.id}`} target="_blank" rel="noreferrer">{d.label}</a> : <span className="font-medium">{d.label}</span>}
      <p className="text-xs text-muted-foreground">{[KIND_LABEL[d.kind], d.issuedOn ? `dated ${day(d.issuedOn)}` : null, d.location ? `kept at ${d.location}` : null].filter(Boolean).join(" · ")}</p>
    </div>
  );
}

/** The documents this price answers to, and the questions still open. */
export function DocumentsTab({ estimate, dirty }: { estimate: Estimate; dirty: boolean }) {
  const ask = usePrompt();
  const answer = useEstimateAction<{ documentId: string; answer: "INCLUDED" | "NO_CHANGE"; note: string | null }>((i) => `/api/bid-estimates/${estimate.id}/documents/${i.documentId}`, "PUT", "Answered");
  const remove = useEstimateAction<{ documentId: string; reason: string }>((i) => `/api/bid-projects/${estimate.project.id}/documents/${i.documentId}`, "DELETE", "Withdrawn");
  const question = useEstimateAction<{ question: string; exposure: number | null; blocking: boolean }>(`/api/bid-estimates/${estimate.id}/questions`, "POST", "Question added");
  const resolve = useEstimateAction<{ id: string; resolution: string }>((i) => `/api/bid-estimates/${estimate.id}/questions/${i.id}`, "PATCH", "Question settled");
  const [text, setText] = useState("");
  const [exposure, setExposure] = useState("");
  const [blocking, setBlocking] = useState(true);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border p-4">
        <div className="flex items-center justify-between gap-2"><h2 className="font-medium">Documents</h2><AddDocumentButton projectId={estimate.project.id} /></div>
        {estimate.documents.length === 0 && <p className="text-sm text-muted-foreground">Nothing filed yet. Add the plans this price is based on.</p>}
        {estimate.documents.map((d) => (
          <div key={d.id} className="space-y-2 border-t pt-3 text-sm first-of-type:border-0">
            <div className="flex items-start justify-between gap-2"><DocumentName d={d} />{d.asks && <Pill tone={d.answer ? "success" : "danger"}>{d.answer ? (d.answer.answer === "INCLUDED" ? "In the price" : "No change") : "Not answered"}</Pill>}</div>
            {d.answer?.note && <p className="text-muted-foreground">{d.answer.note}</p>}
            {d.asks && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={answer.isPending || dirty} title={dirty ? "Save the estimate first" : undefined} onClick={() => answer.mutate({ documentId: d.id, answer: "INCLUDED", note: null })}>It is in the price</Button>
                <Button size="sm" variant="outline" disabled={answer.isPending} onClick={async () => { const note = await ask({ title: `${d.label} changes nothing?`, label: "Why it does not affect this trade", confirmLabel: "No change" }); if (note) answer.mutate({ documentId: d.id, answer: "NO_CHANGE", note }); }}>It changes nothing…</Button>
                <Button size="sm" variant="ghost" onClick={async () => { const reason = await ask({ title: `Withdraw ${d.label}?`, label: "Reason", confirmLabel: "Withdraw" }); if (reason) remove.mutate({ documentId: d.id, reason }); }}>Filed by mistake…</Button>
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-medium">Open questions</h2>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); question.mutate({ question: text.trim(), exposure: exposure.trim() ? Number(exposure.replace(/[$,\s]/g, "")) : null, blocking }, { onSuccess: () => { setText(""); setExposure(""); } }); }}>
          <Input aria-label="Question" placeholder="Is the demising wall rated to deck?" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3 text-sm"><label className="flex items-center gap-2">Could be worth ($)<Input className="h-8 w-28" inputMode="decimal" value={exposure} onChange={(e) => setExposure(e.target.value)} /></label><label className="flex items-center gap-1.5"><input type="checkbox" checked={blocking} onChange={(e) => setBlocking(e.target.checked)} /> Must be settled before the price goes out</label><Button type="submit" size="sm" variant="outline" disabled={text.trim().length < 3 || question.isPending}>Add</Button></div>
        </form>
        {estimate.issues.map((i) => (
          <div key={i.id} className="space-y-1 border-t pt-3 text-sm">
            <div className="flex items-start justify-between gap-2"><span className={i.resolvedAt ? "text-muted-foreground line-through" : ""}>{i.question}</span>{!i.resolvedAt && <Pill tone={i.blocking ? "danger" : "warning"}>{i.blocking ? "Must be settled" : "Open"}</Pill>}</div>
            {i.exposure !== null && <p className="text-xs text-muted-foreground">Could be worth ${i.exposure.toLocaleString("en-US")}</p>}
            {i.resolution ? <p>{i.resolution}</p> : <Button size="sm" variant="ghost" onClick={async () => { const resolution = await ask({ title: "What was the answer?", label: "Answer", multiline: true, confirmLabel: "Settle it" }); if (resolution) resolve.mutate({ id: i.id, resolution }); }}>Settle…</Button>}
          </div>
        ))}
      </section>
    </div>
  );
}
