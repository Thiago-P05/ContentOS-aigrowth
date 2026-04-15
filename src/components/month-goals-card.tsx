"use client";

import { useState } from "react";
import { formatDashboardMetricValue } from "@/lib/dashboard-metrics";

type GoalsDraft = {
  viewsTarget: string;
  followersTarget: string;
};

function GoalDonut({
  label,
  current,
  target,
  metricKey,
  color,
  size = 132,
}: {
  label: string;
  current: number;
  target: number;
  metricKey: "views" | "follows";
  color: string;
  size?: number;
}) {
  const rawProgress = target > 0 ? Math.max(0, Math.min(100, (current / target) * 100)) : 0;
  const displayProgress =
    rawProgress > 0 && rawProgress < 1 ? "<1%" : `${Math.round(rawProgress)}%`;
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dash = (rawProgress / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <svg viewBox="0 0 80 80" className="shrink-0" style={{ width: size, height: size }}>
        <circle cx="40" cy="40" r={radius} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="6" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          transform="rotate(-90 40 40)"
        />
        <text
          x="40"
          y="44"
          textAnchor="middle"
          className="fill-white"
          style={{ fontSize: "12px", fontWeight: 700 }}
        >
          {displayProgress}
        </text>
      </svg>
      <p className="text-[12px] font-medium text-secondary">{label}</p>
      <p className="text-[10px] text-muted">
        {formatDashboardMetricValue(metricKey, current)} / {formatDashboardMetricValue(metricKey, target)}
      </p>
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
  const initialGoals = readStoredGoals(
    persistentKey,
    defaultViewsTarget,
    defaultFollowersTarget,
  );
  const [viewsTarget, setViewsTarget] = useState(initialGoals.viewsTarget);
  const [followersTarget, setFollowersTarget] = useState(initialGoals.followersTarget);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<GoalsDraft>({
    viewsTarget: String(initialGoals.viewsTarget),
    followersTarget: String(initialGoals.followersTarget),
  });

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
    <article className="glass-panel rounded-[16px] p-4 xl:min-h-[780px]">
      <p
        className="text-center text-[10px] font-semibold uppercase tracking-wide"
        style={{ color: "#71717A", letterSpacing: "0.11em" }}
      >
        Metas del mes
      </p>
      <div className="mt-6 flex flex-col items-center justify-center gap-8">
        <GoalDonut
          label="Views"
          current={viewsValue}
          target={viewsTarget}
          metricKey="views"
          color="var(--color-links)"
          size={132}
        />
        <GoalDonut
          label="Seguidores"
          current={followersValue}
          target={followersTarget}
          metricKey="follows"
          color="var(--color-follows)"
          size={132}
        />
      </div>

      <div className="mt-6 rounded-[12px] border border-line bg-surface-elevated/70 p-3">
        <button
          type="button"
          onClick={() => setIsEditing((current) => !current)}
          className="w-full rounded-[8px] border border-line px-3 py-2 text-[11px] font-medium text-secondary transition hover:border-line-strong hover:text-foreground"
        >
          {isEditing ? "Ocultar editor de metas" : "Editar metas del mes"}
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
