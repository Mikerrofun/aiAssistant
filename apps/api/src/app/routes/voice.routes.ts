import type { FastifyInstance } from "fastify";
import { enqueueVoiceInput } from "@/features/assistant/voice-input";
import { validateAudioMeta } from "@/features/assistant/voice-input/model/input-validation";
import { AppError } from "@/shared/lib/errors";

export function registerVoiceRoutes(app: FastifyInstance): void {
  app.post("/api/voice/transcriptions", async (request, reply) => {
    let audioBuffer: Buffer | null = null;
    let mimeType = "";
    let durationRaw: string | undefined;

    for await (const part of request.parts()) {
      if (part.type === "file") {
        if (part.fieldname !== "audio") {
          part.file.resume();
          continue;
        }
        audioBuffer = await part.toBuffer();
        mimeType = part.mimetype;
        continue;
      }

      if (part.fieldname === "durationMs") {
        durationRaw = typeof part.value === "string" ? part.value : String(part.value);
      }
    }

    if (!audioBuffer) {
      throw new AppError("invalid_audio", 400, "Неподдерживаемый формат");
    }

    let durationMs: number | undefined;
    if (durationRaw !== undefined) {
      durationMs = Number(durationRaw);
    }

    const validation = validateAudioMeta({
      mimeType,
      size: audioBuffer.length,
      durationMs,
    });
    if (!validation.ok) {
      throw new AppError(validation.code, 400, validation.message);
    }

    const result = await enqueueVoiceInput({
      audio: audioBuffer,
      mimeType,
      durationMs,
    });

    return reply.code(202).send(result);
  });
}
