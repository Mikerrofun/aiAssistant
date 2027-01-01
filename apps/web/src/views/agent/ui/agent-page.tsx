"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  CheckCircle2,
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
import { useAuditStore } from "@/entities/audit/model/store";
import { usePendingActionStore } from "@/entities/pending-action/model/store";
import type {
  PatchPendingActionInput,
  PendingAction,
} from "@/entities/pending-action/model/types";
import { useProjectStore } from "@/entities/project/model/store";
import { useTaskStore } from "@/entities/task/model/store";
import { PendingActionCard } from "@/features/pending-action-review/ui/pending-action-card";
import { PendingActionEditSheet } from "@/features/pending-action-review/ui/pending-action-edit-sheet";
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
import { Chip } from "@/shared/ui/chip";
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

  const projects = useProjectStore((state) => state.projects);
  const syncProjects = useProjectStore((state) => state.syncProjects);
  const invalidateProjectsSyncMeta = useProjectStore((state) => state.invalidateSyncMeta);
  const tasks = useTaskStore((state) => state.tasks);
  const syncTasks = useTaskStore((state) => state.syncTasks);
  const upsertCreatedTask = useTaskStore((state) => state.upsertCreatedTask);
  const setTaskReminders = useTaskStore((state) => state.setTaskReminders);
  const invalidateTasksSyncMeta = useTaskStore((state) => state.invalidateSyncMeta);
  const logAudit = useAuditStore((state) => state.log);

  const pendingActions = usePendingActionStore((state) => state.items);
  const dismissedPendingIds = usePendingActionStore((state) => state.dismissedIds);
  const busyPendingIds = usePendingActionStore((state) => state.busyIds);
  const confirmedNotices = usePendingActionStore((state) => state.confirmedNotices);
  const fetchPendingActions = usePendingActionStore((state) => state.fetchPendingActions);
  const patchPendingAction = usePendingActionStore((state) => state.patchPendingAction);
  const confirmPendingAction = usePendingActionStore((state) => state.confirmPendingAction);
  const cancelPendingAction = usePendingActionStore((state) => state.cancelPendingAction);
  const dismissExpiredPending = usePendingActionStore((state) => state.dismissExpired);
  const dismissConfirmedNotice = usePendingActionStore((state) => state.dismissConfirmedNotice);

  const [mode, setMode] = useState<InputMode>("voice");
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");
  const [textError, setTextError] = useState<string | null>(null);
  const [textSubmitting, setTextSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingAction, setEditingAction] = useState<PendingAction | null>(null);
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialRunId) {
      void loadRunById(initialRunId);
    }
  }, [initialRunId, loadRunById]);

  useEffect(() => {
    void fetchPendingActions({ includeExpired: true });
    void syncProjects();
  }, [fetchPendingActions, syncProjects]);

  const seenDoneRunIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const doneRunIds = runs.filter((run) => run.status === "DONE").map((run) => run.id);
    let hasNewlyFinished = false;
    for (const id of doneRunIds) {
      if (!seenDoneRunIdsRef.current.has(id)) {
        seenDoneRunIdsRef.current.add(id);
        hasNewlyFinished = true;
      }
    }
    if (hasNewlyFinished) {
      void fetchPendingActions({ includeExpired: true });
    }
  }, [runs, fetchPendingActions]);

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

  const clearActionError = (id: string) => {
    setActionErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleQuickSelectProject = async (actionId: string, projectId: string) => {
    clearActionError(actionId);
    try {
      await patchPendingAction(actionId, { projectId });
    } catch (caught) {
      setActionErrors((prev) => ({
        ...prev,
        [actionId]: caught instanceof Error ? caught.message : "Не удалось выбрать проект",
      }));
    }
  };

  const handleQuickSelectTask = async (actionId: string, taskId: string) => {
    clearActionError(actionId);
    try {
      await patchPendingAction(actionId, { taskId });
    } catch (caught) {
      setActionErrors((prev) => ({
        ...prev,
        [actionId]: caught instanceof Error ? caught.message : "Не удалось выбрать задачу",
      }));
    }
  };

  const handleOpenEditAction = (action: PendingAction) => {
    if (action.actionType === "reminder.create") {
      void syncTasks();
    }
    setEditingAction(action);
  };

  const handleSaveDraft = async (actionId: string, patch: PatchPendingActionInput) => {
    clearActionError(actionId);
    await patchPendingAction(actionId, patch);
  };

  const handleConfirmAction = async (action: PendingAction) => {
    clearActionError(action.id);
    try {
      const result = await confirmPendingAction(action.id);
      if (result.createdEntity) {
        upsertCreatedTask(result.createdEntity);
        logAudit({
          category: "TASK",
          title: "Задача подтверждена и создана",
          detail: `«${result.createdEntity.title}»`,
        });
      } else if (result.createdReminder) {
        setTaskReminders(result.createdReminder.taskId, result.createdReminder.reminders);
        invalidateTasksSyncMeta();
        logAudit({
          category: "TASK",
          title: result.createdReminder.replacedReminderId
            ? "Напоминание заменено"
            : "Напоминание установлено",
          detail: `«${result.createdReminder.taskTitle}»`,
        });
      } else {
        invalidateTasksSyncMeta();
      }
      invalidateProjectsSyncMeta();
    } catch (caught) {
      setActionErrors((prev) => ({
        ...prev,
        [action.id]: caught instanceof Error ? caught.message : "Не удалось подтвердить действие",
      }));
    }
  };

  const handleCancelAction = async (action: PendingAction) => {
    clearActionError(action.id);
    try {
      await cancelPendingAction(action.id);
      const title =
        action.actionType === "reminder.create"
          ? action.payload.taskTitle
          : action.payload.title;
      logAudit({
        category: "TASK",
        title:
          action.actionType === "reminder.create"
            ? "Черновик напоминания отменён"
            : "Черновик задачи отменён",
        detail: title ? `«${title}»` : "Без названия",
        outcome: "CANCELLED",
      });
    } catch (caught) {
      setActionErrors((prev) => ({
        ...prev,
        [action.id]: caught instanceof Error ? caught.message : "Не удалось отменить действие",
      }));
    }
  };

  const visiblePendingActions = useMemo(
    () =>
      pendingActions.filter((item) => {
        if (dismissedPendingIds.includes(item.id)) return false;
        return (
          item.status === "PENDING" ||
          item.status === "NEEDS_CLARIFICATION" ||
          item.status === "EXPIRED"
        );
      }),
    [pendingActions, dismissedPendingIds],
  );

  const activePendingCount = useMemo(
    () =>
      visiblePendingActions.filter(
        (item) =>
          (item.status === "PENDING" || item.status === "NEEDS_CLARIFICATION") &&
          Date.parse(item.expiresAt) > Date.now(),
      ).length,
    [visiblePendingActions],
  );

  const { processingRuns, finishedRuns } = useMemo(() => {
    if (!isClient) {
      return {
        processingRuns: [] as AssistantRunHistoryItem[],
        finishedRuns: [] as AssistantRunHistoryItem[],
      };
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
    <div className="space-y-5 pb-8 pt-5">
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
          <Card className="flex flex-col items-center rounded-card px-6 py-9 text-center">
            <span
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-full bg-primary-soft text-primary"
            >
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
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
          <Card className="space-y-3.5 rounded-card p-4">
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
                placeholder="Вставьте или напишите текст — агент подготовит задачу на подтверждение"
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
              className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-border bg-card px-2.5 py-3 text-[13px] font-semibold text-foreground shadow-[0_1px_2px_rgba(8,18,38,0.04)] outline-none transition-[background-color,border-color,transform] duration-150 hover:border-border-strong hover:bg-secondary/50 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring/40"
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
              className="reveal-item flex items-start gap-3 rounded-3xl border-primary/20 bg-primary-soft/60 p-4"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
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

      {confirmedNotices.length > 0 ? (
        <section aria-label="Подтверждённые задачи" className="space-y-2">
          {confirmedNotices.map((notice) => (
            <Card
              key={notice.pendingActionId}
              className="reveal-item flex items-start gap-3 rounded-3xl border-success/25 bg-success-soft/60 p-4"
            >
              <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-foreground">
                  {notice.kind === "reminder"
                    ? notice.replaced
                      ? "Напоминание заменено"
                      : "Напоминание установлено"
                    : "Задача создана"}
                </p>
                <p className="mt-0.5 text-[13px] text-foreground text-pretty">«{notice.title}»</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12px] font-semibold">
                  <Link href={`/tasks/${notice.taskId}`} className="text-primary hover:underline">
                    Открыть задачу
                  </Link>
                  {notice.projectId ? (
                    <Link
                      href={`/projects/${notice.projectId}`}
                      className="text-primary hover:underline"
                    >
                      {notice.projectName ? `Проект: ${notice.projectName}` : "К проекту"}
                    </Link>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissConfirmedNotice(notice.pendingActionId)}
                aria-label="Скрыть уведомление"
                className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-card/80 hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </Card>
          ))}
        </section>
      ) : null}

      {visiblePendingActions.length > 0 ? (
        <section aria-label="Ожидают подтверждения" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display text-[16px] font-bold tracking-[-0.01em] text-foreground">
              Ожидают подтверждения
            </h2>
            {activePendingCount > 0 ? (
              <Chip tone="primary">{activePendingCount}</Chip>
            ) : null}
          </div>

          {visiblePendingActions.map((action) => (
            <PendingActionCard
              key={action.id}
              action={action}
              busy={Boolean(busyPendingIds[action.id])}
              error={actionErrors[action.id]}
              onConfirm={() => void handleConfirmAction(action)}
              onEdit={() => handleOpenEditAction(action)}
              onCancel={() => void handleCancelAction(action)}
              onQuickSelectProject={(projectId) =>
                void handleQuickSelectProject(action.id, projectId)
              }
              onQuickSelectTask={(taskId) => void handleQuickSelectTask(action.id, taskId)}
              onDismissExpired={() => dismissExpiredPending(action.id)}
            />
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
                  className="reveal-item flex items-start gap-3 rounded-3xl border-destructive/25 bg-destructive-soft/50 p-4"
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
              <Card key={run.id} className="reveal-item rounded-card p-5">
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
                <p className="mt-3 whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-foreground text-pretty">
                  {run.text}
                </p>
              </Card>
            );
          })}
        </section>
      ) : null}

      <PendingActionEditSheet
        action={editingAction}
        projects={projects}
        tasks={tasks}
        open={editingAction !== null}
        onClose={() => setEditingAction(null)}
        onSave={handleSaveDraft}
      />
    </div>
  );
}
