import type { FastifyInstance } from "fastify";
import { enqueueTextInput } from "@/features/assistant/voice-input";

export function registerTextRoutes(app: FastifyInstance): void {
  app.post("/api/assistant/text-inputs", async (request, reply) => {
    const body = request.body as { text?: unknown } | null;
    const result = await enqueueTextInput({ text: body?.text });
    return reply.code(202).send(result);
  });
}
