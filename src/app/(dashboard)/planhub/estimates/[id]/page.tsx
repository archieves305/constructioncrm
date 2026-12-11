"use client";

import { use } from "react";
import Link from "next/link";
import { Calculator } from "lucide-react";
import { useEstimate } from "@/components/bid-estimates/use-estimate";
import { EstimateWorkspace } from "@/components/bid-estimates/workspace";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { Button } from "@/components/ui/button";

export default function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useEstimate(id);
  if (q.isLoading) return <ListSkeleton rows={6} />;
  if (!q.data) return <EmptyState icon={Calculator} title="This estimate could not be loaded" description={(q.error as Error | null)?.message ?? "Not found"} action={<Button variant="outline" render={<Link href="/planhub/projects" />} nativeButton={false}>Back to projects</Button>} />;
  // A new revision starts clean: no half-typed change carries over from the last one.
  return <EstimateWorkspace key={q.data.revision.id} estimate={q.data} />;
}
