import { AppError } from "@/shared/lib/errors";
import { validateTextInput } from "./input-validation";

export function validateTextInputOrThrow(raw: unknown): string {
  const validation = validateTextInput(raw);
  if (!validation.ok) {
    throw new AppError(validation.code, 400, validation.message);
  }
  return validation.value;
}
