"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { Avatar } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";

export function SettingsProfilePage() {
  const userName = useSettingsStore((state) => state.userName);
  const telegramUsername = useSettingsStore((state) => state.telegramUsername);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const [name, setName] = useState(userName);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!name.trim()) {
      setError("Укажите имя");
      setSaved(false);
      return;
    }

    updateSettings({ userName: name.trim() });
    logAudit({
      category: "SETTINGS",
      title: "Изменён профиль",
      detail: `Имя: ${name.trim()}`,
    });
    setError(null);
    setSaved(true);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Профиль"
          description="Имя отображается в приветствии и в интерфейсе ассистента."
        />

        <Card className="flex items-center gap-3 p-4">
          <Avatar name={name.trim() || userName} className="size-12 text-xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[17px] font-bold tracking-[-0.01em] text-foreground">
              {name.trim() || userName}
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {telegramUsername ? `${telegramUsername} · Telegram подтверждён` : "Telegram не подключён"}
            </p>
          </div>
        </Card>

        <div className="space-y-4">
          <Field label="Как к вам обращаться" htmlFor="profile-name" error={error ?? undefined}>
            <Input
              id="profile-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
                if (saved) setSaved(false);
              }}
              placeholder="Имя"
              autoComplete="given-name"
              invalid={Boolean(error)}
            />
          </Field>

          <Field
            label="Telegram-аккаунт"
            htmlFor="profile-telegram"
            hint="Определяется при запуске Mini App и проверяется на сервере."
          >
            <Input
              id="profile-telegram"
              value={telegramUsername}
              leadingIcon={<MessageCircle />}
              disabled
              readOnly
            />
          </Field>

          <InfoNote>
            Доступ к ассистенту разрешён только одному Telegram-аккаунту из списка разрешённых.
          </InfoNote>
        </div>
      </div>

      <StickyBar>
        {saved ? (
          <p role="status" className="mb-2 text-center text-[13px] font-medium text-success">
            Изменения сохранены
          </p>
        ) : null}
        <Button type="submit" size="lg" className="w-full">
          Сохранить
        </Button>
      </StickyBar>
    </form>
  );
}
