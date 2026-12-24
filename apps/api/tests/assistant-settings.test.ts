import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/lib/errors";

const h = vi.hoisted(() => ({
  getByKey: vi.fn(),
  updateContextTtl: vi.fn(),
}));

vi.mock("@/entities/assistant/api/assistants.repository", () => ({
  assistantsRepository: {
    getByKey: h.getByKey,
    updateContextTtl: h.updateContextTtl,
  },
}));

import { registerSettingsRoutes } from "@/app/routes/settings.routes";

function makeAssistant(contextTtlMinutes = 180) {
  const now = new Date("2026-12-24T10:00:00.000Z");
  return {
    id: "assistant-1",
    key: "main",
    name: "AI-ассистент",
    promptVersion: "1",
    tools: [],
    contextTtlMinutes,
    createdAt: now,
    updatedAt: now,
  };
}

function createTestApp() {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    return reply.status(500).send({ error: { code: "internal_error" } });
  });
  registerSettingsRoutes(app);
  return app;
}

describe("assistant settings routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns current contextTtlMinutes on GET", async () => {
    h.getByKey.mockResolvedValue(makeAssistant(180));
    const app = createTestApp();

    const response = await app.inject({ method: "GET", url: "/api/assistant/settings" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ contextTtlMinutes: 180 });
    expect(h.getByKey).toHaveBeenCalledWith("main");
  });

  it("accepts allowed values including 0 (disabled) on PATCH", async () => {
    const app = createTestApp();

    for (const value of [0, 60, 180, 300, 480]) {
      h.updateContextTtl.mockResolvedValue(makeAssistant(value));
      const response = await app.inject({
        method: "PATCH",
        url: "/api/assistant/settings",
        payload: { contextTtlMinutes: value },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ contextTtlMinutes: value });
      expect(h.updateContextTtl).toHaveBeenLastCalledWith("main", value);
    }
  });

  it("rejects invalid TTL values with 400 on PATCH", async () => {
    const app = createTestApp();

    for (const value of [-1, 30, 120, 1000, "180", null]) {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/assistant/settings",
        payload: { contextTtlMinutes: value },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("invalid_settings");
    }

    expect(h.updateContextTtl).not.toHaveBeenCalled();
  });

  it("returns 503 when main assistant is missing", async () => {
    h.getByKey.mockResolvedValue(null);
    const app = createTestApp();

    const response = await app.inject({ method: "GET", url: "/api/assistant/settings" });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("assistant_not_configured");
  });
});
