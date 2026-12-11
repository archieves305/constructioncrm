"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createSendOnce } from "@/lib/api/send-once";
import { fetchJson, retryServerErrors } from "@/lib/fetch-json";
import type { EstimateView, ProjectEstimates } from "@/lib/bid-estimates/service";

/** What the API sends: the service's answer with its dates as text. */
type Wire<T> = T extends Date ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;
export type Estimate = Wire<EstimateView>;
export type ProjectEstimateList = Wire<ProjectEstimates>;

export const STATUS_LABEL: Record<Estimate["revision"]["status"], string> = { DRAFT: "Draft", IN_APPROVAL: "Waiting for approval", APPROVED: "Approved", RETURNED: "Returned", SUPERSEDED: "Replaced" };
export const STATUS_TONE: Record<Estimate["revision"]["status"], "neutral" | "info" | "warning" | "success" | "danger"> = { DRAFT: "info", IN_APPROVAL: "warning", APPROVED: "success", RETURNED: "danger", SUPERSEDED: "neutral" };
export const ACTION_LABEL = { REQUESTED: "Asked for approval", WITHDRAWN: "Took the request back", RETURNED: "Returned for changes", APPROVED: "Approved", ISSUED: "Proposal written" } as const;

export function useEstimate(id: string) {
  return useQuery<Estimate>({ queryKey: ["bid-estimates", id], queryFn: () => fetchJson(`/api/bid-estimates/${id}`), retry: retryServerErrors });
}
export function useProjectEstimates(projectId: string) {
  return useQuery<ProjectEstimateList | null>({ queryKey: ["bid-estimates", "project", projectId], queryFn: () => fetchJson(`/api/bid-projects/${projectId}/estimates`), retry: retryServerErrors });
}

/** One estimating write. Everything that could have changed is read again before it counts as done. */
export function useEstimateAction<I, O = unknown>(url: string | ((i: I) => string), method: "POST" | "PUT" | "PATCH" | "DELETE", success: string | ((o: O) => string) | null) {
  const qc = useQueryClient();
  const [sendOnce] = useState(() => createSendOnce());
  return useMutation({
    mutationFn: (input: I) => sendOnce<O>(typeof url === "function" ? url(input) : url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }, fetchJson),
    onSuccess: async (o: O) => {
      const message = typeof success === "function" ? success(o) : success;
      if (message) toast.success(message, { id: message });
      await Promise.all([qc.invalidateQueries({ queryKey: ["bid-estimates"] }), qc.invalidateQueries({ queryKey: ["bid-projects"] })]);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
