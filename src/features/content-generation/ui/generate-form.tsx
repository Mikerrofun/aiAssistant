"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Link2, Loader2, PenLine, Sparkles } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Field, Input, Textarea } from "@/shared/ui/field";
import { IconTile } from "@/shared/ui/icon-tile";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";

export type GenerateMode = "SOURCES" | "LINK" | "OWN";

const MODES: { value: GenerateMode; title: string; description: string; icon: ReactNode }[] = [
  {
    value: "SOURCES",
    title: "Собрать из источников",
    description: "Выбрать одну из идей, которые ИИ собрал в подключённых каналах",
    icon: <Sparkles />,
  },
  {
    value: "LINK",
    title: "Статья или ссылка",
    description: "Вставить ссылку на публикацию — возьмём содержимое за основу",
    icon: <Link2 />,
  },
  {
    value: "OWN",
    title: "Свои материалы",
    description: "Тезисы, факты или заготовка текста",
    icon: <PenLine />,
  },
];

function normalizeUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function hostnameOf(value: string): string {
  try {
    return new URL(value.trim()).hostname.replace(/^www\./, "");
  } catch {
    return "ссылка";
  }
}

export function GenerateForm({ initialMode = "OWN" }: { initialMode?: GenerateMode }) {
  const router = useRouter();
  const ideas = useMarketingStore((state) => state.ideas);
  const createPostFromIdea = useMarketingStore((state) => state.createPostFromIdea);
  const createPostFromOwn = useMarketingStore((state) => state.createPostFromOwn);
  const logAudit = useAuditStore((state) => state.log);

  const [mode, setMode] = useState<GenerateMode>(initialMode);
  const [ideaId, setIdeaId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [ownTitle, setOwnTitle] = useState("");
  const [ownNotes, setOwnNotes] = useState("");
  const [ideaError, setIdeaError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const availableIdeas = ideas.filter((idea) => idea.status === "IDEA");

  const handleGenerate = () => {
    if (isGenerating) return;

    setIdeaError(null);
    setUrlError(null);
    setTitleError(null);
    setNotesError(null);

    if (mode === "SOURCES") {
      if (!ideaId) {
        setIdeaError("Выберите идею из подборки");
        return;
      }
    }

    if (mode === "LINK") {
      if (!normalizeUrl(url)) {
        setUrlError("Вставьте корректную ссылку, начинающуюся с https://");
        return;
      }
    }

    if (mode === "OWN") {
      let invalid = false;
      if (ownTitle.trim().length < 3) {
        setTitleError("Укажите тему или заголовок");
        invalid = true;
      }
      if (ownNotes.trim().length < 10) {
        setNotesError("Добавьте тезисы: хотя бы одно короткое предложение");
        invalid = true;
      }
      if (invalid) return;
    }

    setIsGenerating(true);
    const currentIdea = availableIdeas.find((idea) => idea.id === ideaId);

    window.setTimeout(() => {
      let postId: string | null = null;
      let detail = "";

      if (mode === "SOURCES" && ideaId) {
        postId = createPostFromIdea(ideaId);
        detail = `«${currentIdea?.title ?? "Идея из подборки"}»`;
      } else if (mode === "LINK") {
        const hostname = hostnameOf(url);
        postId = createPostFromOwn({
          title: `Публикация по материалу с ${hostname}`,
          notes: comment.trim() || `Материал с ${hostname} берём за основу для публикации.`,
          sourceLabel: hostname,
        });
        detail = `Ссылка: ${hostname}`;
      } else {
        postId = createPostFromOwn({ title: ownTitle, notes: ownNotes });
        detail = `«${ownTitle.trim()}»`;
      }

      if (!postId) {
        setIsGenerating(false);
        return;
      }

      logAudit({ category: "CONTENT", title: "Запущена генерация публикации", detail });
      router.push(`/content/posts/${postId}`);
    }, 900);
  };

  return (
    <div className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Создание публикации"
          description="Выберите, что станет основой для генерации."
        />

        <div role="radiogroup" aria-label="Источник материала" className="space-y-2.5">
          {MODES.map((item) => {
            const active = mode === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setMode(item.value)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-2xl border bg-card p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                  active ? "border-primary ring-1 ring-primary/25" : "border-border hover:bg-secondary/30",
                )}
              >
                <IconTile tone={active ? "primary" : "neutral"}>{item.icon}</IconTile>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-snug text-foreground">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
                    {item.description}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                    active ? "border-primary bg-primary" : "border-border-strong",
                  )}
                >
                  {active ? <Check className="size-3 text-primary-foreground" strokeWidth={3} /> : null}
                </span>
              </button>
            );
          })}
        </div>

        {mode === "SOURCES" ? (
          <div className="space-y-2.5">
            <p className="text-[13px] font-medium text-muted-foreground">
              Идеи из последней подборки
            </p>
            {availableIdeas.length === 0 ? (
              <EmptyState
                title="Свежих идей пока нет"
                description="Новая подборка появится в ближайшее окно доставки — понедельник, среда, четверг или суббота."
              />
            ) : (
              <div role="radiogroup" aria-label="Идеи из подборки" className="space-y-2.5">
                {availableIdeas.map((idea) => {
                  const active = ideaId === idea.id;
                  return (
                    <button
                      key={idea.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setIdeaId(idea.id);
                        setIdeaError(null);
                      }}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-2xl border bg-card p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                        active
                          ? "border-primary bg-primary-soft/30 ring-1 ring-primary/25"
                          : "border-border hover:bg-secondary/30",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                          active ? "border-primary bg-primary" : "border-border-strong",
                        )}
                      >
                        {active ? <Check className="size-3 text-primary-foreground" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold leading-snug text-foreground text-pretty">
                          {idea.title}
                        </span>
                        <span className="mt-1 block text-[12px] font-medium text-primary-soft-foreground">
                          {idea.sourceLabel}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {ideaError ? (
              <p role="alert" className="text-[12px] font-medium text-destructive">
                {ideaError}
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === "LINK" ? (
          <div className="space-y-4">
            <Field
              label="Ссылка на материал"
              htmlFor="generate-url"
              error={urlError ?? undefined}
              hint="Ссылка на статью, публикацию или пресс-релиз"
            >
              <Input
                id="generate-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://example.ru/article"
                leadingIcon={<Link2 />}
                invalid={Boolean(urlError)}
              />
            </Field>
            <Field label="Комментарий" htmlFor="generate-comment" optional>
              <Textarea
                id="generate-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Что важно взять из материала"
                rows={3}
              />
            </Field>
          </div>
        ) : null}

        {mode === "OWN" ? (
          <div className="space-y-4">
            <Field label="Тема или заголовок" htmlFor="generate-title" error={titleError ?? undefined}>
              <Input
                id="generate-title"
                value={ownTitle}
                onChange={(event) => {
                  setOwnTitle(event.target.value);
                  if (titleError) setTitleError(null);
                }}
                placeholder="Например, почему движение начинается с людей"
                invalid={Boolean(titleError)}
              />
            </Field>
            <Field
              label="Тезисы и факты"
              htmlFor="generate-notes"
              error={notesError ?? undefined}
              hint="Чем конкретнее тезисы, тем точнее будет текст."
            >
              <Textarea
                id="generate-notes"
                value={ownNotes}
                onChange={(event) => {
                  setOwnNotes(event.target.value);
                  if (notesError) setNotesError(null);
                }}
                placeholder="Опишите идею, факты или тезисы будущей публикации"
                rows={6}
                invalid={Boolean(notesError)}
              />
            </Field>
          </div>
        ) : null}

        <InfoNote>
          Публикация не отправляется автоматически: сначала проверите текст и обложку, затем утвердите
          результат.
        </InfoNote>
      </div>

      <StickyBar>
        <Button size="lg" className="w-full" onClick={handleGenerate} disabled={isGenerating}>
          {isGenerating ? (
            <Loader2 className="size-4.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="size-4.5" aria-hidden="true" />
          )}
          {isGenerating ? "Генерируем…" : "Сгенерировать публикацию"}
        </Button>
      </StickyBar>
    </div>
  );
}
