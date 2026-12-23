"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuditStore } from "@/entities/audit/model/store";
import { useMarketingStore } from "@/entities/marketing/model/store";
import type { GenerateMode } from "./types";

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

export function useGenerateForm(initialMode: GenerateMode = "OWN") {
  const router = useRouter();
  const ideas = useMarketingStore((state) => state.ideas);
  const createPostFromIdea = useMarketingStore((state) => state.createPostFromIdea);
  const createPostFromOwn = useMarketingStore((state) => state.createPostFromOwn);
  const logAudit = useAuditStore((state) => state.log);

  const [mode, setModeState] = useState<GenerateMode>(initialMode);
  const [ideaId, setIdeaId] = useState<string | null>(null);
  const [url, setUrlState] = useState("");
  const [comment, setComment] = useState("");
  const [ownTitle, setOwnTitleState] = useState("");
  const [ownNotes, setOwnNotesState] = useState("");
  const [ideaError, setIdeaError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const availableIdeas = useMemo(
    () => ideas.filter((idea) => idea.status === "IDEA"),
    [ideas],
  );

  const setMode = (next: GenerateMode) => {
    setModeState(next);
    setIdeaError(null);
    setUrlError(null);
    setTitleError(null);
    setNotesError(null);
  };

  const selectIdea = (id: string) => {
    setIdeaId(id);
    setIdeaError(null);
  };

  const setUrl = (value: string) => {
    setUrlState(value);
    if (urlError) setUrlError(null);
  };

  const setOwnTitle = (value: string) => {
    setOwnTitleState(value);
    if (titleError) setTitleError(null);
  };

  const setOwnNotes = (value: string) => {
    setOwnNotesState(value);
    if (notesError) setNotesError(null);
  };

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

  return {
    mode,
    setMode,
    availableIdeas,
    ideaId,
    selectIdea,
    ideaError,
    url,
    setUrl,
    urlError,
    comment,
    setComment,
    ownTitle,
    setOwnTitle,
    titleError,
    ownNotes,
    setOwnNotes,
    notesError,
    isGenerating,
    handleGenerate,
  };
}
