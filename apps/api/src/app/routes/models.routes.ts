import type { FastifyInstance } from "fastify";
import { getPublicModelSettings } from "@/features/assistant/models/registry";

export function registerModelsRoutes(app: FastifyInstance): void {
  app.get("/api/assistant/models", async (_request, reply) => {
    return reply.send(getPublicModelSettings());
  });
}
