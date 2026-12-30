"use client";

import { useMemo, useState } from "react";
import { FileText, History, Loader2, Plus } from "lucide-react";
import type { ProjectEntry } from "@/entities/project/model/types";
import { EntryCard } from "@/entities/project/ui/entry-card";
import { revealDelay } from "@/shared/lib/motion";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { Field, Input, Textarea } from "@/shared/ui/field";
import { SectionHeader } from "@/shared/ui/section-header";
import { Sheet } from "@/shared/ui/sheet";

export function ProjectMaterialsSection({
  entries,
  archived,
  onAdd,
  onConfirmAgreement,
  onSupersede,
}: {
  entries: ProjectEntry[];
  archived: boolean;
  onAdd: () => void;
  onConfirmAgreement: (noteId: string) => Promise<void>;
  onSupersede: (noteId: string, input: { title: string; body: string }) => Promise<void>;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [supersedeTarget, setSupersedeTarget] = useState<ProjectEntry | null>(null);
  const [nextTitle, setNextTitle] = useState("");
  const [nextBody, setNextBody] = useState("");
  const [submittingSupersede, setSubmittingSupersede] = useState(false);
  const [supersedeError, setSupersedeError] = useState<string | null>(null);

  const { activeEntries, historyEntries } = useMemo(() => {
    const active: ProjectEntry[] = [];
    const history: ProjectEntry[] = [];
    for (const entry of entries) {
      if (entry.isActive) {
        active.push(entry);
      } else {
        history.push(entry);
      }
    }
    return { activeEntries: active, historyEntries: history };
  }, [entries]);

  const handleConfirm = async (noteId: string) => {
    setBusyId(noteId);
    try {
      await onConfirmAgreement(noteId);
    } finally {
      setBusyId(null);
    }
  };

  const openSupersede = (entry: ProjectEntry) => {
    setSupersedeTarget(entry);
    setNextTitle(entry.title);
    setNextBody(entry.body);
    setSupersedeError(null);
  };

  const handleSubmitSupersede = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supersedeTarget || submittingSupersede) return;
    if (!nextTitle.trim() || !nextBody.trim()) {
      setSupersedeError("Укажите заголовок и текст новой версии");
      return;
    }

    setSubmittingSupersede(true);
    setSupersedeError(null);
    try {
      await onSupersede(supersedeTarget.id, {
        title: nextTitle.trim(),
        body: nextBody.trim(),
      });
      setSupersedeTarget(null);
    } catch (caught) {
      setSupersedeError(caught instanceof Error ? caught.message : "Не удалось сохранить версию");
    } finally {
      setSubmittingSupersede(false);
    }
  };

  return (
    <section aria-labelledby="project-materials-heading" className="space-y-3">
      <SectionHeader
        id="project-materials-heading"
        title="Материалы и договорённости"
        subtitle="Заметки, решения и договорённости с историей замен"
        action={
          !archived ? (
            <Button variant="primary-soft" size="sm" onClick={onAdd}>
              <Plus className="size-4" aria-hidden="true" />
              Добавить
            </Button>
          ) : undefined
        }
      />

      {activeEntries.length === 0 ? (
        <EmptyState
          icon={<FileText />}
          title="Материалов пока нет"
          description="Добавьте заметку, решение или договорённость — ассистент будет учитывать их в контексте проекта."
        />
      ) : (
        <div className="space-y-2.5">
          {activeEntries.map((entry, index) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              busy={busyId === entry.id}
              onConfirmAgreement={() => void handleConfirm(entry.id)}
              onSupersede={!archived ? () => openSupersede(entry) : undefined}
              style={revealDelay(index)}
            />
          ))}
        </div>
      )}

      {historyEntries.length > 0 ? (
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => setShowHistory((value) => !value)}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <History className="size-4" aria-hidden="true" />
            {showHistory
              ? `Скрыть историю замен (${historyEntries.length})`
              : `Показать историю замен и архив (${historyEntries.length})`}
          </button>

          {showHistory ? (
            <div className="animate-fade-in space-y-2">
              {historyEntries.map((entry, index) => (
                <EntryCard key={entry.id} entry={entry} style={revealDelay(index)} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <Sheet
        open={supersedeTarget !== null}
        onClose={() => setSupersedeTarget(null)}
        title="Новая версия записи"
        description="Старая версия сохранится в истории со статусом «Заменена» и не потеряется."
      >
        <form onSubmit={(e) => void handleSubmitSupersede(e)} className="space-y-3.5">
          <Field label="Заголовок" htmlFor="supersede-title">
            <Input
              id="supersede-title"
              value={nextTitle}
              onChange={(event) => setNextTitle(event.target.value)}
            />
          </Field>
          <Field label="Актуальный текст" htmlFor="supersede-body">
            <Textarea
              id="supersede-body"
              value={nextBody}
              onChange={(event) => setNextBody(event.target.value)}
              rows={4}
            />
          </Field>
          {supersedeError ? (
            <p role="alert" className="text-[12px] font-medium text-destructive">
              {supersedeError}
            </p>
          ) : null}
          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setSupersedeTarget(null)}
              disabled={submittingSupersede}
            >
              Отмена
            </Button>
            <Button type="submit" className="flex-1" disabled={submittingSupersede}>
              {submittingSupersede ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              Сохранить версию
            </Button>
          </div>
        </form>
      </Sheet>
    </section>
  );
}
