"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Copy,
  FolderPlus,
  Loader2,
  Mic,
  PenLine,
  Plus,
  Send,
  Type,
  X,
} from "lucide-react";
import {
  registerCancelRecordingHandler,
  useAssistantRunStore,
} from "@/entities/assistant-run/model/store";
import {
  RUN_ERROR_LABELS,
  RUN_STAGE_LABELS,
  type AssistantRunHistoryItem,
} from "@/entities/assistant-run/model/types";
import {
  ApiError,
  VoiceRecorder,
  submitTextInput,
  submitVoiceRecording,
  useVoiceRecorder,
  type VoiceRecordingResult,
} from "@/features/voice-recording";
import { formatDateTime } from "@/shared/lib/date";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Textarea } from "@/shared/ui/field";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";

const MAX_TEXT_LENGTH = 10_000;
const subscribeNoop = () => () => {};

type InputMode = "voice" | "text";

const QUICK_ACTIONS = [
  { href: "/tasks/new", label: "Задача", icon: Plus },
  { href: "/projects/new", label: "Проект", icon: FolderPlus },
  { href: "/content", label: "Контент", icon: PenLine },
];

function sourceLabel(source: AssistantRunHistoryItem["source"]): string {
  return source === "text" ? "Текст" : "Голос";
}

function errorLabel(error: string | null): string {
  if (!error) return "Не удалось обработать запись.";
  return RUN_ERROR_LABELS[error] ?? error;
}

export function AgentPage({ initialRunId }: { initialRunId?: string }) {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const runs = useAssistantRunStore((state) => state.runs);
  const addQueuedRun = useAssistantRunStore((state) => state.addQueuedRun);
  const dismissRun = useAssistantRunStore((state) => state.dismissRun);
  const dismissFinishedRuns = useAssistantRunStore((state) => state.dismissFinishedRuns);
  const loadRunById = useAssistantRunStore((state) => state.loadRunById);
  const setRecordingActive = useAssistantRunStore((state) => state.setRecordingActive);
  const requestNavigation = useAssistantRunStore((state) => state.requestNavigation);

  const [mode, setMode] = useState<InputMode>("voice");
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");
  const [textError, setTextError] = useState<string | null>(null);
  const [textSubmitting, setTextSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (initialRunId) {
      void loadRunById(initialRunId);
    }
  }, [initialRunId, loadRunById]);

  const handleRecording = useCallback(
    async (result: VoiceRecordingResult) => {
      setVoiceError(null);
      setUploadingVoice(true);
      try {
        const queued = await submitVoiceRecording(result.blob, result.durationMs);
        addQueuedRun(queued);
      } catch (caught) {
        setVoiceError(
          caught instanceof ApiError
            ? caught.message
            : "Не удалось отправить запись. Попробуйте ещё раз.",
        );
      } finally {
        setUploadingVoice(false);
      }
    },
    [addQueuedRun],
  );

  const recorder = useVoiceRecorder({
    onAutoStop: (result) => {
      void handleRecording(result);
    },
  });

  const isActiveRecording =
    recorder.status === "requesting" ||
    recorder.status === "recording" ||
    recorder.status === "paused";

  useEffect(() => {
    setRecordingActive(isActiveRecording);
  }, [isActiveRecording, setRecordingActive]);

  useEffect(() => {
    registerCancelRecordingHandler(() => recorder.cancel());
    return () => {
      registerCancelRecordingHandler(null);
      setRecordingActive(false);
    };
  }, [recorder.cancel, setRecordingActive]);

  useEffect(() => {
    if (!isActiveRecording) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isActiveRecording]);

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
    if (uploadingVoice) return;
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
      const queued = await submitTextInput(textValue);
      addQueuedRun(queued);
      setTextValue("");
    } catch (caught) {
      setTextError(
        caught instanceof ApiError
          ? caught.message
          : "Не удалось отправить текст. Попробуйте ещё раз.",
      );
    } finally {
      setTextSubmitting(false);
    }
  };

  const handleQuickActionClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!requestNavigation(href)) {
      event.preventDefault();
    }
  };

  const handleCopy = async (run: AssistantRunHistoryItem) => {
    if (!run.text) return;
    try {
      await navigator.clipboard.writeText(run.text);
      setCopiedId(run.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === run.id ? null : current));
      }, 2000);
    } catch {
      // Clipboard API may be blocked in some WebView environments.
    }
  };

  const { processingRuns, finishedRuns } = useMemo(() => {
    if (!isClient) {
      return { processingRuns: [] as AssistantRunHistoryItem[], finishedRuns: [] as AssistantRunHistoryItem[] };
    }
    const processing: AssistantRunHistoryItem[] = [];
    const finished: AssistantRunHistoryItem[] = [];
    for (const run of runs) {
      if (run.status === "PROCESSING") {
        processing.push(run);
      } else {
        finished.push(run);
      }
    }
    return { processingRuns: processing, finishedRuns: finished };
  }, [isClient, runs]);

  const textTooLong = textValue.trim().length > MAX_TEXT_LENGTH;
  const textSubmitDisabled = textSubmitting || !textValue.trim() || textTooLong;

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Агент"
        description="Диктуйте голосом или пишите текстом — обработка идёт в фоне."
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

      {mode === "voice" ? (
        uploadingVoice ? (
          <Card className="flex flex-col items-center rounded-[28px] px-5 py-8 text-center">
            <span
              aria-hidden="true"
              className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground"
            >
              <Loader2 className="size-5 animate-spin" />
            </span>
            <p
              role="status"
              aria-live="polite"
              className="mt-3 font-display text-[16px] font-bold tracking-tight text-foreground"
            >
              Отправляем запись…
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Как только загрузится, можно переключаться на другие разделы.
            </p>
          </Card>
        ) : (
          <VoiceRecorder
            status={recorder.status}
            seconds={recorder.seconds}
            error={voiceError ?? recorder.error}
            onStart={() => void recorder.start()}
            onTogglePause={recorder.togglePause}
            onStop={() => void handleStop()}
            onCancel={handleCancel}
          />
        )
      ) : (
        <form onSubmit={(event) => void handleTextSubmit(event)} className="space-y-3">
          <Card className="space-y-3 rounded-[24px] p-4">
            <Field
              label="Текст для обработки"
              htmlFor="agent-text-input"
              error={textError ?? undefined}
            >
              <Textarea
                id="agent-text-input"
                value={textValue}
                onChange={(event) => {
                  setTextValue(event.target.value);
                  if (textError) setTextError(null);
                }}
                placeholder="Вставьте или напишите текст — агент очистит его и вернёт итог"
                maxLength={MAX_TEXT_LENGTH}
                rows={5}
                invalid={Boolean(textError) || textTooLong}
                disabled={textSubmitting}
              />
            </Field>
            <div className="flex items-center justify-between text-[12px] text-muted-foreground">
              <span>Обрабатывается в фоне.</span>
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
            {textSubmitting ? "Отправляем…" : "Отправить агенту"}
          </Button>
        </form>
      )}

      <section aria-label="Быстрые действия" className="flex items-center gap-2">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.href}
              href={action.href}
              onClick={(event) => handleQuickActionClick(event, action.href)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-2.5 text-[13px] font-semibold text-foreground outline-none transition-[background-color,transform] duration-150 hover:bg-secondary/60 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">{action.label}</span>
            </Link>
          );
        })}
      </section>

      {processingRuns.length > 0 ? (
        <section aria-label="В обработке" className="space-y-2.5">
          {processingRuns.map((run) => (
            <Card
              key={run.id}
              role="status"
              aria-live="polite"
              className="flex items-start gap-3 rounded-[20px] border-primary/25 bg-primary-soft/50 p-4"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-foreground">
                    Обработка ({sourceLabel(run.source).toLowerCase()})
                  </span>
                  <time dateTime={run.createdAt} className="text-[12px] text-muted-foreground">
                    {formatDateTime(run.createdAt)}
                  </time>
                </div>
                <p className="mt-0.5 text-[13px] text-primary-soft-foreground">
                  {run.stage ? RUN_STAGE_LABELS[run.stage] : "В очереди…"}
                </p>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  Можно перейти в другие вкладки — результат появится здесь.
                </p>
              </div>
            </Card>
          ))}
        </section>
      ) : null}

      {finishedRuns.length > 0 ? (
        <section aria-label="Результаты" className="space-y-3">
          {finishedRuns.length > 1 ? (
            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] font-semibold text-muted-foreground">
                Результаты · {finishedRuns.length}
              </span>
              <button
                type="button"
                onClick={dismissFinishedRuns}
                className="text-[12px] font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                Скрыть все
              </button>
            </div>
          ) : null}

          {finishedRuns.map((run) => {
            if (run.status === "FAILED") {
              return (
                <Card
                  key={run.id}
                  className="flex items-start gap-3 rounded-[20px] border-destructive/25 bg-destructive-soft/40 p-4"
                >
                  <AlertCircle
                    className="mt-0.5 size-4.5 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-foreground">
                        Ошибка ({sourceLabel(run.source).toLowerCase()})
                      </span>
                      <time dateTime={run.createdAt} className="text-[12px] text-muted-foreground">
                        {formatDateTime(run.createdAt)}
                      </time>
                    </div>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                      {errorLabel(run.error)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissRun(run.id)}
                    aria-label="Скрыть ошибку"
                    className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </Card>
              );
            }

            return (
              <Card key={run.id} className="rounded-[24px] p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
                    {run.source === "text" ? (
                      <Type className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Mic className="size-3.5" aria-hidden="true" />
                    )}
                    Итоговый текст
                  </span>
                  <div className="flex items-center gap-1">
                    <time dateTime={run.createdAt} className="mr-1 text-[12px] text-muted-foreground">
                      {formatDateTime(run.createdAt)}
                    </time>
                    <button
                      type="button"
                      onClick={() => void handleCopy(run)}
                      aria-label="Скопировать текст"
                      className="flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      {copiedId === run.id ? (
                        <Check className="size-3.5 text-primary" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissRun(run.id)}
                      aria-label="Скрыть результат"
                      className="flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-foreground">
                  {run.text}
                </p>
              </Card>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}
