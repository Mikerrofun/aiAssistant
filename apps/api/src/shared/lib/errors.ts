export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ConfigError extends AppError {
  constructor(message: string) {
    super("config_error", 500, message);
    this.name = "ConfigError";
  }
}

export type TranscriptPipelineErrorCode = "prompt_not_configured";

export class TranscriptPipelineError extends AppError {
  readonly pipelineCode: TranscriptPipelineErrorCode;

  constructor(code: TranscriptPipelineErrorCode) {
    super(code, 500, `Transcript pipeline error: ${code}`);
    this.name = "TranscriptPipelineError";
    this.pipelineCode = code;
  }
}

export type CommandPipelineErrorCode = "prompt_not_configured" | "command_failed";

export class CommandPipelineError extends AppError {
  readonly commandCode: CommandPipelineErrorCode;

  constructor(code: CommandPipelineErrorCode, message?: string) {
    super(code, 500, message ?? `Command pipeline error: ${code}`);
    this.name = "CommandPipelineError";
    this.commandCode = code;
  }
}

export class AdapterError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly retryable: boolean | null;

  constructor(
    code: string,
    message: string,
    options?: { status?: number | null; retryable?: boolean | null; cause?: unknown },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "AdapterError";
    this.code = code;
    this.status = options?.status ?? null;
    this.retryable = options?.retryable ?? null;
  }
}
