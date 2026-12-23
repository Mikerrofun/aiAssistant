import { and, eq } from "drizzle-orm";
import { assistantContextRepository } from "@/entities/assistant-context/api/assistant-context.repository";
import { CONTEXT_WINDOW_LIMIT } from "@/entities/assistant-context/model/window";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import { getDb } from "@/shared/db/client";
import { assistantRuns } from "@/shared/db/schema";
import { withDbRetry } from "@/shared/lib/retry";
import { ASSISTANT_RUN_STAGE } from "./config";
import type {
  FinalizeAssistantRunInput,
  PersistAssistantRunResult,
  PersistSpeechToTextInput,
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

export async function finalizeAssistantRun(
  input: FinalizeAssistantRunInput,
): Promise<PersistAssistantRunResult> {
  return withDbRetry(() =>
    getDb().transaction(async (tx) => {
      const [updated] = await tx
        .update(assistantRuns)
        .set({
          status: "DONE",
          stage: ASSISTANT_RUN_STAGE.done,
          error: null,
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

      await assistantContextRepository.insertInContext(tx, {
        assistantId: input.assistantId,
        runId: input.runId,
        text: input.textAfter,
      });

      const keepIds = await assistantContextRepository.listWindowIds(tx, input.assistantId, CONTEXT_WINDOW_LIMIT);
      await assistantContextRepository.archiveOutsideWindow(tx, input.assistantId, keepIds);

      return { createdAt };
    }),
  );
}
