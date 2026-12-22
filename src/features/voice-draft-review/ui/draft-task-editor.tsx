"use client";

import type { Project } from "@/entities/project/model/types";
import {
  TASK_PRIORITY_LABELS,
  type TaskPriority,
  type VoiceDraftTask,
} from "@/entities/task/model/types";
import { Input, Select } from "@/shared/ui/field";

export function DraftTaskEditor({
  draft,
  index,
  projects,
  onChange,
}: {
  draft: VoiceDraftTask;
  index: number;
  projects: Project[];
  onChange: (patch: Partial<VoiceDraftTask>) => void;
}) {
  return (
    <div className="mt-2.5 space-y-2.5">
      <Input
        aria-label={`Название задачи ${index + 1}`}
        value={draft.title}
        onChange={(event) => onChange({ title: event.target.value })}
        placeholder="Название задачи"
        className="h-11"
      />
      <Select
        aria-label={`Проект задачи ${index + 1}`}
        value={draft.projectId ?? ""}
        onChange={(event) => onChange({ projectId: event.target.value || null })}
      >
        <option value="" disabled>
          Выберите проект
        </option>
        {projects.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-2">
        <Input
          type="date"
          aria-label={`Дата задачи ${index + 1}`}
          value={draft.dueDate}
          onChange={(event) => onChange({ dueDate: event.target.value })}
          className="h-11 pr-2.5"
        />
        <Input
          type="time"
          aria-label={`Время задачи ${index + 1}`}
          value={draft.dueTime ?? ""}
          onChange={(event) => onChange({ dueTime: event.target.value || null })}
          className="h-11 pr-2.5"
        />
      </div>
      <Select
        aria-label={`Приоритет задачи ${index + 1}`}
        value={draft.priority}
        onChange={(event) => onChange({ priority: event.target.value as TaskPriority })}
      >
        {Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
    </div>
  );
}
