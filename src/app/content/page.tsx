import {
  BrainCircuit,
  Eye,
  MessageCircle,
  Play,
} from "lucide-react";
import type * as React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { LibraryPlayButton } from "@/components/inline-player";
import { PublicationLink } from "@/components/publication-link";
import { getPlayback, getPublicationLink } from "@/lib/video-player";
import { ContentLibraryThumbnail } from "@/components/content-library-thumbnail";
import { ContentLibraryFilters } from "@/components/content-library-filters";
import { SetupChecklist } from "@/components/setup-checklist";
import { AnalyzeContentButton } from "@/components/analyze-content-button";
import { TranscribeContentButton } from "@/components/transcribe-content-button";
import { TranscriptReadyBadge } from "@/components/reel-transcription-card";
import {
  getLibraryItemComments as getItemComments,
  getLibraryItemEngagementRate as getItemEngagement,
  getLibraryItemReach as getItemReach,
  getLibraryItemViews as getItemViews,
} from "@/lib/content-library-metrics";
import { getMissingEnvKeys, hasInstagramLegacyConfig, hasSupabaseConfig } from "@/lib/env";
import { formatAccountName, formatCompactNumber, formatDateOnly } from "@/lib/format";
import {
  getContentKindLabel,
  getContentPreviewImageUrls,
  isVideoEligibleForTranscript,
  YOUTUBE_DURATION_CRITERION,
} from "@/lib/content-media";
import { isAnalysisProcessingStale } from "@/lib/content-analysis-agent";
import { isTranscriptionProcessingStale } from "@/lib/reel-transcription";
import {
  buildContentLibraryPageUrl,
  createContentLibraryFingerprint,
  getCanonicalContentLibrarySortRedirect,
  type ContentLibraryRange,
  type ContentLibrarySection,
} from "@/lib/content-library-pagination";
import { createServerTimer } from "@/lib/perf/server-timing";
import { getRangeStart } from "@/lib/dashboard-range";
import { normalizePlatformFilter } from "@/lib/platforms";
import { libraryAccountLabel, resolveLibraryAccount } from "@/lib/content-library-account";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { listPlatformConnections } from "@/lib/supabase/repository";
import { listContentLibraryPage } from "@/lib/supabase/read-repository";
import type { AnalysisStatus, PlatformFilter } from "@/lib/types";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    section?: string;
    platform?: string;
    connection?: string;
    q?: string;
    sort?: string;
    range?: string;
    cursor?: string;
    offset?: string;
  }>;
};

function normalizeSection(value: string | undefined): ContentLibrarySection {
  if (value === "all" || value === "videos" || value === "stories" || value === "carousel") {
    return value;
  }
  if (value === "reels") {
    return value;
  }
  return "all";
}

function normalizePlatform(value: string | undefined): PlatformFilter {
  if (!value) return "all";
  const normalized = normalizePlatformFilter(value);
  return normalized === "all" && value !== "all" ? "instagram" : normalized;
}

function normalizeLibraryRange(value: string | undefined): ContentLibraryRange {
  return value === "last30" || value === "last60" || value === "last90" ? value : "all";
}

function getLibraryPublishedAfter(range: ContentLibraryRange) {
  return getRangeStart(range)?.toISOString();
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
    case "processing":
      return "Procesando";
    case "failed":
      return "Fallo";
    default:
      return "Pendiente";
  }
}

function getAnalysisStatusVariant(
  status: AnalysisStatus,
  hasInsight: boolean,
): React.ComponentProps<typeof Badge>["variant"] {
  if (status === "fallback") return "warning";
  if (hasInsight || status === "ready") return "success";
  if (status === "failed") return "destructive";
  return "secondary";
}


export default async function ContentPage({ searchParams }: PageProps) {
  const timer = createServerTimer("content");

  await timer.timeAsync("auth", () => requireAllowedPageUser());

  const params = await searchParams;
  const selectedSection = normalizeSection(params.section);
  const selectedPlatform = normalizePlatform(params.platform);
  const selectedRange = normalizeLibraryRange(params.range);
  const query = params.q ?? "";
  // Skip getDashboardOverview (was loading full catalog + daily insights + all comments
  // only for setup flags). Connections without briefs; catalog with hard limit.
  const allConnections = await timer.timeAsync(
    "connections",
    () =>
      listPlatformConnections({
        includeDisconnected: false,
        includeBriefs: false,
      }),
    (rows) => ({ count: rows.length }),
  );
  const platformConnections = allConnections.filter(
    (connection) => selectedPlatform === "all" || connection.platform === selectedPlatform,
  );
  const activeConnectionId = resolveLibraryAccount(platformConnections, params.connection);
  const accountLabel = activeConnectionId === "all" ? "all" : libraryAccountLabel(activeConnectionId);

  const pageFilters = {
    range: selectedRange,
    section: selectedSection,
    platform: selectedPlatform,
    connectionId: accountLabel,
    query,
  };
  const sortRedirect = getCanonicalContentLibrarySortRedirect(params.sort, pageFilters);
  if (sortRedirect) {
    redirect(sortRedirect);
  }

  const fingerprint = createContentLibraryFingerprint(pageFilters);
  const offset = Number(params.offset ?? 0);
  if (
    params.cursor !== undefined ||
    (params.connection && params.connection !== accountLabel) ||
    !Number.isSafeInteger(offset) || offset < 0 || offset > 2_147_483_000
  ) {
    redirect(buildContentLibraryPageUrl(pageFilters));
  }

  const page = await timer.timeAsync(
    "catalog",
    () =>
      listContentLibraryPage({
        platform: selectedPlatform,
        connectionId: activeConnectionId,
        query,
        publishedAfter: getLibraryPublishedAfter(selectedRange),
        section: selectedSection,
        cursor: null,
        offset,
        cursorFingerprint: fingerprint,
      }),
    (result) => ({ count: result.items.length, hasNextPage: Boolean(result.nextCursor) }),
  );

  const missingEnv = getMissingEnvKeys();
  const setupIssues: string[] = [];
  if (!hasSupabaseConfig()) {
    setupIssues.push(
      "Configura Supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY) para cargar la biblioteca.",
    );
  } else if (allConnections.length === 0 && !hasInstagramLegacyConfig()) {
    setupIssues.push("Conecta al menos una cuenta desde Account para habilitar la sincronizacion.");
  }
  const hasSetupIssues = missingEnv.length > 0 || setupIssues.length > 0;

  const visibleReels = page.items;
  const nextHref = page.nextOffset ? buildContentLibraryPageUrl(pageFilters, page.nextOffset) : null;

  timer.finish({
    platform: selectedPlatform,
    section: selectedSection,
    catalogRows: visibleReels.length,
    filteredRows: visibleReels.length,
    visibleRows: visibleReels.length,
    connections: allConnections.length,
    range: selectedRange,
  });

  return (
    <div className="space-y-3 py-1">
      <section className="ds-animate-in">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body-sm text-muted-foreground">Análisis del contenido sincronizado.</p>
          <Link href="/content/links" prefetch={false} className="text-sm font-medium text-sky-700 hover:underline dark:text-sky-300">
            Vínculos de transcripción
          </Link>
        </div>
        <div className="mt-3">
          <ContentLibraryFilters
            range={selectedRange}
            section={selectedSection}
            platform={selectedPlatform}
            connectionId={accountLabel}
            connections={allConnections.map((connection) => ({ id: libraryAccountLabel(connection.id), label: formatAccountName(connection.accountUsername ?? connection.displayName, connection.accountExternalId), platform: connection.platform }))}
            query={query}
          />
          {selectedPlatform === "youtube" ? (
            <p className="mt-2 text-caption text-muted-foreground" data-testid="youtube-duration-criterion">
              {YOUTUBE_DURATION_CRITERION}
            </p>
          ) : null}
        </div>
      </section>

      {hasSetupIssues ? (
        <SetupChecklist missingEnv={missingEnv} setupIssues={setupIssues} />
      ) : null}


      <section className="ds-animate-in ds-delay-1">
        {visibleReels.length === 0 ? (
          <article className="ds-card rounded-lg p-6">
            <p className="text-body text-muted-foreground">
              {nextHref
                ? "No hay coincidencias en este segmento. Carga más para continuar."
                : "No hay contenido disponible en esta seccion."}
            </p>
            {nextHref ? (
              <Link
                href={nextHref}
                className="mt-4 inline-flex text-body-sm font-medium text-primary underline-offset-4 hover:underline"
                aria-label="Cargar más contenido"
              >
                Cargar más
              </Link>
            ) : null}
          </article>
        ) : (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {visibleReels.map((item, index) => {
              const views = getItemViews(item);
              const reach = getItemReach(item);
              const comments = getItemComments(item);
              const engagement = getItemEngagement(item);
              const title = item.title ?? item.caption ?? "Contenido sin titulo";
              const kindLabel = getContentKindLabel(item);
              const ageLabel = getPublishedAgeLabel(item.publishedAt);
              const analysisLabel = getAnalysisStatusLabel(item.analysisStatus, item.hasInsight);
              const analysisVariant = getAnalysisStatusVariant(item.analysisStatus, item.hasInsight);
              const previewSources = getContentPreviewImageUrls({ ...item, permalink: null });
              const playback = getPlayback(item, true);
              const publicationLink = getPublicationLink(item);
              const canTranscribe = isVideoEligibleForTranscript(item);
              const showAnalyzeAction =
                item.analysisStatus === "pending" ||
                item.analysisStatus === "failed" ||
                isAnalysisProcessingStale(item);
              const showTranscribeAction = canTranscribe && item.transcriptionStatus !== "ready";

              return (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-float transition-all hover:bg-surface-elevated hover:shadow-card-full"
                >

                  {/* Thumbnail */}
                  <div
                    className={`relative overflow-hidden bg-surface-elevated ${
                      item.platform === "youtube" ? "aspect-video" : "aspect-[4/5]"
                    }`}
                  >
                    <Link href={`/content/${item.id}`} prefetch={false} aria-label={`Ver detalle de ${title}`} className="absolute inset-0">
                      <ContentLibraryThumbnail sources={previewSources} title={title} />
                    </Link>
                    {/* Overlays */}
                    <span className="pointer-events-none absolute left-2 top-2 rounded-md border border-border bg-card/90 backdrop-blur-sm px-2 py-0.5 text-micro text-success">
                      +{(engagement / 2).toFixed(1)}
                    </span>
                    <span className="pointer-events-none absolute bottom-2 left-2 rounded-md border border-border bg-card/90 backdrop-blur-sm px-2 py-0.5 text-micro text-muted-foreground">
                      {ageLabel}
                    </span>
                    <span className="pointer-events-none absolute right-2 top-2 rounded-md border border-border bg-card/90 backdrop-blur-sm px-2 py-0.5 text-micro text-muted-foreground">
                      #{index + 1}
                    </span>
                    {playback ? <LibraryPlayButton source={playback} title={title} /> : null}
                  </div>

                  <Link href={`/content/${item.id}`} prefetch={false} className="flex flex-1 flex-col">
                  {/* Info */}
                  <div className="flex flex-col gap-2 p-3">
                    <p className="truncate text-body-sm font-medium text-foreground">{title}</p>

                    {/* Status badges */}
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge variant={analysisVariant}>
                        <BrainCircuit />
                        {analysisLabel}
                      </Badge>
                      {item.transcriptionStatus === "ready" ? <TranscriptReadyBadge /> : null}
                      {item.linkedFromPlatform ? (
                        <span className="text-xs text-muted-foreground">Vinculado desde {item.linkedFromPlatform}</span>
                      ) : null}
                    </div>

                    {/* Metrics — 3 stat cards in a row */}
                    <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-border">
                      <div className="min-w-0 border-r border-border px-2 py-2">
                        <div className="flex min-w-0 items-center gap-1 text-micro text-muted-foreground">
                          <Play className="size-2.5 shrink-0" />
                          <span className="truncate">Views</span>
                        </div>
                        <p className="mt-1 text-body font-semibold tabular-nums text-foreground">
                          {formatCompactNumber(views)}
                        </p>
                      </div>
                      <div className="min-w-0 border-r border-border px-2 py-2">
                        <div className="flex min-w-0 items-center gap-1 text-micro text-muted-foreground">
                          <Eye className="size-2.5 shrink-0" />
                          <span className="truncate">Alcance</span>
                        </div>
                        <p className="mt-1 text-body font-semibold tabular-nums text-foreground">
                          {formatCompactNumber(reach)}
                        </p>
                      </div>
                      <div className="min-w-0 px-2 py-2">
                        <div className="flex min-w-0 items-center gap-1 text-micro text-muted-foreground">
                          <MessageCircle className="size-2.5 shrink-0" />
                          <span className="truncate">Comentarios</span>
                        </div>
                        <p className="mt-1 text-body font-semibold tabular-nums text-foreground">
                          {formatCompactNumber(comments)}
                        </p>
                      </div>
                    </div>

                    <p
                      className="text-label text-muted-foreground"
                      title={item.platform === "youtube" ? YOUTUBE_DURATION_CRITERION : undefined}
                    >
                      {kindLabel} · {formatDateOnly(item.publishedAt)}
                    </p>
                  </div>
                  </Link>
                  {publicationLink ? <PublicationLink key={publicationLink.url} {...publicationLink} /> : null}
                  {showAnalyzeAction || showTranscribeAction ? (
                    <div className="flex flex-row items-start gap-2 border-t border-border p-3">
                      {showAnalyzeAction ? (
                        <AnalyzeContentButton
                          contentId={item.id}
                          status={item.analysisStatus}
                          compact
                          canRetryProcessing={isAnalysisProcessingStale(item)}
                        />
                      ) : null}
                      {showTranscribeAction ? (
                        <TranscribeContentButton
                          youtubeId={item.platform === "youtube" ? item.externalId : undefined}
                          contentId={item.id}
                          status={item.transcriptionStatus}
                          eligible={canTranscribe}
                          compact
                          canRetryProcessing={isTranscriptionProcessingStale(item)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
              })}
            </div>
            {nextHref ? (
              <div className="mt-4 flex justify-center">
                <Link
                  href={nextHref}
                  className="inline-flex text-body-sm font-medium text-primary underline-offset-4 hover:underline"
                  aria-label="Cargar más contenido"
                >
                  Cargar más
                </Link>
              </div>
            ) : null}
          </>
        )}

      </section>
    </div>
  );
}
