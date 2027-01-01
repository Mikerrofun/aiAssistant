import type { EmbeddingConfig } from "./config";

export type EmbeddingUsage = {
  costUsd: number | null;
  promptTokens: number | null;
  totalTokens: number | null;
};

export type EmbeddingsResult = {
  embeddings: number[][];
  model: string;
  usage: EmbeddingUsage;
};

export type EmbeddingResult = {
  embedding: number[];
  model: string;
  usage: EmbeddingUsage;
};

export type EmbeddingsClient = {
  embedTexts: (texts: readonly string[], config?: EmbeddingConfig) => Promise<EmbeddingsResult>;
  embedText: (text: string, config?: EmbeddingConfig) => Promise<EmbeddingResult>;
};
