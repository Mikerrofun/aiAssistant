"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Flag, FolderTree, Loader2 } from "lucide-react";
import { useAuditStore } from "@/entities/audit/model/store";
import { useProjectStore } from "@/entities/project/model/store";
import {
  PROJECT_LIFECYCLE_LABELS,
  PROJECT_PRIORITY_LABELS,
  sortProjectsByPriority,
  type ProjectLifecycle,
  type ProjectPriority,
} from "@/entities/project/model/types";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select, Textarea } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";
import { StickyBar } from "@/shared/ui/sticky-bar";

type FieldErrors = Partial<Record<"name" | "submit", string>>;

export function ProjectForm({ initialParentId }: { initialParentId?: string }) {
  const router = useRouter();
  const projects = useProjectStore((state) => state.projects);
  const loaded = useProjectStore((state) => state.loaded);
  const fetchProjects = useProjectStore((state) => state.fetchProjects);
  const createProject = useProjectStore((state) => state.createProject);
  const logAudit = useAuditStore((state) => state.log);

  const [parentId, setParentId] = useState(initialParentId ?? "");
  const [name, setName] = useState("");
  const [priority, setPriority] = useState<ProjectPriority>("P2");
  const [lifecycle, setLifecycle] = useState<ProjectLifecycle>(
    initialParentId ? "TEMPORARY" : "PERMANENT",
  );
  const [description, setDescription] = useState("");
  const [profile, setProfile] = useState("");
  const [roleSummary, setRoleSummary] = useState("");
  const [rules, setRules] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (!loaded) {
      void fetchProjects();
    }
  }, [loaded, fetchProjects]);

  const rootProjects = useMemo(
    () =>
      sortProjectsByPriority(
        projects.filter((project) => project.parentId === null && !project.archived),
      ),
    [projects],
  );

  const isSubproject = Boolean(parentId);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    if (!name.trim()) {
      setErrors({ name: "Укажите название проекта" });
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const created = await createProject({
        parentId: parentId || null,
        name,
        description,
        profile,
        roleSummary,
        rules,
        priority,
        lifecycle,
      });
      logAudit({
        category: "PROJECT",
        title: isSubproject ? "Создан подпроект" : "Создан проект",
        detail: `«${created.name}»`,
      });
      router.push(`/projects/${created.id}`);
    } catch (caught) {
      setErrors({
        submit: caught instanceof Error ? caught.message : "Не удалось создать проект",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      className="flex min-h-full flex-col pt-5"
    >
      <div className="flex-1 space-y-5">
        <PageHeading
          title={isSubproject ? "Новый подпроект" : "Новый проект"}
          description="Название, приоритет и краткий профиль помогут ассистенту точно относить задачи и материалы."
        />

        <div className="space-y-4">
          <Field
            label="Родительский проект"
            htmlFor="project-parent"
            optional
            hint="Если направление относится к одному из 7 базовых проектов, создайте подпроект."
          >
            <Select
              id="project-parent"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              leadingIcon={<FolderTree />}
            >
              <option value="">Корневой проект (уровень 1)</option>
              {rootProjects.map((root) => (
                <option key={root.id} value={root.id}>
                  [{root.priority}] {root.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Название" htmlFor="project-name" error={errors.name}>
            <Input
              id="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={isSubproject ? "Например, ЭДАС или Премия «ПЕРВЫЙ»" : "Например, Новое направление"}
              invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "project-name-error" : undefined}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Приоритет" htmlFor="project-priority">
              <Select
                id="project-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value as ProjectPriority)}
                leadingIcon={<Flag />}
              >
                {Object.entries(PROJECT_PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Режим" htmlFor="project-lifecycle">
              <Select
                id="project-lifecycle"
                value={lifecycle}
                onChange={(event) => setLifecycle(event.target.value as ProjectLifecycle)}
              >
                {Object.entries(PROJECT_LIFECYCLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Описание" htmlFor="project-description" optional>
            <Textarea
              id="project-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Чем занимается проект и какие у него цели"
              rows={2}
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
              rows={3}
            />
          </Field>

          <Field label="Роль Ольги и ключевые роли" htmlFor="project-role" optional>
            <Textarea
              id="project-role"
              value={roleSummary}
              onChange={(event) => setRoleSummary(event.target.value)}
              placeholder="Например, руководитель проекта, внешний партнёр или координатор"
              rows={2}
            />
          </Field>

          <Field label="Правила и ограничения контура" htmlFor="project-rules" optional>
            <Textarea
              id="project-rules"
              value={rules}
              onChange={(event) => setRules(event.target.value)}
              placeholder="Например, не смешивать бюджеты, фиксировать предварительные условия"
              rows={2}
            />
          </Field>

          {errors.submit ? (
            <p role="alert" className="text-[13px] font-medium text-destructive">
              {errors.submit}
            </p>
          ) : null}

          <InfoNote>
            Глубина вложенности ограничена 2 уровнями: корневой проект → подпроект.
          </InfoNote>
        </div>
      </div>

      <StickyBar>
        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {isSubproject ? "Создать подпроект" : "Создать проект"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="mt-1 w-full"
          disabled={submitting}
          onClick={() => router.push(parentId ? `/projects/${parentId}` : "/projects")}
        >
          Отмена
        </Button>
      </StickyBar>
    </form>
  );
}
