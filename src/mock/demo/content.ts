import { COVER_IMAGES } from "../data/marketing";

// Демо-генерация текста и подбор обложек. Заменяется вызовами AI-сервиса на backend.
export function buildPostText(topic: string, notes?: string): string {
  const intro = notes?.trim()
    ? notes.trim()
    : `Тема «${topic}» всё чаще звучит в разговорах о социальной ответственности — и это не случайно.`;
  return `${intro}\n\nГлавное здесь — не масштаб, а последовательность: сначала честный разговор о том, зачем это нужно людям, затем конкретные шаги и партнёры, готовые их поддержать.\n\nЕсли тема откликается, приглашаем к разговору: расскажите о своём опыте и предложите идею для следующей публикации.`;
}

export function reviseText(text: string, remark: string): string {
  const normalized = remark.toLowerCase();
  const paragraphs = text.split("\n\n");

  if (/(короче|сократ|лаконич|убери лишн)/.test(normalized) && paragraphs.length > 2) {
    return paragraphs.slice(0, 2).join("\n\n");
  }

  if (/(призыв|приглас|call|позови)/.test(normalized)) {
    return `${text}\n\nПрисоединяйтесь к ближайшей открытой встрече — даты и регистрация в закреплённом сообщении.`;
  }

  return `${text}\n\nБудем рады вашим мыслям и примерам: делитесь в комментариях, а лучшие идеи возьмём в следующие публикации.`;
}

export function pickCoverImages(topic: string): string[] {
  const normalized = topic.toLowerCase();
  if (/(здоров|движен|участник|людям|люди)/.test(normalized)) return [...COVER_IMAGES.health];
  if (/(impact|комитет|преми|первый|созидательн|бизнес)/.test(normalized)) return [...COVER_IMAGES.impact];
  return [...COVER_IMAGES.agency];
}
