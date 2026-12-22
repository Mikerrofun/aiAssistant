import { createHash } from "node:crypto";

export function hashTranscript(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
