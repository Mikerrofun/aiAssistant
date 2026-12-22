import { ConfigError } from "./errors";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new ConfigError(`Не задана переменная окружения ${name}`);
  }
  return value;
}

function optionalNumber(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getDatabaseUrl(): string {
  const value = requireEnv("DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//.test(value) || value.includes("[YOUR-PASSWORD]")) {
    throw new ConfigError("DATABASE_URL не является корректной строкой подключения Supabase");
  }
  return value;
}

export function getServerConfig() {
  const origins = (process.env.APP_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: optionalNumber("PORT", 4000),
    appOrigins: origins,
  };
}

export type SttConfig = {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  language: string;
  timeoutMs: number;
};

export function getSttConfig(): SttConfig {
  return {
    baseUrl: requireEnv("STT_BASE_URL").replace(/\/+$/, ""),
    apiKey: process.env.STT_API_KEY?.trim() || null,
    model: process.env.STT_MODEL?.trim() || "whisper-large-v3",
    language: process.env.STT_LANGUAGE?.trim() || "ru",
    timeoutMs: optionalNumber("STT_TIMEOUT_MS", 60_000),
  };
}

export type LlmConfig = {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  temperature: number;
  timeoutMs: number;
  maxRepairAttempts: number;
  maxEdits: number;
  maxEditLength: number;
  jsonMode: string | null;
};

export function getLlmConfig(): LlmConfig {
  const jsonMode = process.env.LLM_JSON_MODE?.trim();
  return {
    baseUrl: requireEnv("LLM_BASE_URL").replace(/\/+$/, ""),
    apiKey: process.env.LLM_API_KEY?.trim() || null,
    model: requireEnv("LLM_MODEL"),
    temperature: optionalNumber("LLM_TEMPERATURE", 0),
    timeoutMs: optionalNumber("LLM_TIMEOUT_MS", 30_000),
    maxRepairAttempts: Math.max(1, Math.floor(optionalNumber("LLM_MAX_REPAIR_ATTEMPTS", 3))),
    maxEdits: Math.max(1, Math.floor(optionalNumber("LLM_MAX_EDITS", 200))),
    maxEditLength: Math.max(1, Math.floor(optionalNumber("LLM_MAX_EDIT_LENGTH", 2000))),
    jsonMode: jsonMode === "" || jsonMode === "none" ? null : jsonMode || "json_object",
  };
}
