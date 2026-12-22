import { CardList } from "@/shared/ui/card";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";

const COMMANDS = [
  { command: "/start", description: "Открыть ассистента и запустить Mini App" },
  { command: "/today", description: "Сводка задач на сегодня" },
  { command: "/task", description: "Добавить задачу текстом или голосом" },
  { command: "/ideas", description: "Идеи для публикаций из последней подборки" },
  { command: "/summary", description: "Задачи на завтра и просроченные задачи" },
  { command: "/settings", description: "Открыть настройки ассистента" },
];

export function SettingsBotCommandsPage() {
  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Команды бота"
        description="Быстрые действия в чате с ассистентом."
      />

      <CardList>
        {COMMANDS.map((item) => (
          <div key={item.command} className="px-4 py-3.5">
            <code className="inline-flex rounded-lg bg-primary-soft px-2 py-1 font-mono text-[13px] font-semibold text-primary-soft-foreground">
              {item.command}
            </code>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              {item.description}
            </p>
          </div>
        ))}
      </CardList>

      <InfoNote>
        Команды работают в чате с ботом. Кнопка «Открыть Mini App» запускает приложение с главного
        экрана — там же доступны проекты, сводка и контент.
      </InfoNote>
    </div>
  );
}
