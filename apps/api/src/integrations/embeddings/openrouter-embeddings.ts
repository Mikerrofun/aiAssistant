import { AdapterError } from "@/shared/lib/errors";
import { withRetry } from "@/shared/lib/retry";
import { getEmbeddingConfig, type EmbeddingConfig } from "./config";
import type { EmbeddingResult, EmbeddingsClient, EmbeddingsResult, EmbeddingUsage } from "./types";

type OpenRouterEmbeddingResponse = {
  model?: unknown;
  data?: Array<{
    index?: unknown;
    embedding?: unknown;
  }>;
  usage?: {
    prompt_tokens?: unknown;
    total_tokens?: unknown;
    cost?: unknown;
  };
};

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseUsage(value: OpenRouterEmbeddingResponse["usage"]): EmbeddingUsage {
  if (!value) {
    return { costUsd: null, promptTokens: null, totalTokens: null };
  }
  return {
    costUsd: nonNegativeNumber(value.cost),
    promptTokens: nonNegativeNumber(value.prompt_tokens),
    totalTokens: nonNegativeNumber(value.total_tokens),
  };
}

function validateVector(raw: unknown, expectedDimensions: number): number[] {
  if (!Array.isArray(raw) || raw.length !== expectedDimensions) {
    throw new AdapterError(
      "invalid_embedding_response",
      `Embedding dimension mismatch: expected ${expectedDimensions}, got ${Array.isArray(raw) ? raw.length : "non-array"}`,
      { retryable: true },
    );
  }
  const vector: number[] = new Array(expectedDimensions);
  for (let i = 0; i < expectedDimensions; i++) {
    const num = raw[i];
    if (typeof num !== "number" || !Number.isFinite(num)) {
      throw new AdapterError(
        "invalid_embedding_response",
        "Embedding response contains non-finite value",
        { retryable: true },
      );
    }
    vector[i] = num;
  }
  return vector;
}

async function requestEmbeddings(
  texts: readonly string[],
  config: EmbeddingConfig,
): Promise<EmbeddingsResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetch(`${config.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        input: texts,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AdapterError("embedding_http_error", "OpenRouter embeddings request failed", {
        status: response.status,
      });
    }

    let body: OpenRouterEmbeddingResponse;
    try {
      body = (await response.json()) as OpenRouterEmbeddingResponse;
    } catch (error) {
      throw new AdapterError(
        "invalid_embedding_response",
        "OpenRouter embeddings returned malformed JSON",
        { retryable: true, cause: error },
      );
    }

    if (!Array.isArray(body.data) || body.data.length !== texts.length) {
      throw new AdapterError(
        "invalid_embedding_response",
        `OpenRouter embeddings count mismatch: expected ${texts.length}, got ${Array.isArray(body.data) ? body.data.length : 0}`,
        { retryable: true },
      );
    }

    const ordered = body.data
      .map((item, fallbackIndex) => ({
        index: typeof item.index === "number" ? item.index : fallbackIndex,
        embedding: item.embedding,
      }))
      .sort((a, b) => a.index - b.index);

    const embeddings: number[][] = [];
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i].index !== i) {
        throw new AdapterError(
          "invalid_embedding_response",
          "OpenRouter embeddings returned non-contiguous indices",
          { retryable: true },
        );
      }
      embeddings.push(validateVector(ordered[i].embedding, config.dimensions));
    }

    return {
      embeddings,
      model: typeof body.model === "string" && body.model.trim() ? body.model : config.model,
      usage: parseUsage(body.usage),
    };
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new AdapterError("embedding_timeout", "OpenRouter embeddings request timeout", {
        retryable: true,
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function embedTexts(
  texts: readonly string[],
  config?: EmbeddingConfig,
): Promise<EmbeddingsResult> {
  if (texts.length === 0) {
    return {
      embeddings: [],
      model: config?.model ?? "",
      usage: { costUsd: null, promptTokens: null, totalTokens: null },
    };
  }
  const resolvedConfig = config ?? getEmbeddingConfig();
  return withRetry(() => requestEmbeddings(texts, resolvedConfig), {
    attempts: resolvedConfig.retryAttempts,
    errorContext: {
      source: "embeddings",
      stage: "embeddings.request",
      details: {
        model: resolvedConfig.model,
        batchSize: texts.length,
      },
    },
  });
}

export async function embedText(
  text: string,
  config?: EmbeddingConfig,
): Promise<EmbeddingResult> {
  const result = await embedTexts([text], config);
  return {
    embedding: result.embeddings[0],
    model: result.model,
    usage: result.usage,
  };
}

export const openRouterEmbeddingsClient: EmbeddingsClient = {
  embedTexts,
  embedText,
};
