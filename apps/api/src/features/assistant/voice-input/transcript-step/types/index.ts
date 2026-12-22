export type TranscriptGuardResult = {
  ok: boolean;
  errors: string[];
  lengthDropRatio: number;
  missingNumbers: string[];
};
