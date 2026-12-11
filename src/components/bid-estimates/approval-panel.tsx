"use client";

import { useState } from "react";
import { format } from "date-fns";
import { FileText } from "lucide-react";
import Link from "next/link";
import { Pill } from "@/components/bids/pill";
import { usePrompt } from "@/components/shared/confirm-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { Composed, EstimateContent } from "@/lib/bid-estimates/content";
import type { Review } from "@/lib/bid-estimates/policy";
import { num, Pick, usd0 } from "./inputs";
import { ACTION_LABEL, STATUS_LABEL, STATUS_TONE, useEstimateAction, type Estimate } from "./use-estimate";

const when = (d: string) => format(new Date(d), "MMM d, yyyy h:mm a");
const percent = (n: number) => `${(n * 100).toFixed(1)}%`;

/** The price as it stands, and what stands between it and the GC. */
export function PriceCard({ composed }: { composed: Composed }) {
  const p = composed.priced;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Price</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-3xl font-semibold tabular-nums">{usd0(p.bid)}</p>
        {p.unresolved.length > 0 && <p className="text-tone-danger-fg">Not complete: {p.unresolved.length} {p.unresolved.length === 1 ? "row has" : "rows have"} no number yet.</p>}
        <dl className="space-y-1">{p.lines.filter((l) => l.sell > 0).map((l) => <Line key={l.key} k={l.name} v={usd0(l.sell)} />)}</dl>
        <dl className="space-y-1 border-t pt-2 text-muted-foreground">
          <Line k="Material" v={usd0(p.material)} /><Line k="Field hours" v={num(p.hours, 0)} /><Line k="Our direct cost" v={usd0(p.direct)} /><Line k="Profit" v={`${usd0(p.profit)} · ${percent(p.margin)}`} />
          {composed.perBoard !== null && <Line k="Sell per sheet, hung and finished" v={`$${composed.perBoard}`} />}
        </dl>
        <p className="text-xs text-muted-foreground">Only people who price bids see our cost. It is never in the proposal.</p>
      </CardContent>
    </Card>
  );
}
const Line = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3"><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>;

export function ChecksCard({ review }: { review: Review }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Checks</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {review.blockers.length === 0 ? <p className="text-tone-success-fg">Nothing stops this price.</p> : <div><p className="font-medium text-tone-danger-fg">Settle before it can be approved</p><ul className="mt-1 list-disc space-y-1 pl-4">{review.blockers.map((b, i) => <li key={i}>{b.message}</li>)}</ul></div>}
        {review.warnings.length > 0 && <div><p className="font-medium">Worth a look</p><ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">{review.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
        {review.approverReasons.length > 0 && <div><p className="font-medium">Why it needs approval</p><ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">{review.approverReasons.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
      </CardContent>
    </Card>
  );
}

export function ApprovalCard({ estimate: e, review, dirty }: { estimate: Estimate; review: Review; dirty: boolean }) {
  const ask = usePrompt();
  const url = `/api/bid-estimates/${e.id}`;
  const request = useEstimateAction<{ lockVersion: number; note: string | null }, { approved: boolean }>(`${url}/request`, "POST", (r) => (r.approved ? "Approved. Write the proposal next" : `Sent to ${e.approver?.name ?? "the approver"}`));
  const withdraw = useEstimateAction<object>(`${url}/request/withdraw`, "POST", "Taken back. You can change it now");
  const revise = useEstimateAction<{ reason: string }>(`${url}/revisions`, "POST", "New revision started");
  const hard = review.blockers.filter((b) => !b.overridable);
  const s = e.revision.status;
  async function startRevision() {
    const reason = await ask({ title: "Start a new revision?", description: s === "APPROVED" ? "The approved one stays on record, but can no longer be sent. The new one needs its own approval." : undefined, label: "What is changing", confirmLabel: "Start it" });
    if (reason && reason.length >= 3) revise.mutate({ reason });
  }
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="text-base">Approval</CardTitle><Pill tone={STATUS_TONE[s]}>{STATUS_LABEL[s]}</Pill></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {s === "DRAFT" && (
          <>
            {!e.approver && <p className="text-tone-danger-fg">No approver is set. An admin sets one under Admin → Bid Estimating.</p>}
            {dirty && <p className="text-muted-foreground">Save your changes first.</p>}
            {hard.length > 0 && !dirty && <p className="text-muted-foreground">{hard.length} {hard.length === 1 ? "check has" : "checks have"} to be settled first.</p>}
            <Button variant="brand" className="w-full" disabled={dirty || hard.length > 0 || request.isPending} onClick={async () => {
              if (e.viewer.mayReleaseNow) return request.mutate({ lockVersion: e.revision.lockVersion, note: null });
              const note = await ask({ title: `Send to ${e.approver?.name ?? "the approver"}?`, description: "The estimate is locked until it is approved, returned or taken back.", label: "Anything they should know", required: false, multiline: true, confirmLabel: "Send for approval" });
              if (note !== null) request.mutate({ lockVersion: e.revision.lockVersion, note: note || null });
            }}>{e.viewer.mayReleaseNow ? "Approve this price" : "Send for approval"}</Button>
          </>
        )}
        {s === "IN_APPROVAL" && (
          <>
            {e.viewer.isApprover ? <Decide estimate={e} /> : <p>{e.approver?.name ?? "The approver"} has been asked to approve {usd0(e.revisions[0]!.bidTotal)}.</p>}
            <Button variant="ghost" size="sm" disabled={withdraw.isPending} onClick={() => withdraw.mutate({})}>Take it back to change it</Button>
          </>
        )}
        {s === "APPROVED" && <><Issue estimate={e} /><Button variant="ghost" size="sm" disabled={revise.isPending} onClick={startRevision}>Change the price…</Button></>}
        {(s === "RETURNED" || s === "SUPERSEDED") && <Button variant="outline" size="sm" disabled={revise.isPending} onClick={startRevision}>Start a new revision…</Button>}
      </CardContent>
    </Card>
  );
}

function Decide({ estimate: e }: { estimate: Estimate }) {
  const ask = usePrompt();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const decide = useEstimateAction<{ approve: boolean; hash: string; note: string | null; passes: { code: string; reason: string }[] }>(`/api/bid-estimates/${e.id}/decision`, "POST", (r: unknown) => ((r as { status: string }).status === "APPROVED" ? "Approved" : "Returned for changes"));
  const codes = [...new Map(e.viewer.mustPass.map((p) => [p.code, p])).values()];
  const ready = codes.every((p) => (reasons[p.code] ?? "").trim().length >= 3);
  const stuck = e.review.blockers.some((b) => !b.overridable);
  return (
    <div className="space-y-3">
      {codes.map((p) => <label key={p.code} className="grid gap-1"><span>{e.viewer.mustPass.filter((x) => x.code === p.code).map((x) => x.message).join(" ")}</span><Textarea rows={2} placeholder="Why this is all right" value={reasons[p.code] ?? ""} onChange={(ev) => setReasons({ ...reasons, [p.code]: ev.target.value })} /></label>)}
      {stuck && <p className="text-tone-danger-fg">Something changed after it was sent. Return it so the checks can be settled.</p>}
      <div className="flex gap-2">
        <Button variant="brand" className="flex-1" disabled={!ready || stuck || decide.isPending} onClick={() => decide.mutate({ approve: true, hash: e.revision.hash ?? "", note: null, passes: codes.map((p) => ({ code: p.code, reason: reasons[p.code]!.trim() })) })}>Approve {usd0(e.revisions[0]!.bidTotal)}</Button>
        <Button variant="outline" disabled={decide.isPending} onClick={async () => { const note = await ask({ title: "Return it for changes", label: "What to change", multiline: true, confirmLabel: "Return it" }); if (note) decide.mutate({ approve: false, hash: e.revision.hash ?? "", note, passes: [] }); }}>Return…</Button>
      </div>
    </div>
  );
}

function Issue({ estimate: e }: { estimate: Estimate }) {
  const content = e.content as EstimateContent;
  const [org, setOrg] = useState("");
  const issue = useEstimateAction<{ organizationId: string | null }, { version: number; alreadyIssued: boolean; ready: string[] }>(`/api/bid-estimates/${e.id}/proposal`, "POST", (r) => (r.alreadyIssued ? "That proposal is already written" : `Proposal written${r.ready.length ? `. Ready to send: ${r.ready.join(", ")}` : ""}`));
  const written = e.proposals.filter((p) => p.revisionNumber === e.revision.number && p.status === "VERIFIED");
  return (
    <div className="space-y-2">
      {content.variants.length > 0 && <Pick label="Who it is for" value={org} options={[{ value: "", label: "Every GC" }, ...content.variants.map((v) => ({ value: v.organizationId, label: v.name }))]} onChange={setOrg} />}
      <Button variant="brand" className="w-full" disabled={issue.isPending || written.some((p) => (p.organization?.id ?? "") === org)} onClick={() => issue.mutate({ organizationId: org || null })}>{issue.isPending ? "Writing…" : "Write the proposal (PDF and Word)"}</Button>
      {written.length > 0 && <p>Send the file yourself, then <Link className="underline" href={`/planhub/projects/${e.project.id}#proposals`}>record it as sent</Link> on the project. The CRM sends nothing.</p>}
    </div>
  );
}

export function HistoryTab({ estimate: e }: { estimate: Estimate }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-medium">Proposals</h2>
        {e.proposals.length === 0 && <p className="text-sm text-muted-foreground">None written yet.</p>}
        {e.proposals.map((p) => (
          <div key={p.id} className="space-y-1 border-t pt-3 text-sm">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">v{p.version} · {usd0(p.total)} · {p.organization?.name ?? "every GC"}</span><Pill tone={p.status === "VERIFIED" ? "success" : "neutral"}>{p.status === "VERIFIED" ? "Current" : "Replaced"}</Pill></div>
            <p className="text-xs text-muted-foreground">From revision {p.revisionNumber ?? "?"} · {when(p.createdAt)}</p>
            <div className="flex flex-wrap gap-3">{p.file && <a className="inline-flex items-center gap-1 underline" href={`/api/files/${p.file.id}`} target="_blank" rel="noreferrer"><FileText className="size-3.5" />PDF</a>}{p.wordFile && <a className="inline-flex items-center gap-1 underline" href={`/api/files/${p.wordFile.id}?download=1`}><FileText className="size-3.5" />Word</a>}</div>
            {p.submissions.map((x) => <p key={x.id}>Sent to {x.gc} on {format(new Date(x.submittedAt), "MMM d, yyyy")}{x.releaseStatus === "NOT_APPROVED" && <span className="text-tone-danger-fg"> · without approval</span>}</p>)}
          </div>
        ))}
      </section>
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-medium">Revisions</h2>
        {e.revisions.map((r) => (
          <div key={r.id} className="space-y-1 border-t pt-3 text-sm">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">R{r.number} · {usd0(r.bidTotal)}</span><Pill tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill></div>
            {r.reason && <p className="text-muted-foreground">{r.reason}</p>}
            {r.approvals.map((a) => <p key={a.id}>{ACTION_LABEL[a.action]} by {a.actor}, {when(a.createdAt)}{a.note ? `: ${a.note}` : ""}{(a.overrides as { message: string; reason: string }[] | null)?.map((o, i) => <span key={i} className="block pl-3 text-muted-foreground">Passed “{o.message}” because {o.reason}</span>)}</p>)}
            {r.contentHash && <p className="text-xs text-muted-foreground">Fingerprint {r.contentHash.slice(0, 12)}</p>}
          </div>
        ))}
      </section>
    </div>
  );
}
