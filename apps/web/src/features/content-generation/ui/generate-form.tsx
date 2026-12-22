"use client";

import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";
import type { GenerateMode } from "../model/types";
import { useGenerateForm } from "../model/use-generate-form";
import { GenerateLinkStep } from "./generate-link-step";
import { GenerateModePicker } from "./generate-mode-picker";
import { GenerateOwnStep } from "./generate-own-step";
import { GenerateSourcesStep } from "./generate-sources-step";

export function GenerateForm({ initialMode = "OWN" }: { initialMode?: GenerateMode }) {
  const form = useGenerateForm(initialMode);

  return (
    <div className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Создание публикации"
          description="Выберите, что станет основой для генерации."
        />

        <GenerateModePicker mode={form.mode} onSelect={form.setMode} />

        <div key={form.mode} className="animate-fade-in">
          {form.mode === "SOURCES" ? (
            <GenerateSourcesStep
              ideas={form.availableIdeas}
              ideaId={form.ideaId}
              error={form.ideaError}
              onSelect={form.selectIdea}
            />
          ) : null}

          {form.mode === "LINK" ? (
            <GenerateLinkStep
              url={form.url}
              urlError={form.urlError}
              comment={form.comment}
              onUrlChange={form.setUrl}
              onCommentChange={form.setComment}
            />
          ) : null}

          {form.mode === "OWN" ? (
            <GenerateOwnStep
              title={form.ownTitle}
              titleError={form.titleError}
              notes={form.ownNotes}
              notesError={form.notesError}
              onTitleChange={form.setOwnTitle}
              onNotesChange={form.setOwnNotes}
            />
          ) : null}
        </div>

        <InfoNote>
          Публикация не отправляется автоматически: сначала проверите текст и обложку, затем утвердите
          результат.
        </InfoNote>
      </div>

      <StickyBar>
        <Button size="lg" className="w-full" onClick={form.handleGenerate} disabled={form.isGenerating}>
          {form.isGenerating ? (
            <Loader2 className="size-4.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="size-4.5" aria-hidden="true" />
          )}
          {form.isGenerating ? "Генерируем…" : "Сгенерировать публикацию"}
        </Button>
      </StickyBar>
    </div>
  );
}
