import type { AssistantRunSource, AssistantRunStage } from "@/entities/assistant-run/model/types";

export const ASSISTANT_KEY = "main";

export const ASSISTANT_RUN_SOURCE: Record<AssistantRunSource, AssistantRunSource> = {
  voice: "voice",
  text: "text",
};

export const ASSISTANT_RUN_STAGE: Record<AssistantRunStage, AssistantRunStage> = {
  stt: "stt",
  validation: "validation",
  routing: "routing",
  proposing: "proposing",
  saving: "saving",
  done: "done",
};
