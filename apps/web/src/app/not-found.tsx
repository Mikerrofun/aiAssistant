import Link from "next/link";
import { Compass } from "lucide-react";
import { buttonStyles } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeading } from "@/shared/ui/page-heading";

export default function NotFound() {
  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading title="Страница не найдена" />
      <EmptyState
        icon={<Compass />}
        title="Такого раздела нет"
        description="Проверьте адрес или вернитесь на главный экран — там собраны задачи, проекты и сводка."
        action={
          <Link href="/" className={buttonStyles({ size: "sm" })}>
            На главную
          </Link>
        }
      />
    </div>
  );
}
