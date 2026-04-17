"use client";

import { useEffect, useState } from "react";
import { formatDashboardMetricValue } from "@/lib/dashboard-metrics";

type GoalsDraft = {
  viewsTarget: string;
  followersTarget: string;
};

function GoalProgress({
  label,
  current,
  target,
  metricKey,
}: {
  label: string;
  current: number;
  target: number;
  metricKey: "views" | "follows";
}) {
  const rawProgress = target > 0 ? Math.max(0, Math.min(100, (current / target) * 100)) : 0;
  const displayProgress =
    rawProgress > 0 && rawProgress < 1 ? "<1%" : `${Math.round(rawProgress)}%`;

  return (
    <div className="flex w-full flex-col">
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        <p className="text-[12px] text-[#71717A]">{displayProgress}</p>
      </div>
      <p className="mb-3 text-[11px] font-mono tracking-tight text-secondary">
        {formatDashboardMetricValue(metricKey, current)} de {formatDashboardMetricValue(metricKey, target)}
      </p>
      <div className="h-[3px] w-full overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${rawProgress}%`, backgroundColor: "#3DD68C" }}
        />
      </div>
    </div>
  );
}

function normalizePositiveInteger(value: string, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.round(parsed);
  return rounded > 0 ? rounded : fallback;
}

function readStoredGoals(
  storageKey: string,
  defaultViewsTarget: number,
  defaultFollowersTarget: number,
) {
  if (typeof window === "undefined") {
    return {
      viewsTarget: defaultViewsTarget,
      followersTarget: defaultFollowersTarget,
    };
  }

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return {
        viewsTarget: defaultViewsTarget,
        followersTarget: defaultFollowersTarget,
      };
    }
    const parsed = JSON.parse(raw) as {
      viewsTarget?: unknown;
      followersTarget?: unknown;
      followsTarget?: unknown;
    };

    return {
      viewsTarget:
        typeof parsed.viewsTarget === "number" && parsed.viewsTarget > 0
          ? Math.round(parsed.viewsTarget)
          : defaultViewsTarget,
      followersTarget:
        typeof parsed.followersTarget === "number" && parsed.followersTarget > 0
          ? Math.round(parsed.followersTarget)
          : typeof parsed.followsTarget === "number" && parsed.followsTarget > 0
            ? Math.round(parsed.followsTarget)
            : defaultFollowersTarget,
    };
  } catch {
    return {
      viewsTarget: defaultViewsTarget,
      followersTarget: defaultFollowersTarget,
    };
  }
}

export function MonthGoalsCard({
  viewsValue,
  followersValue,
  defaultViewsTarget,
  defaultFollowersTarget,
  storageKey,
}: {
  viewsValue: number;
  followersValue: number;
  defaultViewsTarget: number;
  defaultFollowersTarget: number;
  storageKey: string;
}) {
  const persistentKey = `dashboard-month-goals:v1:${storageKey}`;
  const initialGoals = {
    viewsTarget: defaultViewsTarget,
    followersTarget: defaultFollowersTarget,
  };

  const [viewsTarget, setViewsTarget] = useState(initialGoals.viewsTarget);
  const [followersTarget, setFollowersTarget] = useState(initialGoals.followersTarget);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<GoalsDraft>({
    viewsTarget: String(initialGoals.viewsTarget),
    followersTarget: String(initialGoals.followersTarget),
  });

  useEffect(() => {
    const storedGoals = readStoredGoals(
      persistentKey,
      defaultViewsTarget,
      defaultFollowersTarget,
    );

    setViewsTarget(storedGoals.viewsTarget);
    setFollowersTarget(storedGoals.followersTarget);
    setDraft({
      viewsTarget: String(storedGoals.viewsTarget),
      followersTarget: String(storedGoals.followersTarget),
    });
  }, [persistentKey, defaultViewsTarget, defaultFollowersTarget]);

  function saveGoals() {
    const nextViews = normalizePositiveInteger(draft.viewsTarget, viewsTarget);
    const nextFollowers = normalizePositiveInteger(draft.followersTarget, followersTarget);

    setViewsTarget(nextViews);
    setFollowersTarget(nextFollowers);
    setDraft({
      viewsTarget: String(nextViews),
      followersTarget: String(nextFollowers),
    });

    window.localStorage.setItem(
      persistentKey,
      JSON.stringify({
        viewsTarget: nextViews,
        followersTarget: nextFollowers,
      }),
    );
  }

  function resetGoals() {
    setViewsTarget(defaultViewsTarget);
    setFollowersTarget(defaultFollowersTarget);
    setDraft({
      viewsTarget: String(defaultViewsTarget),
      followersTarget: String(defaultFollowersTarget),
    });
    window.localStorage.removeItem(persistentKey);
  }

  return (
    <article className="glass-panel flex flex-col justify-between rounded-[var(--r-lg)] p-5 sm:p-6 w-full h-full">
      <div>
        <p
          className="mb-8 text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: "#52525B", letterSpacing: "0.10em" }}
        >
          Metas del mes
        </p>
        <div className="flex w-full flex-col">
          <GoalProgress
            label="Views"
            current={viewsValue}
            target={viewsTarget}
            metricKey="views"
          />
          <div className="my-[18px] w-full" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
          <GoalProgress
            label="Seguidores"
            current={followersValue}
            target={followersTarget}
            metricKey="follows"
          />
        </div>
      </div>

      <div className="mt-8 flex w-full flex-col">
        <button
          type="button"
          onClick={() => setIsEditing((current) => !current)}
          className="w-full rounded-[8px] bg-transparent border px-3 py-2.5 text-[12px] font-medium transition"
          style={{ 
            borderColor: "rgba(255,255,255,0.06)", 
            color: "#71717A" 
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)";
            e.currentTarget.style.color = "#fff";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = "rgba(255,255,255,0.06)";
            e.currentTarget.style.color = "#71717A";
          }}
        >
          {isEditing ? "Ocultar editor de metas" : "Editar metas"}
        </button>

        {isEditing ? (
          <div className="mt-3 space-y-2.5">
            <label className="block text-[10px] uppercase tracking-[0.1em] text-muted">
              Meta de views
              <input
                type="number"
                min={1}
                step={1}
                value={draft.viewsTarget}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    viewsTarget: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded-[8px] border border-line bg-transparent px-2.5 py-2 text-[12px] text-foreground outline-none focus:border-line-strong"
              />
            </label>
            <label className="block text-[10px] uppercase tracking-[0.1em] text-muted">
              Meta de seguidores
              <input
                type="number"
                min={1}
                step={1}
                value={draft.followersTarget}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    followersTarget: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded-[8px] border border-line bg-transparent px-2.5 py-2 text-[12px] text-foreground outline-none focus:border-line-strong"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={saveGoals}
                className="flex-1 rounded-[8px] border border-line-strong bg-surface px-2.5 py-2 text-[11px] font-semibold text-foreground transition hover:bg-surface-hover"
              >
                Guardar metas
              </button>
              <button
                type="button"
                onClick={resetGoals}
                className="flex-1 rounded-[8px] border border-line px-2.5 py-2 text-[11px] font-medium text-secondary transition hover:border-line-strong hover:text-foreground"
              >
                Restablecer
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}
