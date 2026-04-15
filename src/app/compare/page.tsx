import { ContentPreview } from "@/components/content-preview";
import { formatCompactNumber, formatDateOnly } from "@/lib/format";
import { getContentKind, getContentPreviewAssets } from "@/lib/content-media";
import { getPlatformLabel } from "@/lib/platforms";
import { getContentDetail, listContentCatalog } from "@/lib/supabase/repository";
import { metricValue } from "@/lib/utils";
import Link from "next/link";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    id1?: string;
    id2?: string;
    id3?: string;
  }>;
};

function displayTitle(title: string | null, caption: string | null) {
  return title ?? caption?.slice(0, 72) ?? "Contenido sin titulo";
}

export default async function ComparePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const catalog = await listContentCatalog({
    platform: "instagram",
  });

  const selectedIds = [params.id1, params.id2, params.id3].filter(Boolean) as string[];
  const fallbackIds = catalog.slice(0, 2).map((item) => item.id);
  const ids = [...new Set(selectedIds.length >= 2 ? selectedIds : fallbackIds)].slice(0, 3);
  const selectedDetails = (
    await Promise.all(ids.map((id) => getContentDetail(id)))
  ).filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <div className="space-y-4 py-1">
      <section className="animate-in flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.32em] text-muted">
            Comparativa
          </p>
          <h1 className="mt-2 text-[1.6rem] font-semibold tracking-[-0.04em] text-foreground">
            Comparar piezas lado a lado
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-7 text-muted">
            Selecciona hasta tres piezas y compara preview, formato y metricas para ver que tipo
            de contenido tiene mejor rendimiento.
          </p>
        </div>
      </section>

      <section className="animate-in delay-1 glass-panel rounded-[var(--r-lg)] p-4 sm:p-5">
        <form className="grid gap-3 xl:grid-cols-[1fr_1fr_1fr_auto] xl:items-end">
          {[0, 1, 2].map((index) => (
            <label key={index} className="block">
              <span className="mb-2 block font-mono text-[9px] uppercase tracking-[0.22em] text-muted">
                Pieza {index + 1}
              </span>
              <select
                name={`id${index + 1}`}
                defaultValue={ids[index] ?? ""}
                className="w-full rounded-[var(--r-md)] border border-line bg-surface px-3.5 py-3 text-[13px] text-foreground outline-none transition focus:border-line-strong"
              >
                <option value="">Sin seleccionar</option>
                {catalog.map((item) => (
                  <option key={item.id} value={item.id}>
                    {displayTitle(item.title, item.caption)}
                  </option>
                ))}
              </select>
            </label>
          ))}

          <button
            type="submit"
            className="rounded-[var(--r-md)] border border-line-strong bg-white/[0.05] px-4 py-3 text-[13px] font-medium text-foreground transition hover:bg-white/[0.08]"
          >
            Comparar
          </button>
        </form>
      </section>

      {selectedDetails.length === 0 ? (
        <section className="animate-in delay-2 glass-panel rounded-[var(--r-lg)] p-6 sm:p-8">
          <div className="rounded-[var(--r-md)] border border-dashed border-line px-6 py-14 text-center text-[13px] text-muted">
            No hay suficientes piezas para comparar todavia.
          </div>
        </section>
      ) : (
        <section
          className={`animate-in delay-2 grid gap-4 ${
            selectedDetails.length >= 3 ? "2xl:grid-cols-3" : "xl:grid-cols-2"
          }`}
        >
          {selectedDetails.map((detail) => {
            const item = detail.item;
            const latestSnapshot = detail.snapshots[0] ?? null;
            const latestMetrics = latestSnapshot?.metrics ?? {};
            const previewAssets = getContentPreviewAssets(item);
            const contentKind = getContentKind(item.platform, item.rawPayload);
            const title = displayTitle(item.title, item.caption);

            return (
              <article
                key={item.id}
                className="glass-panel overflow-hidden rounded-[var(--r-lg)] p-5 sm:p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                        {getPlatformLabel(item.platform)}
                      </span>
                      <span className="rounded-full border border-line bg-white/[0.03] px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-muted">
                        {contentKind}
                      </span>
                    </div>
                    <h2 className="text-[1.25rem] font-semibold tracking-[-0.04em] text-foreground">
                      {title}
                    </h2>
                    <p className="mt-2 text-[12px] text-muted">{formatDateOnly(item.publishedAt)}</p>
                  </div>

                  <Link
                    href={`/content/${item.id}`}
                    className="shrink-0 rounded-[var(--r-sm)] border border-line px-3 py-2 text-[12px] text-muted transition hover:border-line-strong hover:text-foreground"
                  >
                    Ver detalle
                  </Link>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-4">
                  <div className="rounded-[var(--r-md)] border border-line bg-black/10 px-4 py-4">
                    <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">Views</p>
                    <p className="mt-2 font-[family:var(--font-cormorant)] text-[2rem] font-semibold leading-none text-foreground">
                      {formatCompactNumber(metricValue(latestMetrics, "views", "viewCount", "reach"))}
                    </p>
                  </div>
                  <div className="rounded-[var(--r-md)] border border-line bg-black/10 px-4 py-4">
                    <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">Reach</p>
                    <p className="mt-2 font-[family:var(--font-cormorant)] text-[2rem] font-semibold leading-none text-foreground">
                      {formatCompactNumber(metricValue(latestMetrics, "reach", "views", "viewCount"))}
                    </p>
                  </div>
                  <div className="rounded-[var(--r-md)] border border-line bg-black/10 px-4 py-4">
                    <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                      Comments
                    </p>
                    <p className="mt-2 font-[family:var(--font-cormorant)] text-[2rem] font-semibold leading-none text-foreground">
                      {formatCompactNumber(metricValue(latestMetrics, "comments"))}
                    </p>
                  </div>
                  <div className="rounded-[var(--r-md)] border border-line bg-black/10 px-4 py-4">
                    <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">Saves</p>
                    <p className="mt-2 font-[family:var(--font-cormorant)] text-[2rem] font-semibold leading-none text-foreground">
                      {formatCompactNumber(metricValue(latestMetrics, "saves"))}
                    </p>
                  </div>
                </div>

                <div className="mt-5">
                  <ContentPreview assets={previewAssets} title={title} />
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
