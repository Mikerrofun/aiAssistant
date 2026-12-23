import { runAssistantRun } from "../assistant-run";
import { validateTextInputOrThrow } from "./model/accept-text-input";
import type { AcceptedRun, TextInputRequest, VoiceInputRequest } from "./model/types";

export async function acceptVoiceInput(input: VoiceInputRequest): Promise<AcceptedRun> {
  const result = await runAssistantRun({ source: "voice", input });
  return { id: result.id, text: result.text, createdAt: result.createdAt };
}

export async function acceptTextInput(input: TextInputRequest): Promise<AcceptedRun> {
  const text = validateTextInputOrThrow(input.text);
  const result = await runAssistantRun({ source: "text", input: { text, deps: input.deps } });
  return { id: result.id, text: result.text, createdAt: result.createdAt };
}

export { runValidationRun } from "./validation-run";
export { runVoiceRun } from "./voice-run";
export type { AcceptedRun, TextInputRequest, VoiceInputRequest } from "./model/types";
