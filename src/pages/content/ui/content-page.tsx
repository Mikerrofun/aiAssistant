"use client";

import { useState } from "react";
import Link from "next/link";
import { PenLine, Plus, Radio } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { IdeaCard } from "@/entities/marketing/ui/idea-card";
import { PostCard } from "@/entities/marketing/ui/post-card";
import { IdeaActions } from "@/features/marketing-ideas/ui/idea-actions";
import { formatLongDate } from "@/shared/lib/date";
import { buttonStyles } from "@/shared/ui/button";
import { CardList } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { InfoNote } from "@/shared/ui/info-note";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { SectionHeader } from "@/shared/ui/section-header";

type ContentTab = "ideas" | "deferred" | "drafts" | "approved";

export function ContentPage() {
  const ideas = useMarketingStore((state) => state.ideas);
  const posts = useMarketingStore((state) => state.posts);
  const sources = useMarketingStore((state) => state.sources);
  const lastDigestDate = useMarketingStore((state) => state.lastDigestDate);
  const [tab, setTab] = useState<ContentTab>("ideas");

  const freshIdeas = ideas.filter((idea) => idea.status === "IDEA");
  const deferredIdeas = ideas.filter((idea) => idea.status === "DEFERRED");
  const drafts = posts.filter((post) => post.status === "GENERATED");
  const approved = posts.filter((post) => post.status === "APPROVED");
  const enabledSources = sources.filter((source) => source.enabled).length;

  const createButton = (
    <Link
      href="/content/generate?mode=own"
      className={buttonStyles({ size: "lg", className: "w-full" })}
    >
      <Plus className="size-5" aria-hidden="true" />
      Создать по своим материалам
    </Link>
  );

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Контент"
        description="Идеи для публикаций, черновики и обложки."
      />

      {createButton}

      <CardList>
        <ListRow
          href="/content/sources"
          icon={<Radio />}
          title="Источники идей"
          subtitle={`Подключено ${enabledSources} из ${sources.length} · подборки Пн, Ср, Чт, Сб`}
        />
      </CardList>

      <SegmentedTabs
        scrollable
        ariaLabel="Материалы"
        items={[
          { value: "ideas", label: "Идеи", count: freshIdeas.length },
          { value: "deferred", label: "Отложено", count: deferredIdeas.length },
          { value: "drafts", label: "Черновики", count: drafts.length },
          { value: "approved", label: "Утверждено", count: approved.length },
        ]}
        value={tab}
        onChange={(value) => setTab(value as ContentTab)}
      />

      {tab === "ideas" ? (
        <section className="space-y-3">
          <SectionHeader
            title="Идеи от ИИ"
            subtitle="ИИ учитывает темы проектов, ваши прошлые публикации и свежие материалы из выбранных источников."
            action={
              <span className="whitespace-nowrap text-[12px] font-medium text-muted-foreground">
                {formatLongDate(lastDigestDate)}
              </span>
            }
          />
          {freshIdeas.length === 0 ? (
            <EmptyState
              icon={<PenLine />}
              title="Идей пока нет"
              description="Новая подборка придёт в одно из окон доставки: понедельник, среда, четверг или суббота с 08:00 до 09:00 МСК."
              action={
                <Link
                  href="/content/generate?mode=own"
                  className={buttonStyles({ variant: "primary-soft", size: "sm" })}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Создать из своих материалов
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {freshIdeas.map((idea) => (
                <IdeaCard key={idea.id} idea={idea} actions={<IdeaActions idea={idea} />} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === "deferred" ? (
        <section className="space-y-3">
          <SectionHeader
            title="Отложенные идеи"
            subtitle="Идея вернётся в первой позиции ближайшей подборки после выбранной даты."
          />
          {deferredIdeas.length === 0 ? (
            <EmptyState
              icon={<PenLine />}
              title="Отложенных идей нет"
              description="Отложите идею, чтобы вернуться к ней позже — она появится в ближайшей подборке с пометкой «Отложено вами»."
            />
          ) : (
            <div className="space-y-3">
              {deferredIdeas.map((idea) => (
                <IdeaCard
                  key={idea.id}
                  idea={idea}
                  deferred
                  actions={<IdeaActions idea={idea} deferred />}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === "drafts" ? (
        <section className="space-y-3">
          <SectionHeader
            title="Черновики"
            subtitle="Тексты и обложки, которые ждут вашей проверки и утверждения."
          />
          {drafts.length === 0 ? (
            <EmptyState
              icon={<PenLine />}
              title="Черновиков нет"
              description="Создайте публикацию из идеи, ссылки или своих материалов."
              action={
                <Link
                  href="/content/generate"
                  className={buttonStyles({ variant: "primary-soft", size: "sm" })}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Создать публикацию
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {drafts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === "approved" ? (
        <section className="space-y-3">
          <SectionHeader
            title="Утверждённые материалы"
            subtitle="Посты, одобренные вами. Автоматической публикации в каналы нет."
          />
          <InfoNote>
            Утверждённый пост остаётся в архиве материалов. Скопируйте текст и обложку из карточки
            и разместите публикацию вручную.
          </InfoNote>
          {approved.length === 0 ? (
            <EmptyState
              icon={<PenLine />}
              title="Утверждённых постов нет"
              description="Когда вы утвердите черновик, он появится в этом разделе."
            />
          ) : (
            <div className="space-y-2.5">
              {approved.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
