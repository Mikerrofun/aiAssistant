"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectStore } from "@/entities/project/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import { Button } from "@/shared/ui/button";
import { Field, Input, Textarea } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";

type FieldErrors = Partial<Record<"name", string>>;

export function ProjectForm() {
  const router = useRouter();
  const createProject = useProjectStore((state) => state.createProject);
  const logAudit = useAuditStore((state) => state.log);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [profile, setProfile] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!name.trim()) {
      setErrors({ name: "Укажите название проекта" });
      return;
    }

    const id = createProject({ name, description, profile });
    logAudit({
      category: "PROJECT",
      title: "Создан проект",
      detail: `«${name.trim()}»`,
    });
    router.push(`/projects/${id}`);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-full flex-col pt-5">
      <div className="flex-1 space-y-5">
        <PageHeading
          title="Новый проект"
          description="Название, описание и краткий профиль помогут ассистенту относить задачи и материалы к проекту."
        />

        <div className="space-y-4">
          <Field label="Название" htmlFor="project-name" error={errors.name}>
            <Input
              id="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например, Impact комитет"
              invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "project-name-error" : undefined}
            />
          </Field>

          <Field label="Описание" htmlFor="project-description" optional>
            <Textarea
              id="project-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Чем занимается проект и какие у него цели"
              rows={3}
            />
          </Field>

          <Field
            label="Краткий профиль для ИИ"
            htmlFor="project-profile"
            optional
            hint="Помогает ассистенту отличать проекты, понимать термины и участников."
          >
            <Textarea
              id="project-profile"
              value={profile}
              onChange={(event) => setProfile(event.target.value)}
              placeholder="Ключевые направления, площадки, партнёры и регулярные задачи"
              rows={4}
            />
          </Field>

          <InfoNote>
            Проект создаётся сразу после подтверждения. Задачи и материалы можно будет добавлять в
            него из карточки проекта.
          </InfoNote>
        </div>
      </div>

      <StickyBar>
        <Button type="submit" size="lg" className="w-full">
          Создать проект
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="mt-1 w-full"
          onClick={() => router.push("/projects")}
        >
          Отмена
        </Button>
      </StickyBar>
    </form>
  );
}
