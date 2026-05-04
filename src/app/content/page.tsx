import {
  BrainCircuit,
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
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getDashboardOverview, listContentCatalog, listPlatformConnections } from "@/lib/supabase/repository";
import type { AnalysisStatus, PlatformFilter } from "@/lib/types";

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
  { label: "Todos", section: "all" as const },
  { label: "Reels", section: "reels" as const },
  { label: "Historias", section: "stories" as const },
  { label: "Carruseles", section: "carousel" as const },
] as const;


function normalizeSection(value: string | undefined): "all" | "reels" | "stories" | "carousel" {
  if (value === "all" || value === "stories" || value === "carousel") {
    return value;
  }
  if (value === "reels") {
    return value;
  }
  return "all";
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

function getContentHref({
  section,
  platform,
  connectionId,
  query,
  sort,
}: {
  section: "all" | "reels" | "stories" | "carousel";
  platform: PlatformFilter;
  connectionId: string | null;
  query: string;
  sort: "recent" | "top";
}) {
  const params = new URLSearchParams();

  if (section !== "all") {
    params.set("section", section);
  }

  if (platform !== "instagram") {
    params.set("platform", platform);
  }

  if (connectionId && connectionId !== "all") {
    params.set("connection", connectionId);
  }

  if (query.trim()) {
    params.set("q", query.trim());
  }

  if (sort !== "recent") {
    params.set("sort", sort);
  }

  const queryString = params.toString();
  return queryString ? `/content?${queryString}` : "/content";
}

function getFilterLinkClass(isActive: boolean) {
  return [
    "relative inline-flex items-center gap-1.5 pb-1 text-[11px] font-medium transition-colors",
    isActive ? "text-foreground" : "text-secondary hover:text-foreground",
  ].join(" ");
}

function ActiveUnderline() {
  return <span className="absolute inset-x-0 bottom-0 h-px bg-foreground" />;
}


function getPublishedAgeLabel(value: string) {
  const diffMs = Date.now() - new Date(value).getTime();
  const hours = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hours < 24) return `de ${hours} horas`;
  const days = Math.floor(hours / 24);
  return `de ${days} dias`;
}

function getAnalysisStatusLabel(status: AnalysisStatus, hasInsight: boolean) {
  if (hasInsight && status === "ready") return "Analizado";
  if (hasInsight && status === "fallback") return "Fallback";

  switch (status) {
    case "ready":
      return "Analizado";
    case "fallback":
      return "Fallback";
    case "failed":
      return "Fallo";
    default:
      return "Pendiente";
  }
}

function getAnalysisStatusClass(status: AnalysisStatus, hasInsight: boolean) {
  if (status === "fallback") {
    return "ds-status-pending";
  }

  if (hasInsight || status === "ready") {
    return "ds-status-ready";
  }

  if (status === "failed") {
    return "ds-status-failed";
  }

  return "bg-surface-elevated text-muted shadow-[var(--shadow-ring-light)]";
}


export default async function ContentPage({ searchParams }: PageProps) {
  await requireAllowedPageUser();

  const params = await searchParams;
  const selectedSection = normalizeSection(params.section);
  const selectedPlatform = normalizePlatform(params.platform);
  const selectedSort = normalizeSort(params.sort);
  const query = params.q ?? "";

  const allConnections = await listPlatformConnections({ includeDisconnected: false });
  const platformConnections =
    selectedPlatform === "all"
      ? []
      : allConnections.filter((connection) => connection.platform === selectedPlatform);
  const selectedConnectionId =
    params.connection === "all" || !params.connection
      ? "all"
      : resolvePreferredConnectionId(platformConnections, params.connection ?? null);
  const activeConnectionId = selectedConnectionId === "all" ? "all" : selectedConnectionId;

  const overview = await getDashboardOverview("month", selectedPlatform, activeConnectionId);
  const hasSetupIssues = overview.missingEnv.length > 0 || overview.setupIssues.length > 0;

  const items = await listContentCatalog({
    platform: selectedPlatform,
    connectionId: activeConnectionId,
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
                href={getContentHref({
                  section: tab.section,
                  platform: selectedPlatform,
                  connectionId: activeConnectionId,
                  query,
                  sort: selectedSort,
                })}
                className={getFilterLinkClass(isActive)}
              >
                {tab.label}
                {isActive ? <ActiveUnderline /> : null}
              </Link>
            );
          })}
        </div>

        {selectedPlatform === "instagram" && platformConnections.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <span className="text-[10.5px] font-medium text-secondary">Cuenta:</span>
            <Link
              href={getContentHref({
                section: selectedSection,
                platform: selectedPlatform,
                connectionId: "all",
                query,
                sort: selectedSort,
              })}
              className={getFilterLinkClass(activeConnectionId === "all")}
            >
              Todas
              {activeConnectionId === "all" ? <ActiveUnderline /> : null}
            </Link>
            {platformConnections.map((connection) => {
              const isActive = connection.id === activeConnectionId;
              return (
                <Link
                  key={connection.id}
                  href={getContentHref({
                    section: selectedSection,
                    platform: selectedPlatform,
                    connectionId: connection.id,
                    query,
                    sort: selectedSort,
                  })}
                  className={getFilterLinkClass(isActive)}
                >
                  {connection.accountUsername ??
                    connection.displayName ??
                    connection.accountExternalId}
                  {isActive ? <ActiveUnderline /> : null}
                </Link>
              );
            })}
          </div>
        ) : null}
      </section>

      {hasSetupIssues ? (
        <SetupChecklist missingEnv={overview.missingEnv} setupIssues={overview.setupIssues} />
      ) : null}


      <section className="animate-in delay-1">
        {visibleReels.length === 0 ? (
          <article className="ds-card rounded-[var(--r-lg)] p-6">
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
              const analysisLabel = getAnalysisStatusLabel(item.analysisStatus, Boolean(item.latestInsight));
              const analysisClass = getAnalysisStatusClass(item.analysisStatus, Boolean(item.latestInsight));

              return (
                <Link
                  key={item.id}
                  href={`/content/${item.id}`}
                  className="glass-panel group overflow-hidden rounded-[12px] transition-all hover:border-line-strong"
                >
                  <div className="relative aspect-[4/5] overflow-hidden bg-surface-elevated">
                    {item.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.thumbnailUrl}
                        alt={title}
                        className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-surface-elevated text-[11px] text-muted">
                        Sin preview
                      </div>
                    )}

                    <span className="absolute left-2 top-2 rounded-full border border-line bg-surface/90 backdrop-blur-sm px-2 py-0.5 text-[9px] text-foreground">
                      +{(engagement / 2).toFixed(1)}
                    </span>
                    <span className="absolute bottom-1.5 left-2 rounded-full border border-line bg-surface/90 backdrop-blur-sm px-2 py-0.5 text-[9px] text-foreground">
                      {ageLabel}
                    </span>
                    <span className="absolute right-2 top-2 rounded-full border border-line bg-surface/90 backdrop-blur-sm px-2 py-0.5 text-[9px] text-foreground">
                      #{index + 1}
                    </span>
                  </div>

                    <div className="space-y-1.5 p-2.5">
                      <p className="truncate text-[12px] font-medium text-foreground">{title}</p>
                      <div className="flex flex-wrap items-center gap-1">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] ${analysisClass}`}>
                          <BrainCircuit className="size-3" />
                          {analysisLabel}
                        </span>
                      </div>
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
