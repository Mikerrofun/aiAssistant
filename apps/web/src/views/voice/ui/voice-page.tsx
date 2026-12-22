"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import {
  ApiError,
  VoiceRecorder,
  submitTextInput,
  submitVoiceRecording,
  useVoiceRecorder,
  type VoiceRecordingResult,
} from "@/features/voice-recording";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Textarea } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

const MAX_TEXT_LENGTH = 10_000;

type InputMode = "voice" | "text";
type BusyStage = "idle" | "uploading" | "processing";

export function VoicePage() {
  const router = useRouter();
  const [mode, setMode] = useState<InputMode>("voice");
  const [busyStage, setBusyStage] = useState<BusyStage>("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");
  const [textError, setTextError] = useState<string | null>(null);
  const [textSubmitting, setTextSubmitting] = useState(false);
  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const handleRecording = useCallback(
    async (result: VoiceRecordingResult) => {
      setVoiceError(null);
      setBusyStage("uploading");
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
      stageTimerRef.current = window.setTimeout(() => {
        setBusyStage("processing");
      }, 2000);

      try {
        const run = await submitVoiceRecording(result.blob, result.durationMs);
        router.push(`/voice/review?runId=${encodeURIComponent(run.id)}`);
      } catch (caught) {
        setBusyStage("idle");
        setVoiceError(
          caught instanceof ApiError
            ? caught.message
            : "Не удалось обработать запись. Попробуйте ещё раз.",
        );
      } finally {
        if (stageTimerRef.current !== null) {
          window.clearTimeout(stageTimerRef.current);
          stageTimerRef.current = null;
        }
      }
    },
    [router],
  );

  const recorder = useVoiceRecorder({
    onAutoStop: (result) => {
      void handleRecording(result);
    },
  });

  const handleStop = async () => {
    const result = await recorder.stop();
    if (result) {
      void handleRecording(result);
    }
  };

  const handleCancel = () => {
    recorder.cancel();
    setVoiceError(null);
  };

  const handleModeChange = (next: string) => {
    if (busyStage !== "idle") return;
    const nextMode: InputMode = next === "text" ? "text" : "voice";
    if (nextMode === "text" && recorder.status !== "idle") {
      recorder.cancel();
    }
    setVoiceError(null);
    setTextError(null);
    setMode(nextMode);
  };

  const handleTextSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = textValue.trim();
    if (!trimmed) {
      setTextError("Введите текст");
      return;
    }
    if (trimmed.length > MAX_TEXT_LENGTH) {
      setTextError("Слишком длинная запись");
      return;
    }
    if (textSubmitting) return;

    setTextError(null);
    setTextSubmitting(true);
    try {
      const run = await submitTextInput(textValue);
      router.push(`/voice/review?runId=${encodeURIComponent(run.id)}`);
    } catch (caught) {
      setTextError(
        caught instanceof ApiError
          ? caught.message
          : "Не удалось обработать текст. Попробуйте ещё раз.",
      );
    } finally {
      setTextSubmitting(false);
    }
  };

  const isBusy = busyStage !== "idle";
  const textTooLong = textValue.trim().length > MAX_TEXT_LENGTH;
  const textSubmitDisabled = textSubmitting || !textValue.trim() || textTooLong;

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Голосовой ввод"
        description="Надиктуйте голосом или отправьте текст — покажем итоговый транскрипт."
      />

      <SegmentedTabs
        ariaLabel="Способ ввода"
        items={[
          { value: "voice", label: "Голос" },
          { value: "text", label: "Текст" },
        ]}
        value={mode}
        onChange={handleModeChange}
      />

      {isBusy ? (
        <Card className="flex flex-col items-center rounded-[28px] px-5 py-10 text-center">
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground"
          >
            <Loader2 className="size-5 animate-spin" />
          </span>
          <p
            role="status"
            aria-live="polite"
            className="mt-4 font-display text-[17px] font-bold tracking-tight text-foreground"
          >
            {busyStage === "uploading" ? "Распознаём…" : "Обрабатываем…"}
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            Обычно это занимает несколько секунд.
          </p>
        </Card>
      ) : mode === "voice" ? (
        <VoiceRecorder
          status={recorder.status}
          seconds={recorder.seconds}
          error={voiceError ?? recorder.error}
          onStart={() => void recorder.start()}
          onTogglePause={recorder.togglePause}
          onStop={() => void handleStop()}
          onCancel={handleCancel}
        />
      ) : (
        <form onSubmit={(event) => void handleTextSubmit(event)} className="space-y-3">
          <Card className="space-y-3 rounded-[24px] p-4">
            <Field
              label="Текст для обработки"
              htmlFor="voice-text-input"
              error={textError ?? undefined}
            >
              <Textarea
                id="voice-text-input"
                value={textValue}
                onChange={(event) => {
                  setTextValue(event.target.value);
                  if (textError) setTextError(null);
                }}
                placeholder="Вставьте или напишите текст, который нужно привести в порядок"
                maxLength={MAX_TEXT_LENGTH}
                rows={7}
                invalid={Boolean(textError) || textTooLong}
                disabled={textSubmitting}
              />
            </Field>
            <div className="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>Тот же пайплайн очистки, что и для голоса.</span>
              <span className={textTooLong ? "font-medium text-destructive" : undefined}>
                {textValue.length} / {MAX_TEXT_LENGTH.toLocaleString("ru-RU")}
              </span>
            </div>
          </Card>

          <Button type="submit" size="lg" className="w-full" disabled={textSubmitDisabled}>
            {textSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="size-4" aria-hidden="true" />
            )}
            {textSubmitting ? "Обрабатываем…" : "Обработать текст"}
          </Button>
        </form>
      )}

      <InfoNote>
        Запись длится до 5 минут, текст — до 10 000 символов. После обработки откроется итоговый
        транскрипт и история.
      </InfoNote>
    </div>
  );
}
