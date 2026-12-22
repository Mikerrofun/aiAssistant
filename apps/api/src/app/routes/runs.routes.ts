import type { FastifyInstance } from "fastify";
import { getDoneRun, listDoneRuns } from "@/features/assistant/voice-input/model/transcript-history";
import { AppError } from "@/shared/lib/errors";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export function registerRunsRoutes(app: FastifyInstance): void {
  app.get("/api/assistant/runs", async (request, reply) => {
    const query = request.query as { limit?: string } | undefined;
    let limit = DEFAULT_LIMIT;

    if (query?.limit !== undefined) {
      const parsed = Number(query.limit);
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new AppError("invalid_limit", 400, "Некорректный лимит");
      }
      limit = Math.min(Math.floor(parsed), MAX_LIMIT);
    }

    const runs = await listDoneRuns(limit);
    return reply.send({ runs });
  });

  app.get("/api/assistant/runs/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const run = await getDoneRun(params.id);
    return reply.send({ run });
  });
}
