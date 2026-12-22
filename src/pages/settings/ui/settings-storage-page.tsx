"use client";

import { useSettingsStore } from "@/entities/settings/model/store";
import { useAuditStore } from "@/entities/audit/model/store";
import {
  ARCHIVE_RETENTION_LABELS,
  TEMP_FILES_RETENTION_LABELS,
  type ArchiveRetention,
  type TempFilesRetention,
} from "@/entities/settings/model/types";
import { Card } from "@/shared/ui/card";
import { Field, Select } from "@/shared/ui/field";
import { InfoNote } from "@/shared/ui/info-note";
import { PageHeading } from "@/shared/ui/page-heading";

export function SettingsStoragePage() {
  const archiveRetention = useSettingsStore((state) => state.archiveRetention);
  const tempFilesRetention = useSettingsStore((state) => state.tempFilesRetention);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const logAudit = useAuditStore((state) => state.log);

  const handleArchiveRetention = (value: ArchiveRetention) => {
    updateSettings({ archiveRetention: value });
    logAudit({
      category: "SETTINGS",
      title: "Изменён срок хранения архива",
      detail: ARCHIVE_RETENTION_LABELS[value],
    });
  };

  const handleTempRetention = (value: TempFilesRetention) => {
    updateSettings({ tempFilesRetention: value });
    logAudit({
      category: "SETTINGS",
      title: "Изменён срок хранения временных файлов",
      detail: TEMP_FILES_RETENTION_LABELS[value],
    });
  };

  return (
    <div className="space-y-4 pb-6 pt-5">
      <PageHeading
        title="Хранение и архив"
        description="Политика хранения архивных данных и временных файлов."
      />

      <Card className="p-4">
        <Field
          label="Хранить архивные проекты"
          htmlFor="settings-archive-retention"
          hint="Архивные проекты и связанные задачи сохраняются и доступны для восстановления."
        >
          <Select
            id="settings-archive-retention"
            value={archiveRetention}
            onChange={(event) => handleArchiveRetention(event.target.value as ArchiveRetention)}
          >
            {Object.entries(ARCHIVE_RETENTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card className="p-4">
        <Field
          label="Очищать временные файлы"
          htmlFor="settings-temp-retention"
          hint="Незавершённые загрузки, промежуточные файлы обработки и временный мусор."
        >
          <Select
            id="settings-temp-retention"
            value={tempFilesRetention}
            onChange={(event) => handleTempRetention(event.target.value as TempFilesRetention)}
          >
            {Object.entries(TEMP_FILES_RETENTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <InfoNote>
        Проекты и важные записи не удаляются сразу: они переходят в архив. Восстановление проекта
        возвращает его задачи и материалы после вашего подтверждения.
      </InfoNote>
    </div>
  );
}
