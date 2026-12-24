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
        description="Проверьте адрес или вернитесь к агенту — оттуда доступны задачи, проекты и контент."
        action={
          <Link href="/agent" className={buttonStyles({ size: "sm" })}>
            К агенту
          </Link>
        }
      />
    </div>
  );
}
