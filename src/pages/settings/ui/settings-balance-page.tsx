import { ReceiptText, Sparkles, Mic, Layers } from "lucide-react";
import { Card, CardList } from "@/shared/ui/card";
import { InfoNote } from "@/shared/ui/info-note";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";

export function SettingsBalancePage() {
  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Баланс и расход"
        description="Списания за AI-операции ассистента."
      />

      <Card className="p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          На балансе
        </p>
        <p className="mt-2 font-display text-[36px] font-extrabold leading-none tracking-[-0.03em] text-foreground">
          430 ₽
        </p>
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
          Расходуется только на транскрибацию, генерацию текста и обложек. Задачи, проекты, сводки
          и журнал действий — без списаний.
        </p>
      </Card>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Расход за неделю
        </h2>
        <CardList>
          <ListRow
            icon={<Mic />}
            title="Транскрибация голосовых"
            subtitle="12 минут записи"
            value="−36 ₽"
          />
          <ListRow
            icon={<Sparkles />}
            title="Генерация публикаций"
            subtitle="2 черновика с обложками"
            value="−24 ₽"
          />
          <ListRow
            icon={<Layers />}
            title="Подборки идей"
            subtitle="4 подборки"
            value="0 ₽"
          />
          <ListRow
            icon={<ReceiptText />}
            title="Итого за неделю"
            subtitle="Списания по операциям"
            value="−60 ₽"
          />
        </CardList>
      </section>

      <InfoNote>
        История списаний будет доступна после подключения платёжного модуля. Баланс и лимиты
        настраиваются на стороне сервиса.
      </InfoNote>
    </div>
  );
}
