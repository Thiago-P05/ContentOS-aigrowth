import {
  formatDashboardMetricValue,
  getDashboardMetricDefinition,
} from "@/lib/dashboard-metrics";
import type {
  DashboardOverview,
  DashboardTrendMetricKey,
  Platform,
} from "@/lib/types";

export type DashboardStatCard = {
  key: DashboardTrendMetricKey;
  label: string;
  value: string;
  hint?: string;
  accentColor: string;
  comparison: { value: number; label?: string } | null;
};

type DashboardCardMetric = {
  key: DashboardTrendMetricKey;
  label: string;
  hint: string;
};

export const DASHBOARD_PLATFORM_CARDS: Record<Platform, DashboardCardMetric[]> = {
  instagram: [
    { key: "views", label: "Views", hint: "acumulado" },
    { key: "reach", label: "Alcance", hint: "acumulado" },
    { key: "contentInteractions", label: "Interacciones", hint: "acumulado" },
    { key: "profileVisits", label: "Visitas Perfil", hint: "acumulado" },
    { key: "engagementRate", label: "Engagement", hint: "del periodo" },
    { key: "profileCtr", label: "CTR Perfil", hint: "% del alcance" },
    { key: "linkClicks", label: "Link Clicks", hint: "acumulado" },
  ],
  tiktok: [
    { key: "views", label: "Views", hint: "acumulado" },
    { key: "likes", label: "Likes", hint: "acumulado" },
    { key: "shares", label: "Compartidos", hint: "acumulado" },
    { key: "engagementRate", label: "Engagement", hint: "del periodo" },
    { key: "likeRate", label: "Like Rate", hint: "del periodo" },
    { key: "shareRate", label: "Share Rate", hint: "del periodo" },
    { key: "saves", label: "Guardados", hint: "acumulado" },
  ],
  youtube: [
    { key: "views", label: "Views", hint: "acumulado" },
    { key: "watchTimeMinutes", label: "Tiempo visto", hint: "del periodo" },
    {
      key: "averageViewDurationSeconds",
      label: "Duracion media",
      hint: "del periodo",
    },
    { key: "subscribersGained", label: "Suscriptores ganados", hint: "del periodo" },
    { key: "subscribersLost", label: "Suscriptores perdidos", hint: "del periodo" },
    { key: "likes", label: "Likes", hint: "acumulado" },
    { key: "comments", label: "Comentarios", hint: "acumulado" },
  ],
};

type DashboardCardsSource = Pick<
  DashboardOverview,
  "performanceTotals" | "previousMonthTotals" | "previousPeriodTotals"
>;

const MONTH_COMPARISON_KEYS = new Set<DashboardTrendMetricKey>([
  "follows",
  "engagementRate",
  "profileCtr",
  "followConversion",
  "likeRate",
  "shareRate",
]);

/**
 * Builds the platform stat cards from an already scoped overview. Kept pure so
 * the server render and the client platform switch produce identical cards.
 */
export function buildDashboardCards(
  source: DashboardCardsSource,
  platform: Platform,
): DashboardStatCard[] {
  return DASHBOARD_PLATFORM_CARDS[platform].map((card) => {
    const current = source.performanceTotals[card.key];
    let comparison: { value: number; label?: string } | null = null;

    if (MONTH_COMPARISON_KEYS.has(card.key)) {
      const previousMonth = source.previousMonthTotals[card.key];
      if (
        typeof current === "number" &&
        Number.isFinite(current) &&
        current !== 0 &&
        typeof previousMonth === "number" &&
        Number.isFinite(previousMonth)
      ) {
        comparison = {
          value: previousMonth === 0 ? 100 : ((current - previousMonth) / previousMonth) * 100,
          label: "vs. mes ant.",
        };
      }
    } else {
      const previous = source.previousPeriodTotals[card.key];
      if (
        typeof current === "number" &&
        Number.isFinite(current) &&
        current !== 0 &&
        typeof previous === "number" &&
        Number.isFinite(previous)
      ) {
        comparison = {
          value: previous === 0 ? 100 : ((current - previous) / previous) * 100,
          label: "vs. periodo ant.",
        };
      }
    }

    return {
      key: card.key,
      label: card.label,
      hint: card.hint,
      value: formatDashboardMetricValue(card.key, current),
      accentColor: getDashboardMetricDefinition(card.key).color,
      comparison,
    };
  });
}
