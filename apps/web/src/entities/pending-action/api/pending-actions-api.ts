import { apiRequest } from "@/shared/api/http";
import type {
  ConfirmPendingActionResponse,
  PatchPendingActionInput,
  PendingAction,
  PendingActionStatus,
} from "../model/types";

export async function fetchPendingActionsApi(params?: {
  status?: PendingActionStatus;
  runId?: string;
  includeExpired?: boolean;
}): Promise<PendingAction[]> {
  const search = new URLSearchParams();
  if (params?.status) search.set("status", params.status);
  if (params?.runId) search.set("runId", params.runId);
  if (params?.includeExpired) search.set("includeExpired", "true");
  const qs = search.toString();
  const data = await apiRequest<{ pendingActions: PendingAction[] }>(
    `/api/pending-actions${qs ? `?${qs}` : ""}`,
  );
  return data.pendingActions;
}

export async function patchPendingActionApi(
  id: string,
  patch: PatchPendingActionInput,
): Promise<PendingAction> {
  const data = await apiRequest<{ pendingAction: PendingAction }>(
    `/api/pending-actions/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
  return data.pendingAction;
}

export async function confirmPendingActionApi(id: string): Promise<ConfirmPendingActionResponse> {
  return apiRequest<ConfirmPendingActionResponse>(
    `/api/pending-actions/${encodeURIComponent(id)}/confirm`,
    { method: "POST" },
  );
}

export async function cancelPendingActionApi(id: string): Promise<PendingAction> {
  const data = await apiRequest<{ pendingAction: PendingAction }>(
    `/api/pending-actions/${encodeURIComponent(id)}/cancel`,
    { method: "POST" },
  );
  return data.pendingAction;
}
