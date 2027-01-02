import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { MAX_AUDIO_BYTES } from "@/features/assistant/voice-input/model/config";
import { getServerConfig } from "@/shared/lib/env";
import { extractErrorMeta, recordError } from "@/shared/lib/error-logger";
import { AppError } from "@/shared/lib/errors";
import { registerBillingRoutes } from "./routes/billing.routes";
import { registerModelsRoutes } from "./routes/models.routes";
import { registerPendingActionsRoutes } from "./routes/pending-actions.routes";
import { registerProjectNotesRoutes } from "./routes/project-notes.routes";
import { registerProjectsRoutes } from "./routes/projects.routes";
import { registerRemindersRoutes } from "./routes/reminders.routes";
import { registerRunsRoutes } from "./routes/runs.routes";
import { registerSettingsRoutes } from "./routes/settings.routes";
import { registerTasksRoutes } from "./routes/tasks.routes";
import { registerTextRoutes } from "./routes/text.routes";
import { registerUserSettingsRoutes } from "./routes/user-settings.routes";
import { registerVoiceRoutes } from "./routes/voice.routes";

export async function createApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL?.trim() || "info" } });
  const { appOrigins } = getServerConfig();

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || appOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ["GET", "POST", "PATCH"],
  });

  await app.register(multipart, {
    limits: {
      fileSize: MAX_AUDIO_BYTES,
      files: 1,
    },
  });

  app.setErrorHandler((error, request, reply) => {
    const routeStage = `${request.method} ${request.routeOptions?.url ?? request.url}`;

    if (error instanceof AppError) {
      recordError({
        source: "http",
        stage: routeStage,
        code: error.code,
        message: error.message,
        severity: error.statusCode >= 500 ? "error" : "warn",
        details: {
          statusCode: error.statusCode,
          method: request.method,
          url: request.url,
        },
      });
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }

    const code = (error as { code?: string }).code ?? "";
    if (
      code === "FST_REQ_FILE_TOO_LARGE" ||
      code === "FST_FILES_LIMIT" ||
      code === "FST_PARTS_LIMIT"
    ) {
      recordError({
        source: "http",
        stage: routeStage,
        code: "invalid_audio",
        message: error instanceof Error ? error.message : code,
        severity: "warn",
        details: {
          fastifyCode: code,
          method: request.method,
          url: request.url,
        },
      });
      return reply.status(400).send({
        error: { code: "invalid_audio", message: "Слишком длинная запись" },
      });
    }

    const statusCode = (error as { statusCode?: number }).statusCode;
    if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) {
      const meta = extractErrorMeta(error);
      recordError({
        source: "http",
        stage: routeStage,
        code: "invalid_request",
        message: meta.message,
        severity: "warn",
        details: {
          ...meta.details,
          statusCode,
          method: request.method,
          url: request.url,
        },
      });
      return reply.status(400).send({
        error: { code: "invalid_request", message: "Некорректный запрос" },
      });
    }

    const meta = extractErrorMeta(error);
    recordError({
      source: "http",
      stage: routeStage,
      code: meta.code || "internal_error",
      message: meta.message,
      severity: "error",
      details: {
        ...meta.details,
        method: request.method,
        url: request.url,
      },
    });
    app.log.error({ errorName: error instanceof Error ? error.name : "unknown" }, "unhandled request error");
    return reply.status(500).send({
      error: { code: "internal_error", message: "Сервис временно недоступен" },
    });
  });

  app.get("/health", async () => ({ ok: true }));

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({
      error: { code: "not_found", message: "Не найдено" },
    });
  });

  registerVoiceRoutes(app);
  registerTextRoutes(app);
  registerRunsRoutes(app);
  registerBillingRoutes(app);
  registerModelsRoutes(app);
  registerSettingsRoutes(app);
  registerUserSettingsRoutes(app);
  registerProjectsRoutes(app);
  registerProjectNotesRoutes(app);
  registerTasksRoutes(app);
  registerRemindersRoutes(app);
  registerPendingActionsRoutes(app);

  return app;
}
