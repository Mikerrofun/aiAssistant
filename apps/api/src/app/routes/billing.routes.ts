import type { FastifyInstance } from "fastify";
import { assistantRunsRepository } from "@/entities/assistant-run/api/assistant-runs.repository";
import { billingRepository } from "@/entities/billing/api/billing.repository";
import type { BillingSnapshotResponse } from "@/entities/billing/model/types";
import { getMainAssistantOrThrow } from "@/features/assistant/assistant-run/model/process-run";
import { AppError } from "@/shared/lib/errors";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function parseLimit(raw?: string): number {
  if (raw === undefined) return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new AppError("invalid_limit", 400, "Некорректный лимит");
  }
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

export function registerBillingRoutes(app: FastifyInstance): void {
  app.get("/api/billing", async (request, reply) => {
    const query = request.query as { limit?: string } | undefined;
    const limit = parseLimit(query?.limit);
    const assistant = await getMainAssistantOrThrow();

    try {
      const [{ balanceUsd }, operations] = await Promise.all([
        billingRepository.getPrimaryUserBalance(),
        assistantRunsRepository.listBillingOperations(assistant.id, limit),
      ]);

      const payload: BillingSnapshotResponse = {
        balanceUsd,
        operations,
      };
      return reply.send(payload);
    } catch {
      throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
    }
  });
}
