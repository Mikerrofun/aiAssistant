import { and, eq } from "drizzle-orm";
import { assistantContextRepository } from "@/entities/assistant-context/api/assistant-context.repository";
import { CONTEXT_WINDOW_LIMIT } from "@/entities/assistant-context/model/window";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import { billingRepository } from "@/entities/billing/api/billing.repository";
import { pendingActionsRepository } from "@/entities/pending-action/api/pending-actions.repository";
import { getDb } from "@/shared/db/client";
import { assistantRuns } from "@/shared/db/schema";
import { withDbRetry } from "@/shared/lib/retry";
import { ASSISTANT_RUN_STAGE } from "./config";
import type {
  FinalizeAssistantRunInput,
  PersistAssistantRunResult,
  PersistSpeechToTextInput,
  PersistStageProgressInput,
  PersistValidationResultInput,
} from "./types";

export async function persistSpeechToTextResult(
  runId: string,
  input: PersistSpeechToTextInput,
): Promise<void> {
  await withDbRetry(() => assistantRunsRepository.updateAfterSpeechToText(runId, input));
}

export async function persistValidationResult(
  runId: string,
  input: PersistValidationResultInput,
): Promise<void> {
  await withDbRetry(() => assistantRunsRepository.updateAfterValidation(runId, input));
}

export async function persistStageProgress(
  runId: string,
  input: PersistStageProgressInput,
): Promise<void> {
  await withDbRetry(() => assistantRunsRepository.updateStageAndCosts(runId, input));
}

export async function finalizeAssistantRun(
  input: FinalizeAssistantRunInput,
): Promise<PersistAssistantRunResult> {
  // Pending action, assistant_runs DONE transition, and dialog context entries
  // commit atomically; lookup-before-insert and ON CONFLICT DO NOTHING keep
  // retries under withDbRetry idempotent.
  return withDbRetry(() =>
    getDb().transaction(async (tx) => {
      const [updated] = await tx
        .update(assistantRuns)
        .set({
          status: "DONE",
          stage: ASSISTANT_RUN_STAGE.done,
          error: null,
          costs: input.costs,
          pipelineStats: input.pipelineStats,
        })
        .where(and(eq(assistantRuns.id, input.runId), eq(assistantRuns.status, "PROCESSING")))
        .returning({ createdAt: assistantRuns.createdAt });

      let createdAt = updated?.createdAt;
      if (!createdAt) {
        const [existing] = await tx
          .select({ createdAt: assistantRuns.createdAt, status: assistantRuns.status })
          .from(assistantRuns)
          .where(eq(assistantRuns.id, input.runId))
          .limit(1);
        if (!existing || existing.status !== "DONE") {
          throw new Error("run_not_processing");
        }
        createdAt = existing.createdAt;
      }

      await billingRepository.chargeRunCostDelta(tx, input.runId, input.costs);

      let pendingActionId: string | null = null;
      if (input.proposal) {
        const existingPending = await pendingActionsRepository.findByRunId(tx, input.runId);
        if (existingPending) {
          pendingActionId = existingPending.id;
        } else {
          const created = await pendingActionsRepository.create(tx, {
            assistantId: input.assistantId,
            runId: input.runId,
            actionType: input.proposal.actionType,
            status: input.proposal.status,
            payload: input.proposal.payload,
            candidates: input.proposal.candidates,
            clarificationQuestion: input.proposal.clarificationQuestion,
            expiresAt: input.proposal.expiresAt,
          });
          pendingActionId = created.id;
        }
      }

      await assistantContextRepository.insertInContext(tx, {
        assistantId: input.assistantId,
        runId: input.runId,
        role: "USER",
        text: input.textAfter,
        pendingActionId,
        metadata: input.userContextMetadata ?? {
          intent: input.intent,
          projectId: input.projectId,
        },
      });

      if (input.proposal && pendingActionId) {
        await assistantContextRepository.insertInContext(tx, {
          assistantId: input.assistantId,
          runId: input.runId,
          role: "ASSISTANT",
          text: input.proposal.assistantSummary,
          pendingActionId,
          metadata: input.assistantContextMetadata ?? {
            intent: input.intent,
            actionType: input.proposal.actionType,
            status: input.proposal.status,
            projectId: input.projectId,
          },
        });
      }

      const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
      await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

      return { createdAt, pendingActionId };
    }),
  );
}
