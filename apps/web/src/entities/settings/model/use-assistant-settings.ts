"use client";

import { useCallback, useState } from "react";
import useSWR from "swr";
import {
  fetchAssistantSettings,
  updateAssistantContextTtl,
  type AssistantSettings,
} from "../api/assistant-settings-api";
import {
  CONTEXT_TTL_DISABLED,
  DEFAULT_CONTEXT_TTL_MINUTES,
  type ContextTtlMinutes,
} from "./types";

export const ASSISTANT_SETTINGS_SWR_KEY = "assistant-settings";

export function useAssistantSettings() {
  const { data, error, isLoading, mutate } = useSWR<AssistantSettings>(
    ASSISTANT_SETTINGS_SWR_KEY,
    fetchAssistantSettings,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const contextTtlMinutes = data?.contextTtlMinutes ?? DEFAULT_CONTEXT_TTL_MINUTES;
  const isMemoryEnabled = contextTtlMinutes > CONTEXT_TTL_DISABLED;

  const setContextTtlMinutes = useCallback(
    async (nextValue: ContextTtlMinutes): Promise<boolean> => {
      setIsSaving(true);
      setSaveError(null);
      try {
        await mutate(() => updateAssistantContextTtl(nextValue), {
          optimisticData: { contextTtlMinutes: nextValue },
          rollbackOnError: true,
          populateCache: true,
          revalidate: false,
        });
        return true;
      } catch {
        setSaveError("Не удалось сохранить настройку памяти. Проверьте соединение с API.");
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [mutate],
  );

  return {
    contextTtlMinutes,
    isMemoryEnabled,
    isLoading,
    isSaving,
    loadError: error ? "Не удалось загрузить настройку памяти. Показано значение по умолчанию." : null,
    saveError,
    setContextTtlMinutes,
  };
}
