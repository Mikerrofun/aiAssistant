import type { FastifyInstance } from "fastify";
import { assistantsRepository } from "@/entities/assistant/api/assistants.repository";
import {
  updateAssistantSettingsSchema,
  type AssistantSettingsResponse,
} from "@/entities/assistant/model/settings";
import { ASSISTANT_KEY } from "@/features/assistant/assistant-run/model/config";
import { getMainAssistantOrThrow } from "@/features/assistant/assistant-run/model/process-run";
import { AppError } from "@/shared/lib/errors";
import { withDbRetry } from "@/shared/lib/retry";

export function registerSettingsRoutes(app: FastifyInstance): void {
  app.get("/api/assistant/settings", async (_request, reply) => {
    const assistant = await getMainAssistantOrThrow();
    const payload: AssistantSettingsResponse = {
      contextTtlMinutes: assistant.contextTtlMinutes,
    };
    return reply.send(payload);
  });

  app.patch("/api/assistant/settings", async (request, reply) => {
    const parsed = updateAssistantSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_settings",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные настройки",
      );
    }

    let updated;
    try {
      updated = await withDbRetry(() =>
        assistantsRepository.updateContextTtl(ASSISTANT_KEY, parsed.data.contextTtlMinutes),
      );
    } catch {
      throw new AppError("service_unavailable", 503, "Сервис временно недоступен");
    }

    if (!updated) {
      throw new AppError("assistant_not_configured", 503, "Сервис временно недоступен");
    }

    const payload: AssistantSettingsResponse = {
      contextTtlMinutes: updated.contextTtlMinutes,
    };
    return reply.send(payload);
  });
}
