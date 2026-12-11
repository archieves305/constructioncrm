"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Pill } from "@/components/bids/pill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { AddDocumentButton, DocumentName } from "./documents-panel";
import { Pick, usd0 } from "./inputs";
import { STATUS_LABEL, STATUS_TONE, useEstimateAction, useProjectEstimates, type ProjectEstimateList } from "./use-estimate";

/** The project's own drywall and plumbing prices, and the documents behind them. Nothing at all for someone who may not price bids. */
export function EstimatesCard({ projectId }: { projectId: string }) {
  const q = useProjectEstimates(projectId);
  const [starting, setStarting] = useState(false);
  if (q.isError) return <Card><CardContent className="pt-4 text-sm text-tone-danger-fg">The estimates could not be loaded: {(q.error as Error).message}</CardContent></Card>;
  if (!q.data) return null;
  const { estimates, scopes, documents } = q.data;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Estimates and documents</CardTitle>
        <div className="flex flex-wrap gap-2"><AddDocumentButton projectId={projectId} />{scopes.length > 0 && <Button size="sm" variant="brand" onClick={() => setStarting(true)}><Plus className="mr-1 size-4" />New estimate</Button>}</div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {estimates.length === 0 && <p className="text-muted-foreground">{scopes.length ? "No estimate yet. Start one to price the drywall or plumbing here." : "This project has no drywall or plumbing scope to price."}</p>}
        {estimates.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><Link className="font-medium hover:underline" href={`/planhub/estimates/${e.id}`}>{e.scope.label}{e.packageLabel === "Base bid" ? "" : `: ${e.packageLabel}`}</Link><Pill tone={STATUS_TONE[e.revision.status]}>{STATUS_LABEL[e.revision.status]}</Pill></div>
              <p className="text-xs text-muted-foreground">{e.code} R{e.revision.number} · {e.owner.firstName} {e.owner.lastName}</p>
              {e.unanswered.length > 0 && <p className="text-xs text-tone-danger-fg">Not checked against: {e.unanswered.join(", ")}</p>}
            </div>
            <span className="font-medium tabular-nums">{usd0(e.revision.bidTotal)}</span>
          </div>
        ))}
        {documents.length > 0 && <div className="space-y-2 border-t pt-3">{documents.map((d) => <DocumentName key={d.id} d={d} />)}</div>}
      </CardContent>
      <Dialog open={starting} onOpenChange={setStarting}><DialogContent size="sm">{starting && <StartForm projectId={projectId} scopes={scopes} onClose={() => setStarting(false)} />}</DialogContent></Dialog>
    </Card>
  );
}

function StartForm({ projectId, scopes, onClose }: { projectId: string; scopes: ProjectEstimateList["scopes"]; onClose: () => void }) {
  const router = useRouter();
  const [scopeId, setScope] = useState(scopes[0]!.id);
  const [packageLabel, setPackage] = useState("Base bid");
  const create = useEstimateAction<{ scopeId: string; packageLabel: string }, { id: string }>(`/api/bid-projects/${projectId}/estimates`, "POST", "Estimate started");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate({ scopeId, packageLabel: packageLabel.trim() }, { onSuccess: (r) => { onClose(); router.push(`/planhub/estimates/${r.id}`); } }); }}>
      <DialogHeader><DialogTitle>New estimate</DialogTitle><DialogDescription>One estimate per trade. Every GC bidding the job gets the same price unless you say otherwise.</DialogDescription></DialogHeader>
      <label className="grid gap-1.5 text-sm font-medium">Trade<Pick label="Trade" value={scopeId} options={scopes.map((s) => ({ value: s.id, label: s.label }))} onChange={setScope} /></label>
      <Field label="Package" help="Change this only when one trade is bid as separate packages"><Input value={packageLabel} onChange={(e) => setPackage(e.target.value)} /></Field>
      <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="brand" disabled={!packageLabel.trim() || create.isPending}>Start</Button></DialogFooter>
    </form>
  );
}
