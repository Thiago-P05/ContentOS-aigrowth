import {
  ArrowUpRight,
  Clock3,
  Eye,
  Heart,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { SetupChecklist } from "@/components/setup-checklist";
import {
  buildLibraryViewsSeriesFromPerformance,
  buildLibrarySummary,
  getLibraryItemComments as getItemComments,
  getLibraryItemEngagementRate as getItemEngagement,
  getLibraryItemLikes as getItemLikes,
  getLibraryItemViews as getItemViews,
} from "@/lib/content-library-metrics";
import { formatCompactNumber, formatDateOnly } from "@/lib/format";
import { getContentKind } from "@/lib/content-media";
import { getPlatformLabel } from "@/lib/platforms";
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

const STYLE_CHIPS = ["Reel", "Thumbnail", "Todos", "Tactico", "Organico", "Pagado"] as const;

function getContentHref({
  section,
  platform,
  connectionId,
  sort,
  query,
}: {
  section: "all" | "reels" | "stories" | "carousel";
  platform: PlatformFilter;
  connectionId?: string | null;
  sort?: "top" | "recent";
  query?: string;
}) {
  const params = new URLSearchParams();
  params.set("section", section);
  if (platform !== "all") params.set("platform", platform);
  if (platform !== "all" && connectionId) params.set("connection", connectionId);
  if (sort && sort !== "top") params.set("sort", sort);
  if (query && query.trim()) params.set("q", query.trim());
  return `/content?${params.toString()}`;
}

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
  return value === "recent" ? "recent" : "top";
}

function getDisplayNameForConnection(connection: {
  accountUsername: string | null;
  displayName: string | null;
}) {
  return connection.accountUsername ?? connection.displayName ?? "Cuenta";
}

function getPublishedAgeLabel(value: string) {
  const diffMs = Date.now() - new Date(value).getTime();
  const hours = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hours < 24) return `de ${hours} horas`;
  const days = Math.floor(hours / 24);
  return `de ${days} dias`;
}

function Sparkline({
  values,
  color,
}: {
  values: number[];
  color: string;
}) {
  if (values.length <= 1) {
    return (
      <div className="flex h-[80px] items-center justify-center text-[11px] text-muted">
        Sin datos
      </div>
    );
  }

  const max = Math.max(...values, 1);
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * 100;
      const y = 85 - (value / max) * 70;
      return `${x},${Math.max(6, Math.min(85, y))}`;
    })
    .join(" ");

  return (
    <svg viewBox="0 0 100 90" className="h-[80px] w-full">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Ring({
  value,
  color,
  size = 92,
}: {
  value: number;
  color: string;
  size?: number;
}) {
  const normalized = Math.max(0, Math.min(100, Math.round(value)));
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dash = (normalized / 100) * circumference;

  return (
    <svg viewBox="0 0 70 70" className="shrink-0" style={{ width: size, height: size }}>
      <circle cx="35" cy="35" r={radius} fill="none" stroke="rgba(255,255,255,0.11)" strokeWidth="7" />
      <circle
        cx="35"
        cy="35"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference - dash}`}
        transform="rotate(-90 35 35)"
      />
      <text x="35" y="39" textAnchor="middle" className="fill-white" style={{ fontSize: "11px", fontWeight: 700 }}>
        {normalized}%
      </text>
    </svg>
  );
}

export default async function ContentPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const selectedSection = normalizeSection(params.section);
  const selectedPlatform = normalizePlatform(params.platform);
  const selectedSort = normalizeSort(params.sort);
  const query = params.q ?? "";

  const allConnections = await listPlatformConnections({ includeDisconnected: false });
  const availableConnections =
    selectedPlatform === "all"
      ? []
      : allConnections.filter((c) => c.platform === selectedPlatform);
  const selectedConnectionId = resolvePreferredConnectionId(
    availableConnections,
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
  const librarySummary = buildLibrarySummary(reels, 60);
  const totalViews = librarySummary.totalViews;
  const totalInteractions = librarySummary.totalInteractions;
  const avgViewsPerReel = librarySummary.avgViewsPerItem;
  const avgEngagement = librarySummary.weightedEngagementRate;
  const withDataCount = librarySummary.withDataCount;
  const withoutDataCount = librarySummary.withoutDataCount;
  const withDataPct = librarySummary.withDataPct;
  const dailyViewsSeries = buildLibraryViewsSeriesFromPerformance(
    overview.performanceSeries.map((point) => ({
      bucketStart: point.bucketStart,
      observedMetrics: point.observedMetrics,
      metrics: { views: point.metrics.views },
    })),
  );
  const viewsSeries = dailyViewsSeries.map((entry) => entry.value);
  const viewsSeriesLabel =
    dailyViewsSeries.length > 0
      ? `Ultimos ${dailyViewsSeries.length} dias observados`
      : "Sin historial";
  const analyzedLabel = `${librarySummary.latestItems.length}/60`;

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

      <section className="animate-in delay-1 glass-panel rounded-[12px] p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-[8px] border border-line bg-surface-elevated px-2 py-1 text-[10px] text-secondary">
            <Clock3 className="size-3" />
            Fecha
          </div>

          <div className="inline-flex items-center gap-1 rounded-[8px] border border-line px-2 py-1 text-[10px] text-secondary">
            <Sparkles className="size-3" />
            Ordenar por
          </div>

          {(["top", "recent"] as const).map((sort) => {
            const isActive = sort === selectedSort;
            return (
              <Link
                key={sort}
                href={getContentHref({
                  section: selectedSection,
                  platform: selectedPlatform,
                  connectionId: selectedConnectionId,
                  sort,
                  query,
                })}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-all ${
                  isActive
                    ? "border-line-strong bg-surface-elevated text-foreground"
                    : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                }`}
              >
                {sort === "top" ? "Mayor a menor" : "Reciente"}
              </Link>
            );
          })}

        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          {STYLE_CHIPS.map((chip, index) => (
            <span
              key={chip}
              className={`rounded-full border px-2 py-1 text-[10px] ${
                index === 0
                  ? "border-line-strong bg-surface-elevated text-foreground"
                  : "border-line text-secondary"
              }`}
            >
              {chip}
            </span>
          ))}
          <div className="mx-1 h-4 w-px bg-line" />

          {(["instagram", "tiktok"] as const).map((platform) => {
            const isActive = selectedPlatform === platform;
            return (
              <Link
                key={platform}
                href={getContentHref({
                  section: selectedSection,
                  platform,
                  connectionId: null,
                  sort: selectedSort,
                  query,
                })}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-all ${
                  isActive
                    ? "border-line-strong bg-surface-elevated text-foreground"
                    : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                }`}
              >
                {getPlatformLabel(platform)}
              </Link>
            );
          })}
          <Link
            href={getContentHref({
              section: selectedSection,
              platform: "all",
              connectionId: null,
              sort: selectedSort,
              query,
            })}
            className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-all ${
              selectedPlatform === "all"
                ? "border-line-strong bg-surface-elevated text-foreground"
                : "border-line text-secondary hover:border-line-strong hover:text-foreground"
            }`}
          >
            Todas
          </Link>

          {availableConnections.length > 0 ? (
            <>
              <div className="mx-1 h-4 w-px bg-line" />
              <Link
                href={getContentHref({
                  section: selectedSection,
                  platform: selectedPlatform,
                  connectionId: null,
                  sort: selectedSort,
                  query,
                })}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-all ${
                  !selectedConnectionId
                    ? "border-line-strong bg-surface-elevated text-foreground"
                    : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                }`}
              >
                Cuentas
              </Link>
              {availableConnections.slice(0, 3).map((connection) => {
                const isActive = selectedConnectionId === connection.id;
                return (
                  <Link
                    key={connection.id}
                    href={getContentHref({
                      section: selectedSection,
                      platform: selectedPlatform,
                      connectionId: connection.id,
                      sort: selectedSort,
                      query,
                    })}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-all ${
                      isActive
                        ? "border-line-strong bg-surface-elevated text-foreground"
                        : "border-line text-secondary hover:border-line-strong hover:text-foreground"
                    }`}
                  >
                    {getDisplayNameForConnection(connection)}
                  </Link>
                );
              })}
            </>
          ) : null}
        </div>
      </section>

      <section className="animate-in delay-2 grid gap-3 xl:grid-cols-[minmax(0,1fr)_250px]">
        {visibleReels.length === 0 ? (
          <article className="glass-panel rounded-[16px] p-6">
            <p className="text-[13px] text-muted">No hay reels para los filtros actuales.</p>
          </article>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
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

        <aside className="space-y-3">
          <article className="glass-panel rounded-[12px] p-3">
            <p className="text-[9px] uppercase tracking-[0.12em] text-muted">Resumen 60 reels</p>
            <div className="mt-2.5 flex items-center gap-2.5">
              <Ring value={withDataPct} color="var(--color-comments)" />
              <div className="space-y-1 text-[10px]">
                <p className="text-secondary">
                  Analizados
                  <span className="ml-1 text-white">{analyzedLabel}</span>
                </p>
                <p className="text-secondary">
                  Total views
                  <span className="ml-1 text-white">{formatCompactNumber(totalViews)}</span>
                </p>
                <p className="text-secondary">
                  Interacciones
                  <span className="ml-1 text-white">{formatCompactNumber(totalInteractions)}</span>
                </p>
                <p className="text-secondary">
                  Prom. views/reel
                  <span className="ml-1 text-white">{formatCompactNumber(avgViewsPerReel)}</span>
                </p>
              </div>
            </div>
          </article>

          <article className="glass-panel rounded-[12px] p-3">
            <p className="text-[9px] uppercase tracking-[0.12em] text-muted">Evolucion de views</p>
            <div className="mt-2 rounded-[10px] border border-line bg-[#080a0d] px-2 py-1.5">
              <Sparkline values={viewsSeries} color="#b48bff" />
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] text-muted">
              <span>{viewsSeriesLabel}</span>
              <span>{formatCompactNumber(totalViews)}</span>
            </div>
          </article>

          <article className="glass-panel rounded-[12px] p-3">
            <p className="text-[9px] uppercase tracking-[0.12em] text-muted">Engagement</p>
            <div className="mt-2 flex items-center justify-between">
              <div className="text-[10px] text-muted">
                <p>Avg rate</p>
                <p className="mt-0.5 text-[20px] font-semibold leading-none text-white">{avgEngagement.toFixed(1)}%</p>
              </div>
              <div className="flex gap-1.5">
                <Ring value={withDataPct} color="#4b7fff" size={56} />
                <Ring value={Math.max(0, 100 - withDataPct)} color="#21c9c1" size={56} />
              </div>
            </div>
            <div className="mt-2.5 space-y-1.5 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="text-muted">Analizados</span>
                <span className="text-secondary">{analyzedLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Con datos</span>
                <span className="text-secondary">{formatCompactNumber(withDataCount)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Sin datos</span>
                <span className="text-secondary">{formatCompactNumber(withoutDataCount)}</span>
              </div>
            </div>
          </article>
        </aside>
      </section>
    </div>
  );
}
