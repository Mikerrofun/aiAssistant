export function buildRepairMessage(errors: string[]): string {
  const list = errors.map((error) => `- ${error}`).join("\n");
  return [
    "Твой предыдущий ответ не прошёл проверку. Ошибки:",
    list,
    "",
    "Исправь только перечисленные ошибки и верни ответ целиком заново: строго JSON",
    '{"edits":[{"input":"...","replace":"..."}]} без пояснений и без markdown.',
  ].join("\n");
}
