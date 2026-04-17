import {
  ArrowUpRight,
  Eye,
  Heart,
  MessageCircle,
} from "lucide-react";
import Link from "next/link";
import { SetupChecklist } from "@/components/setup-checklist";
import {
  getLibraryItemComments as getItemComments,
  getLibraryItemEngagementRate as getItemEngagement,
  getLibraryItemLikes as getItemLikes,
  getLibraryItemViews as getItemViews,
} from "@/lib/content-library-metrics";
import { formatCompactNumber, formatDateOnly } from "@/lib/format";
import { getContentKind } from "@/lib/content-media";
import { resolvePreferredConnectionId } from "@/lib/preferred-connection";
import { getDashboardOverview, listContentCatalog, listPlatformConnections } from "@/lib/supabase/repository";
import type { PlatformFilter } from "@/lib/types";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    section?: string;
    platform?: string;
    connection?: string;
    q?: string;
    sort?: string;
  }>;
};

const SECTION_TABS = [
  { label: "Dashboard", href: "/" },
  { label: "Todo", href: "/content?section=all", section: "all" as const },
  { label: "Reels", href: "/content?section=reels", section: "reels" as const },
  { label: "Historias", href: "/content?section=stories", section: "stories" as const },
  { label: "Carrusel", href: "/content?section=carousel", section: "carousel" as const },
] as const;


function normalizeSection(value: string | undefined): "all" | "reels" | "stories" | "carousel" {
  if (value === "all" || value === "stories" || value === "carousel") {
    return value;
  }
  return "reels";
}

function normalizePlatform(value: string | undefined): PlatformFilter {
  if (value === "all" || value === "instagram" || value === "tiktok") {
    return value;
  }
  return "instagram";
}

function normalizeSort(value: string | undefined) {
  return value === "top" ? "top" : "recent";
}


function getPublishedAgeLabel(value: string) {
  const diffMs = Date.now() - new Date(value).getTime();
  const hours = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hours < 24) return `de ${hours} horas`;
  const days = Math.floor(hours / 24);
  return `de ${days} dias`;
}


export default async function ContentPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const selectedSection = normalizeSection(params.section);
  const selectedPlatform = normalizePlatform(params.platform);
  const selectedSort = normalizeSort(params.sort);
  const query = params.q ?? "";

  const allConnections = await listPlatformConnections({ includeDisconnected: false });
  const selectedConnectionId = resolvePreferredConnectionId(
    selectedPlatform === "all"
      ? []
      : allConnections.filter((connection) => connection.platform === selectedPlatform),
    params.connection ?? null,
  );

  const overview = await getDashboardOverview("month", selectedPlatform, selectedConnectionId);
  const hasSetupIssues = overview.missingEnv.length > 0 || overview.setupIssues.length > 0;

  const items = await listContentCatalog({
    platform: selectedPlatform,
    connectionId: selectedConnectionId,
    query,
  });

  const reels = items.filter((item) => {
    const kind = getContentKind(item.platform, item.rawPayload);
    if (selectedSection === "all") {
      return true;
    }
    if (selectedSection === "reels") {
      return kind === "Reel" || item.platform === "tiktok";
    }
    if (selectedSection === "stories") {
      return (item.rawPayload.media_product_type as string | undefined) === "STORY";
    }
    if (selectedSection === "carousel") {
      return kind === "Carrusel";
    }
    return true;
  });

  const sortedReels = [...reels].sort((left, right) => {
    if (selectedSort === "recent") {
      return new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime();
    }
    return getItemViews(right) - getItemViews(left);
  });
  const visibleReels = sortedReels.slice(0, 18);

  return (
    <div className="space-y-3 py-1">
      <section className="animate-in">
        <p className="text-[12px] text-muted">Analisis profundo de tu cuenta de Instagram.</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SECTION_TABS.map((tab) => {
            const isActive = "section" in tab && tab.section === selectedSection;

            return (
              <Link
                key={tab.label}
                href={tab.href}
                className={`rounded-full border px-3 py-1 text-[10.5px] font-medium transition-all ${
                  isActive
                    ? "border-line-strong bg-surface-elevated text-foreground"
                    : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
      </section>

      {hasSetupIssues ? (
        <SetupChecklist missingEnv={overview.missingEnv} setupIssues={overview.setupIssues} />
      ) : null}


      <section className="animate-in delay-1">
        {visibleReels.length === 0 ? (
          <article className="glass-panel rounded-[16px] p-6">
            <p className="text-[13px] text-muted">No hay contenido disponible en esta seccion.</p>
          </article>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {visibleReels.map((item, index) => {
              const views = getItemViews(item);
              const likes = getItemLikes(item);
              const comments = getItemComments(item);
              const engagement = getItemEngagement(item);
              const title = item.title ?? item.caption ?? "Reel sin titulo";
              const ageLabel = getPublishedAgeLabel(item.publishedAt);

              return (
                <Link
                  key={item.id}
                  href={`/content/${item.id}`}
                  className="glass-panel group overflow-hidden rounded-[12px] transition-all hover:border-line-strong"
                >
                  <div className="relative aspect-[4/5] overflow-hidden bg-[#07090c]">
                    {item.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.thumbnailUrl}
                        alt={title}
                        className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.05),rgba(255,255,255,0))] text-[11px] text-muted">
                        Sin preview
                      </div>
                    )}

                    <span className="absolute left-2 top-2 rounded-full border border-line bg-black/65 px-2 py-0.5 text-[9px] text-white">
                      +{(engagement / 2).toFixed(1)}
                    </span>
                    <span className="absolute bottom-1.5 left-2 rounded-full border border-line bg-black/65 px-2 py-0.5 text-[9px] text-white">
                      {ageLabel}
                    </span>
                    <span className="absolute right-2 top-2 rounded-full border border-line bg-black/65 px-2 py-0.5 text-[9px] text-white">
                      #{index + 1}
                    </span>
                  </div>

                  <div className="space-y-1.5 p-2.5">
                    <p className="truncate text-[12px] font-medium text-foreground">{title}</p>
                    <div className="flex items-center gap-3 text-[10px] text-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="size-3" />
                        {formatCompactNumber(views)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="size-3" />
                        {formatCompactNumber(likes)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="size-3" />
                        {formatCompactNumber(comments)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] text-muted">
                      <span>{formatDateOnly(item.publishedAt)}</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#6df0d0]">
                        <ArrowUpRight className="size-3" />
                        {engagement.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

      </section>
    </div>
  );
}
