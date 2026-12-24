import { getApiBaseUrl } from "@/shared/api/base-url";
import {
  CONTEXT_TTL_OPTIONS,
  DEFAULT_CONTEXT_TTL_MINUTES,
  type ContextTtlMinutes,
} from "../model/types";

export type AssistantSettings = {
  contextTtlMinutes: ContextTtlMinutes;
};

const VALID_VALUES = new Set<number>([0, ...CONTEXT_TTL_OPTIONS.map((option) => option.value)]);

function normalizeContextTtlMinutes(value: unknown): ContextTtlMinutes {
  if (typeof value === "number" && VALID_VALUES.has(value)) {
    return value as ContextTtlMinutes;
  }
  return DEFAULT_CONTEXT_TTL_MINUTES;
}

export async function fetchAssistantSettings(): Promise<AssistantSettings> {
  const response = await fetch(`${getApiBaseUrl()}/api/assistant/settings`, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error("assistant_settings_unavailable");
  }

  const body = (await response.json()) as { contextTtlMinutes?: unknown };
  return {
    contextTtlMinutes: normalizeContextTtlMinutes(body.contextTtlMinutes),
  };
}

export async function updateAssistantContextTtl(
  contextTtlMinutes: ContextTtlMinutes,
): Promise<AssistantSettings> {
  const response = await fetch(`${getApiBaseUrl()}/api/assistant/settings`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ contextTtlMinutes }),
  });

  if (!response.ok) {
    throw new Error("assistant_settings_update_failed");
  }

  const body = (await response.json()) as { contextTtlMinutes?: unknown };
  return {
    contextTtlMinutes: normalizeContextTtlMinutes(body.contextTtlMinutes),
  };
}
