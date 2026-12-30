export function extractJsonObject(rawContent: string): unknown {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    throw new Error("empty_json_response");
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    // Models occasionally wrap JSON in markdown fences despite json_object mode.
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*\r?\n?([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Fall through to outermost object extraction.
    }
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }

  throw new Error("invalid_json_response");
}
