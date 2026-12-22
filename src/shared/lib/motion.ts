import type { CSSProperties } from "react";

export function revealDelay(index: number, stepMs = 45, maxSteps = 8): CSSProperties {
  return { "--reveal-delay": `${Math.min(index, maxSteps) * stepMs}ms` } as CSSProperties;
}
