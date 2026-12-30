import type { AssistantCostBreakdown } from "@/features/assistant/models/types";
import type {
  AssistantRunSource,
  AssistantRunStage,
  RunStatus,
} from "@/entities/assistant-run/model/types";

export type BillingOperationRow = {
  id: string;
  source: AssistantRunSource | null;
  stage: AssistantRunStage | null;
  status: RunStatus;
  text: string | null;
  error: string | null;
  costs: AssistantCostBreakdown;
  totalCostUsd: number;
  billedCostUsd: number;
  createdAt: Date;
};

export type BillingSnapshotResponse = {
  balanceUsd: number;
  operations: BillingOperationRow[];
};
