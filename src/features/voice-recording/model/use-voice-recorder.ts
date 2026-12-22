"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RecorderStatus, VoiceRecordingResult } from "./types";

const MAX_DURATION_MS = 5 * 60 * 1000;

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/webm",
];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  if (typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate));
}

function microphoneErrorMessage(error: unknown): string {
  const name = typeof error === "object" && error !== null ? (error as { name?: string }).name : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return "Нет доступа к микрофону. Разрешите доступ в настройках браузера и попробуйте снова.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Микрофон не найден. Подключите устройство и попробуйте снова.";
  }
  return "Не удалось получить доступ к микрофону. Попробуйте ещё раз.";
}

export function useVoiceRecorder(options?: {
  onAutoStop?: (result: VoiceRecordingResult) => void;
  maxDurationMs?: number;
}) {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const statusRef = useRef<RecorderStatus>("idle");
  const maxDurationRef = useRef(options?.maxDurationMs ?? MAX_DURATION_MS);
  const onAutoStopRef = useRef(options?.onAutoStop);
  onAutoStopRef.current = options?.onAutoStop;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedRef = useRef(0);
  const stoppingRef = useRef(false);
  const autoStoppedRef = useRef(false);
  const stopResolveRef = useRef<((result: VoiceRecordingResult | null) => void) | null>(null);

  const applyStatus = useCallback((next: RecorderStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const currentElapsedMs = useCallback(() => {
    const running = startedAtRef.current !== null ? Date.now() - startedAtRef.current : 0;
    return Math.min(accumulatedRef.current + running, maxDurationRef.current);
  }, []);

  const completeStop = useCallback(() => {
    const recorder = recorderRef.current;
    const durationMs = Math.min(Math.round(currentElapsedMs()), maxDurationRef.current);
    const blob = new Blob(chunksRef.current, {
      type: recorder?.mimeType || "audio/webm",
    });

    chunksRef.current = [];
    recorderRef.current = null;
    stoppingRef.current = false;
    startedAtRef.current = null;
    accumulatedRef.current = 0;
    releaseStream();
    setSeconds(0);
    applyStatus("idle");

    const result: VoiceRecordingResult = {
      blob,
      durationMs,
      mimeType: blob.type || "audio/webm",
    };

    const resolve = stopResolveRef.current;
    stopResolveRef.current = null;

    if (autoStoppedRef.current) {
      autoStoppedRef.current = false;
      resolve?.(result);
      onAutoStopRef.current?.(result);
      return;
    }

    resolve?.(result);
  }, [applyStatus, currentElapsedMs, releaseStream]);

  const stopInternal = useCallback(
    (auto: boolean): Promise<VoiceRecordingResult | null> => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state === "inactive" || stoppingRef.current) {
        return Promise.resolve(null);
      }

      stoppingRef.current = true;
      autoStoppedRef.current = auto;

      if (statusRef.current === "recording" && startedAtRef.current !== null) {
        accumulatedRef.current = Math.min(
          accumulatedRef.current + (Date.now() - startedAtRef.current),
          maxDurationRef.current,
        );
      }
      startedAtRef.current = null;
      applyStatus("stopping");

      return new Promise<VoiceRecordingResult | null>((resolve) => {
        stopResolveRef.current = resolve;
        try {
          recorder.stop();
        } catch {
          stoppingRef.current = false;
          autoStoppedRef.current = false;
          stopResolveRef.current = null;
          completeStop();
          resolve(null);
        }
      });
    },
    [applyStatus, completeStop],
  );

  useEffect(() => {
    if (status !== "recording" && status !== "paused") return;

    const tick = () => {
      const elapsed = currentElapsedMs();
      const nextSeconds = Math.min(
        Math.floor(elapsed / 1000),
        Math.floor(maxDurationRef.current / 1000),
      );
      setSeconds((current) => (current === nextSeconds ? current : nextSeconds));

      if (elapsed >= maxDurationRef.current && statusRef.current === "recording") {
        void stopInternal(true);
      }
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [status, currentElapsedMs, stopInternal]);

  const start = useCallback(async () => {
    if (statusRef.current !== "idle") return;
    setError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Запись с микрофона недоступна в этом браузере.");
      return;
    }

    applyStatus("requesting");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (caught) {
      setError(microphoneErrorMessage(caught));
      applyStatus("idle");
      return;
    }

    streamRef.current = stream;

    try {
      const mimeType = pickMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };
      recorder.onerror = () => {
        setError("Не удалось записать аудио. Попробуйте ещё раз.");
        completeStop();
      };
      recorder.onstop = () => completeStop();

      recorder.start(250);
      accumulatedRef.current = 0;
      startedAtRef.current = Date.now();
      setSeconds(0);
      applyStatus("recording");
    } catch {
      recorderRef.current = null;
      releaseStream();
      setError("Не удалось начать запись. Попробуйте ещё раз.");
      applyStatus("idle");
    }
  }, [applyStatus, completeStop, releaseStream]);

  const togglePause = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;

    if (statusRef.current === "recording") {
      if (startedAtRef.current !== null) {
        accumulatedRef.current = Math.min(
          accumulatedRef.current + (Date.now() - startedAtRef.current),
          maxDurationRef.current,
        );
      }
      startedAtRef.current = null;
      try {
        recorder.pause();
        applyStatus("paused");
      } catch {
        startedAtRef.current = Date.now();
      }
      return;
    }

    if (statusRef.current === "paused") {
      try {
        recorder.resume();
        startedAtRef.current = Date.now();
        applyStatus("recording");
      } catch {
        // Some browsers reject resume while the recorder is stopping.
      }
    }
  }, [applyStatus]);

  const stop = useCallback(async (): Promise<VoiceRecordingResult | null> => {
    return stopInternal(false);
  }, [stopInternal]);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // Ignore stop errors during cancellation.
      }
    }

    recorderRef.current = null;
    chunksRef.current = [];
    stoppingRef.current = false;
    autoStoppedRef.current = false;
    startedAtRef.current = null;
    accumulatedRef.current = 0;
    stopResolveRef.current?.(null);
    stopResolveRef.current = null;
    releaseStream();
    setSeconds(0);
    setError(null);
    applyStatus("idle");
  }, [applyStatus, releaseStream]);

  useEffect(() => {
    return () => {
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // Ignore stop errors on unmount.
        }
      }
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  return {
    status,
    seconds,
    error,
    isPaused: status === "paused",
    start,
    togglePause,
    stop,
    cancel,
  };
}
