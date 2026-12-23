"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Radio } from "lucide-react";
import { useMarketingStore } from "@/entities/marketing/model/store";
import { buttonStyles } from "@/shared/ui/button";
import { CardList } from "@/shared/ui/card";
import { ListRow } from "@/shared/ui/list-row";
import { PageHeading } from "@/shared/ui/page-heading";
import { SegmentedTabs } from "@/shared/ui/segmented-tabs";
import { DeferredIdeasTab } from "./deferred-ideas-tab";
import { IdeasTab } from "./ideas-tab";
import { PostsTab } from "./posts-tab";

type ContentTab = "ideas" | "deferred" | "drafts" | "approved";

export function ContentPage() {
  const ideas = useMarketingStore((state) => state.ideas);
  const posts = useMarketingStore((state) => state.posts);
  const sources = useMarketingStore((state) => state.sources);
  const lastDigestDate = useMarketingStore((state) => state.lastDigestDate);
  const [tab, setTab] = useState<ContentTab>("ideas");

  const { freshIdeas, deferredIdeas, drafts, approved, enabledSources } = useMemo(() => {
    return {
      freshIdeas: ideas.filter((idea) => idea.status === "IDEA"),
      deferredIdeas: ideas.filter((idea) => idea.status === "DEFERRED"),
      drafts: posts.filter((post) => post.status === "GENERATED"),
      approved: posts.filter((post) => post.status === "APPROVED"),
      enabledSources: sources.filter((source) => source.enabled).length,
    };
  }, [ideas, posts, sources]);

  return (
    <div className="space-y-5 pb-6 pt-5">
      <PageHeading
        title="Контент"
        description="Идеи для публикаций, черновики и обложки."
      />

      <Link
        href="/content/generate?mode=own"
        className={buttonStyles({ size: "lg", className: "w-full" })}
      >
        <Plus className="size-5" aria-hidden="true" />
        Создать по своим материалам
      </Link>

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

      <div key={tab} className="animate-fade-in">
        {tab === "ideas" ? <IdeasTab ideas={freshIdeas} lastDigestDate={lastDigestDate} /> : null}
        {tab === "deferred" ? <DeferredIdeasTab ideas={deferredIdeas} /> : null}
        {tab === "drafts" ? <PostsTab posts={drafts} variant="drafts" /> : null}
        {tab === "approved" ? <PostsTab posts={approved} variant="approved" /> : null}
      </div>
    </div>
  );
}
