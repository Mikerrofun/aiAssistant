import type { FastifyInstance } from "fastify";
import { acceptTextInput } from "@/features/assistant/voice-input";

export function registerTextRoutes(app: FastifyInstance): void {
  app.post("/api/assistant/text-inputs", async (request, reply) => {
    const body = request.body as { text?: unknown } | null;
    const result = await acceptTextInput({ text: body?.text });
    return reply.send(result);
  });
}
