"use client";

import { memo } from "react";
import { cn } from "@/shared/lib/cn";
import { buildWaveformBars } from "../lib/waveform";
import type { WaveformTone } from "../model/types";

const TONE_CLASS: Record<WaveformTone, string> = {
  success: "bg-success",
  primary: "bg-primary",
  muted: "bg-border-strong",
};

export const Waveform = memo(function Waveform({
  active = true,
  tone = "success",
  className,
  maxHeight = 44,
}: {
  active?: boolean;
  tone?: WaveformTone;
  className?: string;
  maxHeight?: number;
}) {
  const bars = buildWaveformBars(maxHeight);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center gap-[3px] transition-opacity duration-300",
        !active && "opacity-70",
        className,
      )}
    >
      {bars.map((bar, index) => (
        <span
          key={index}
          className={cn(
            "w-[3px] rounded-full transition-colors duration-300",
            TONE_CLASS[tone],
            active && "wave-bar",
          )}
          style={bar}
        />
      ))}
    </div>
  );
});
