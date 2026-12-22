"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RecorderStatus } from "./types";

export function useVoiceRecorder() {
  const [status, setStatus] = useState<RecorderStatus>("recording");
  const [seconds, setSeconds] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const isPaused = status === "paused";

  useEffect(() => {
    if (isPaused) return;

    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }

    const tick = () => {
      const startedAt = startedAtRef.current ?? Date.now();
      const elapsedMs = accumulatedMsRef.current + (Date.now() - startedAt);
      const nextSeconds = Math.floor(elapsedMs / 1000);
      setSeconds((current) => (current === nextSeconds ? current : nextSeconds));
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [isPaused]);

  const togglePause = useCallback(() => {
    const now = Date.now();

    if (status === "recording") {
      accumulatedMsRef.current += now - (startedAtRef.current ?? now);
      setStatus("paused");
      return;
    }

    startedAtRef.current = now;
    setStatus("recording");
  }, [status]);

  return { seconds, status, isPaused, togglePause };
}
