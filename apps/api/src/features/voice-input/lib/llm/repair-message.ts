import type { LlmEdit } from "../../model/types";

export function buildRepairMessage(input: {
  errors: string[];
  currentText: string;
  rejectedEdits?: LlmEdit[];
}): string {
  const list = input.errors.map((error) => `- ${error}`).join("\n");
  const rejected = input.rejectedEdits?.length
    ? `\nПравки, которые ещё нужно исправить:\n${JSON.stringify(input.rejectedEdits)}`
    : "";

  return [
    "Предыдущий diff был применён не полностью или нарушил защитный guard.",
    "Уже применённые правки сохранены — не отменяй и не повторяй их.",
    "Текущий текст после применённых правок:",
    input.currentText,
    rejected,
    "Ошибки и причины повторной попытки:",
    list,
    "Верни только новый JSON с правками для текущего текста:",
    '{"edits":[{"input":"...","replace":"..."}]} без пояснений и без markdown.',
  ].filter(Boolean).join("\n");
}
