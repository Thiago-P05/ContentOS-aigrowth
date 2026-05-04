"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCompactNumber, formatDateOnly, formatPercent } from "@/lib/format";
import { getContentKind } from "@/lib/content-media";
import { metricValue } from "@/lib/utils";
import type { ContentListItem } from "@/lib/types";

type SortKey = "views" | "engagement" | "comments";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "views", label: "Vistas" },
  { value: "engagement", label: "Engagement" },
  { value: "comments", label: "Comentarios" },
];

const TOP_N = 5;

function getKind(item: ContentListItem) {
  return getContentKind(item.platform, item.rawPayload);
}

function getViews(item: ContentListItem): number {
  return metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? 0;
}

function getComments(item: ContentListItem): number | null {
  return metricValue(item.latestMetrics, "comments") ?? null;
}

function getInteractions(item: ContentListItem): number | null {
  return metricValue(
    item.latestMetrics,
    "contentInteractions",
    "totalInteractions",
    "likes",
  );
}

function getEngagementRate(item: ContentListItem): number | null {
  const views = getViews(item);
  const interactions = getInteractions(item);
  if (!views || interactions == null) return null;
  return (interactions / views) * 100;
}

function sortItems(items: ContentListItem[], sort: SortKey): ContentListItem[] {
  return [...items].sort((a, b) => {
    if (sort === "views") return getViews(b) - getViews(a);
    if (sort === "comments") return (getComments(b) ?? -1) - (getComments(a) ?? -1);
    return (getEngagementRate(b) ?? -1) - (getEngagementRate(a) ?? -1);
  });
}

function KindBadge({ kind }: { kind: string }) {
  const k = kind.toLowerCase();
  if (k === "reel" || k === "video") return <Badge variant="default">{kind}</Badge>;
  if (k === "carrusel") return <Badge variant="secondary">{kind}</Badge>;
  return <Badge variant="outline">{kind}</Badge>;
}

function EngagementCell({ rate }: { rate: number | null }) {
  if (rate === null) return <span className="text-muted-foreground">—</span>;
  const isHigh = rate >= 5;
  const isLow = rate < 1;
  return (
    <span
      className={[
        "inline-flex items-center gap-1 font-mono tabular-nums",
        isHigh ? "text-success" : isLow ? "text-danger" : "text-foreground",
      ].join(" ")}
    >
      {isHigh ? <TrendingUp className="size-3.5" /> : isLow ? <TrendingDown className="size-3.5" /> : null}
      {formatPercent(rate)}
    </span>
  );
}

export function ContentDataTable({ items }: { items: ContentListItem[] }) {
  const [sort, setSort] = useState<SortKey>("views");

  const sorted = sortItems(items, sort).slice(0, TOP_N);

  return (
    <Card className="overflow-hidden">
      {/* Header row */}
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-2 sm:px-5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-secondary">
          Top {TOP_N}
        </span>

        {/* Sort — inline tabs with underline */}
        <div className="flex items-center gap-4">
          {SORT_OPTIONS.map((option) => {
            const isActive = sort === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setSort(option.value)}
                className={[
                  "relative pb-1 text-[12px] font-medium transition-colors",
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {option.label}
                {isActive && (
                  <span className="absolute inset-x-0 bottom-0 h-px bg-foreground" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Table */}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4 sm:pl-5">Contenido</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead className="text-right">Vistas</TableHead>
            <TableHead className="text-right">Interacciones</TableHead>
            <TableHead className="text-right">Comentarios</TableHead>
            <TableHead className="text-right">Engagement</TableHead>
            <TableHead className="hidden md:table-cell">Publicado</TableHead>
            <TableHead className="w-10 pr-4 sm:pr-5" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={8}
                className="h-24 text-center text-[13px] text-muted-foreground"
              >
                Sin contenido disponible.
              </TableCell>
            </TableRow>
          ) : (
            sorted.map((item) => {
              const views = getViews(item);
              const interactions = getInteractions(item);
              const comments = getComments(item);
              const engRate = getEngagementRate(item);
              const kind = getKind(item);
              const caption =
                item.caption ?? item.title ?? item.description ?? "Sin título";
              const displayCaption =
                caption.length > 55 ? caption.slice(0, 55) + "…" : caption;

              return (
                <TableRow key={item.id}>
                  {/* Thumbnail + caption */}
                  <TableCell className="pl-4 sm:pl-5">
                    <div className="flex items-center gap-3">
                      <div className="relative size-9 shrink-0 overflow-hidden rounded-md bg-surface-elevated">
                        {item.thumbnailUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.thumbnailUrl}
                            alt=""
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <span className="max-w-[180px] truncate text-[13px] font-medium text-foreground">
                        {displayCaption}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell>
                    <KindBadge kind={kind} />
                  </TableCell>

                  <TableCell className="text-right font-mono text-[13px] tabular-nums text-foreground">
                    {formatCompactNumber(views)}
                  </TableCell>

                  <TableCell className="text-right font-mono text-[13px] tabular-nums text-foreground">
                    {formatCompactNumber(interactions)}
                  </TableCell>

                  <TableCell className="text-right font-mono text-[13px] tabular-nums text-foreground">
                    {formatCompactNumber(comments)}
                  </TableCell>

                  <TableCell className="text-right text-[13px]">
                    <EngagementCell rate={engRate} />
                  </TableCell>

                  <TableCell className="hidden text-[12px] text-muted-foreground md:table-cell">
                    {formatDateOnly(item.publishedAt)}
                  </TableCell>

                  <TableCell className="pr-4 sm:pr-5">
                    <Link href={`/content/${item.id}`}>
                      <Button variant="ghost" size="icon" className="size-8">
                        <ArrowUpRight className="size-4" />
                        <span className="sr-only">Ver detalle</span>
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </Card>
  );
}
