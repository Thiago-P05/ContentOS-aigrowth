import {
  ContentMetricDualTrend,
} from "@/components/content-metric-dual-trend";
import { ContentPreview } from "@/components/content-preview";
import {
  buildMainMetricCards,
  buildSecondaryMetricGroups,
} from "@/lib/content-detail-metrics";
import { buildContentDetailTrendPoints } from "@/lib/content-detail-trends";
import { formatCompactNumber, formatDateTime } from "@/lib/format";
import { getContentKind, getContentPreviewAssets } from "@/lib/content-media";
import { getPlatformLabel } from "@/lib/platforms";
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

export default async function ContentDetailPage({ params }: PageProps) {
  const { id } = await params;
  const detail = await getContentDetail(id);

  if (!detail) {
    notFound();
  }

  const latestSnapshot = detail.snapshots[0] ?? null;
  const mergedMetrics = latestSnapshot?.metrics ?? {};
  const mainMetricCards = buildMainMetricCards(mergedMetrics);
  const secondaryMetricGroups = buildSecondaryMetricGroups(mergedMetrics);
  const trendPoints = buildContentDetailTrendPoints(
    detail.snapshots.map((snapshot) => ({
      capturedAt: snapshot.capturedAt,
      metrics: snapshot.metrics,
    })),
  );
  const previewAssets = getContentPreviewAssets(detail.item);
  const contentKind = getContentKind(detail.item.platform, detail.item.rawPayload);
  const displayTitle =
    detail.item.title ?? detail.item.caption?.slice(0, 100) ?? "Contenido sin titulo";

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
                <span className="rounded-full border border-line bg-white/[0.03] px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-muted">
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
          <ContentPreview assets={previewAssets} title={displayTitle} variant="portrait" />
        </article>

        <div className="space-y-4">
          <article className="glass-panel rounded-[var(--r-lg)] p-5 sm:p-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
              Metricas principales
            </p>
            <p className="mt-2 text-[1.1rem] font-semibold tracking-[-0.03em] text-foreground">
              Metricas
            </p>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-2">
              {mainMetricCards.map((metric) => (
                <div
                  key={metric.key}
                  className="rounded-[var(--r-md)] border border-line bg-surface-elevated px-4 py-4"
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
                    {metric.label}
                  </p>
                  <p className="mt-3 text-[1.55rem] font-semibold leading-none tracking-[-0.03em] text-foreground">
                    {formatCompactNumber(metric.value)}
                  </p>
                </div>
              ))}
            </div>
          </article>

          <ContentMetricDualTrend points={trendPoints} />
        </div>
      </section>

      <section className="animate-in delay-2">
        <article className="glass-panel rounded-[var(--r-lg)] p-5 sm:p-6">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
            Metricas secundarias
          </p>
          <p className="mt-2 text-[1.1rem] font-semibold tracking-[-0.03em] text-foreground">
            Detalle complementario
          </p>

          {secondaryMetricGroups.length === 0 ? (
            <p className="mt-5 text-[13px] text-muted">Sin metricas secundarias almacenadas.</p>
          ) : (
            <div className="mt-5 space-y-5">
              {secondaryMetricGroups.map((group) => (
                <section key={group.key} className="space-y-3">
                  <div className="flex items-center gap-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
                      {group.label}
                    </p>
                    <div className="h-px flex-1 bg-line" />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {group.cards.map((card) => (
                      <div
                        key={card.key}
                        className="rounded-[var(--r-md)] border border-line bg-surface px-3 py-3"
                      >
                        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-secondary">
                          {card.label}
                        </p>
                        <p className="mt-2 text-[1rem] font-medium leading-none tracking-[-0.02em] text-foreground">
                          {card.formattedValue}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
