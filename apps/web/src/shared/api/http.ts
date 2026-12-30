import { getApiBaseUrl } from "./base-url";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  if (init?.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers,
  });

  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? ((await response.json()) as Record<string, unknown>)
    : null;

  if (!response.ok) {
    const errObj =
      data && typeof data.error === "object" && data.error !== null
        ? (data.error as { code?: string; message?: string })
        : null;
    throw new ApiClientError(
      response.status,
      errObj?.code ?? "request_failed",
      errObj?.message ?? "Ошибка запроса к серверу",
    );
  }

  return data as T;
}
