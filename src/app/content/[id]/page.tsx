import { AIAnalysisCard } from "@/components/ai-analysis-card";
import { ContentPreview } from "@/components/content-preview";
import { ReelTranscriptionCard } from "@/components/reel-transcription-card";
import { GlowingCard } from "@/components/ui/glowing-card";
import {
  buildMainMetricCards,
  buildSecondaryMetricGroups,
} from "@/lib/content-detail-metrics";
import { formatCompactNumber, formatDateTime } from "@/lib/format";
import { getContentKind, getContentPreviewAssets, getTranscriptTextAsset, isInstagramReelEligibleForTranscript } from "@/lib/content-media";
import { getPlatformLabel } from "@/lib/platforms";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { getContentDetail } from "@/lib/supabase/repository";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

export const dynamic = "force-dynamic";

function getAnalysisError(rawPayload: Record<string, unknown>) {
  const analysisError = rawPayload.analysisError;
  if (!analysisError || typeof analysisError !== "object") {
    return null;
  }

  const message = (analysisError as { message?: unknown }).message;
  return typeof message === "string" && message.trim() ? message : null;
}

export default async function ContentDetailPage({ params }: PageProps) {
  await requireAllowedPageUser();

  const { id } = await params;
  const detail = await getContentDetail(id);

  if (!detail) {
    notFound();
  }

  const latestSnapshot = detail.snapshots[0] ?? null;
  const mergedMetrics = latestSnapshot?.metrics ?? {};
  const mainMetricCards = buildMainMetricCards(mergedMetrics);
  const secondaryMetricGroups = buildSecondaryMetricGroups(mergedMetrics);
  const previewAssets = getContentPreviewAssets(detail.item);
  const contentKind = getContentKind(detail.item.platform, detail.item.rawPayload);
  const displayTitle =
    detail.item.title ?? detail.item.caption?.slice(0, 100) ?? "Contenido sin titulo";
  const transcriptAsset = getTranscriptTextAsset(detail.textAssets);
  const isTranscriptionEligible = isInstagramReelEligibleForTranscript(detail.item);
  const transcriptModel =
    detail.item.transcriptionModel ??
    (typeof transcriptAsset?.rawPayload?.model === "string" ? transcriptAsset.rawPayload?.model : null);
  const transcriptGeneratedAt =
    detail.item.transcriptionUpdatedAt ?? transcriptAsset?.updatedAt ?? null;
  const analysisError = getAnalysisError(detail.item.rawPayload);

  return (
    <div className="space-y-4 py-1">
      <section className="animate-in glass-panel rounded-[var(--r-lg)] p-5 sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 flex-1 gap-4">
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href="/content"
                  className="inline-flex items-center gap-1.5 text-[12px] text-muted transition hover:text-foreground"
                >
                  <ArrowLeft className="size-3.5" />
                  Biblioteca
                </Link>
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {getPlatformLabel(detail.item.platform)}
                </span>
                <span className="rounded-full border border-line bg-surface-elevated px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-muted">
                  {contentKind}
                </span>
              </div>

              <h1 className="text-[1.5rem] font-semibold tracking-[-0.04em] text-foreground sm:text-[1.9rem]">
                {displayTitle}
              </h1>
              <p className="text-[12px] text-muted">
                Publicado el {formatDateTime(detail.item.publishedAt)}
              </p>
            </div>
          </div>

          {detail.item.permalink ? (
            <a
              href={detail.item.permalink}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 rounded-[var(--r-sm)] border border-line px-4 py-2 text-[13px] text-muted transition hover:border-line-strong hover:text-foreground"
            >
              <span className="inline-flex items-center gap-2">
                Ver original
                <ExternalLink className="size-3.5" />
              </span>
            </a>
          ) : null}
        </div>
      </section>

      <div className="space-y-8">
        <div>
          <div className="mb-4 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
              Metricas principales
            </p>
          </div>
          
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {mainMetricCards.map((metric) => (
              <GlowingCard
                key={metric.key}
                label={metric.label}
                value={formatCompactNumber(metric.value)}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="mb-4 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-white/20" />
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
              Analisis secundario
            </p>
          </div>

          {secondaryMetricGroups.length === 0 ? (
            <p className="text-[13px] text-muted">Sin metricas almacenadas.</p>
          ) : (
            (() => {
              const secondaryCards = secondaryMetricGroups.flatMap((group) => group.cards);
              const isCarousel = contentKind === "Carrusel";

              if (isCarousel) {
                return (
                  <div
                    className="grid gap-3"
                    style={{ gridTemplateColumns: `repeat(${secondaryCards.length}, minmax(0, 1fr))` }}
                  >
                    {secondaryCards.map((card) => (
                      <GlowingCard
                        key={card.key}
                        label={card.label}
                        value={card.formattedValue}
                        size="sm"
                      />
                    ))}
                  </div>
                );
              }

              return (
                <div
                  className="grid gap-3"
                  style={{ gridTemplateColumns: `repeat(${secondaryCards.length}, minmax(0, 1fr))` }}
                >
                  {secondaryCards.map((card) => (
                    <GlowingCard
                      key={card.key}
                      label={card.label}
                      value={card.formattedValue}
                      size="sm"
                    />
                  ))}
                </div>
              );
            })()
          )}
        </div>
      </div>

      <section className="animate-in delay-1 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <article className="glass-panel rounded-[var(--r-lg)] p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
                Contenido
              </p>
              <p className="mt-2 text-[1.1rem] font-semibold tracking-[-0.03em] text-foreground">
                Vista del reel
              </p>
            </div>
            <span className="text-[12px] text-muted">
              {previewAssets.length} {previewAssets.length === 1 ? "asset" : "assets"}
            </span>
          </div>
          <ContentPreview assets={previewAssets} title={displayTitle} variant="portrait" layout={contentKind === "Carrusel" ? "carousel" : "grid"} />
        </article>

        <div className="space-y-8">
          <AIAnalysisCard
            insight={detail.insight}
            status={detail.item.analysisStatus}
            updatedAt={detail.insight?.updatedAt ?? detail.item.updatedAt}
            error={analysisError}
          />
          <ReelTranscriptionCard
            eligible={isTranscriptionEligible}
            status={detail.item.transcriptionStatus}
            model={transcriptModel}
            updatedAt={transcriptGeneratedAt}
            transcript={transcriptAsset?.content ?? null}
            error={detail.item.transcriptionError}
          />
        </div>
      </section>
    </div>
  );
}
