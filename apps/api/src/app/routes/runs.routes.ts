import type { FastifyInstance } from "fastify";
import {
  getRunHistoryById,
  listDoneRuns,
  listRunHistory,
} from "@/features/assistant/voice-input/model/transcript-history";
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

export function registerRunsRoutes(app: FastifyInstance): void {
  app.get("/api/assistant/runs", async (request, reply) => {
    const query = request.query as { limit?: string } | undefined;
    const runs = await listDoneRuns(parseLimit(query?.limit));
    return reply.send({ runs });
  });

  app.get("/api/assistant/runs/history", async (request, reply) => {
    const query = request.query as { limit?: string } | undefined;
    const runs = await listRunHistory(parseLimit(query?.limit));
    return reply.send({ runs });
  });

  app.get("/api/assistant/runs/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const run = await getRunHistoryById(params.id);
    return reply.send({ run });
  });
}
