import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { userSettingsRepository } from "@/entities/user-settings/api/user-settings.repository";
import { parseValidTime } from "@/features/assistant/command-run";
import { AppError } from "@/shared/lib/errors";

const updateUserSettingsSchema = z.object({
  dailySummaryEnabled: z.boolean().optional(),
  dailySummaryTime: z.string().trim().optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  notificationsEnabled: z.boolean().optional(),
});

export function registerUserSettingsRoutes(app: FastifyInstance): void {
  app.get("/api/user/settings", async (_request, reply) => {
    const settings = await userSettingsRepository.getForPrimaryUser();
    return reply.send(settings);
  });

  app.patch("/api/user/settings", async (request, reply) => {
    const parsed = updateUserSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_settings",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные настройки пользователя",
      );
    }

    let dailySummaryTime: string | undefined;
    if (parsed.data.dailySummaryTime !== undefined) {
      const normalized = parseValidTime(parsed.data.dailySummaryTime);
      if (!normalized) {
        throw new AppError(
          "invalid_time",
          400,
          "Некорректное время утренней сводки (ожидается HH:mm)",
        );
      }
      dailySummaryTime = normalized;
    }

    const updated = await userSettingsRepository.updateForPrimaryUser({
      ...parsed.data,
      dailySummaryTime,
    });

    return reply.send(updated);
  });
}
