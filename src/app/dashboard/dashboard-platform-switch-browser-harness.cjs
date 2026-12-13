/* Offline Chromium fixture for the dashboard platform switch.
 * Run: node src/app/dashboard/dashboard-platform-switch-browser-harness.cjs
 * Every request is intercepted in-process; no app server, auth or database is used.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright");

const src = path.resolve(__dirname, "../..");
const origin = "http://dashboard.test";

const METRIC_KEYS = [
  "views", "comments", "likes", "shares", "saves", "reach", "contentInteractions",
  "profileVisits", "linkClicks", "follows", "followerCount", "watchTimeMinutes",
  "averageViewDurationSeconds", "subscribersGained", "subscribersLost",
  "avgWatchTimeMs", "skipRate", "engagementRate", "likeRate", "commentRate",
  "shareRate", "saveRate", "profileCtr", "linkCtr", "followConversion",
  "avgViewsPerPiece", "subsPerThousandViews",
];

function emptyTotals() {
  return Object.fromEntries(METRIC_KEYS.map((key) => [key, null]));
}

function makeView(platform) {
  const views = { instagram: 111000, tiktok: 222000, youtube: 333000 }[platform];
  const label = platform[0].toUpperCase() + platform.slice(1);
  const totals = emptyTotals();
  totals.views = views;
  totals.follows = 10;
  const previousTotals = emptyTotals();
  previousTotals.views = views - 1000;
  const connection = {
    id: "connection-" + platform,
    platform,
    accountExternalId: "external-" + platform,
    accountUsername: "cuenta_" + platform,
    displayName: label,
    tokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scopes: [],
    status: "active",
    rawProfile: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  return {
    configured: true,
    missingEnv: [],
    setupIssues: [],
    generatedAt: "2026-12-13T10:00:00.000Z",
    selectedRange: "last30",
    selectedPlatform: platform,
    selectedConnectionId: connection.id,
    selectedAnchor: "2026-12-11",
    latestDataAnchor: "2026-12-11",
    availableConnections: [connection],
    allTimePublishedItems: 1,
    totals: {
      publishedItems: 1,
      analyzedItems: 1,
      totalViews: views,
      totalComments: 0,
      avgEngagementRate: null,
      avgWatchTimeMs: null,
    },
    performanceTotals: totals,
    monthPerformanceTotals: { ...totals },
    previousPeriodTotals: previousTotals,
    previousMonthTotals: { ...totals },
    performanceAvailability: { status: "ok", message: "" },
    platformBreakdown: [{ platform, count: 1 }],
    performanceSeries: [
      {
        bucketStart: "2026-12-01T00:00:00.000Z",
        bucketEnd: "2026-12-01T23:59:59.999Z",
        label: "01/12",
        publishedAt: "2026-12-01T00:00:00.000Z",
        isPending: false,
        hasObservedData: true,
        observedMetrics: ["views"],
        metrics: { views, follows: 10 },
      },
      {
        bucketStart: "2026-12-02T00:00:00.000Z",
        bucketEnd: "2026-12-02T23:59:59.999Z",
        label: "02/12",
        publishedAt: "2026-12-02T00:00:00.000Z",
        isPending: false,
        hasObservedData: true,
        observedMetrics: ["views"],
        metrics: { views: Math.round(views / 2), follows: 5 },
      },
    ],
    contentFormatPerformance: { views: [], comments: [], reach: [] },
    topContent: [
      {
        id: "item-" + platform,
        platform,
        publishedAt: "2026-12-01T12:00:00.000Z",
        title: "Post " + label,
        caption: "Post " + label,
        description: null,
        thumbnailUrl: null,
        latestMetrics: { views, likes: 1, comments: 0 },
        kind: platform === "tiktok" ? "Video" : "Reel",
      },
    ],
    recentComments: [],
    lastSyncRuns: [],
    followersLost: null,
    connectionViewTotals: [{ connectionId: connection.id, views }],
  };
}

const shims = {
  name: "dashboard-platform-switch-shims",
  setup(plugin) {
    plugin.onResolve({ filter: /^next\/(navigation|link|dynamic)$/ }, (args) => ({
      path: args.path,
      namespace: "next-shim",
    }));
    plugin.onResolve({ filter: /^dashboard-initial-view$/ }, () => ({
      path: "dashboard-initial-view",
      namespace: "dashboard-shim",
    }));
    plugin.onResolve({ filter: /^\.\/actions$/ }, (args) => {
      if (args.importer.endsWith("dashboard-client.tsx")) {
        return { path: "dashboard-actions", namespace: "dashboard-shim" };
      }
      return undefined;
    });
    plugin.onLoad({ filter: /.*/, namespace: "next-shim" }, (args) => {
      if (args.path === "next/navigation") {
        return {
          loader: "js",
          resolveDir: src,
          contents: `export const useRouter = () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} });
                     export const usePathname = () => window.location.pathname;
                     export const useSearchParams = () => new URLSearchParams(window.location.search);`,
        };
      }
      if (args.path === "next/link") {
        return {
          loader: "js",
          resolveDir: src,
          contents: `import React from "react";
            export default function Link({ href, children, prefetch, ...rest }) {
              return React.createElement("a", { href, ...rest }, children);
            }`,
        };
      }
      return {
        loader: "js",
        resolveDir: src,
        contents: `import React from "react";
          export default function dynamic(loader, options) {
            const Lazy = React.lazy(() => loader().then((mod) => ({ default: mod })));
            return function DynamicComponent(props) {
              const fallback = options && options.loading ? React.createElement(options.loading) : null;
              return React.createElement(React.Suspense, { fallback }, React.createElement(Lazy, props));
            };
          }`,
      };
    });
    plugin.onLoad({ filter: /^dashboard-initial-view$/, namespace: "dashboard-shim" }, () => ({
      loader: "js",
      contents: "export default " + JSON.stringify(makeView("instagram")) + ";",
    }));
    plugin.onLoad({ filter: /^dashboard-actions$/, namespace: "dashboard-shim" }, () => ({
      loader: "js",
      resolveDir: src,
      contents: `export async function loadDashboardView(request) {
        window.__dashboardRequests.push({ platform: request.platform, range: request.range });
        const delay = (window.__dashboardDelays || {})[request.platform] || 0;
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        const response = await fetch("/__dashboard_overview?platform=" + encodeURIComponent(request.platform));
        if (!response.ok) throw new Error("dashboard load failed");
        return response.json();
      }`,
    }));
  },
};

const ENTRY = `
  import { createRoot } from "react-dom/client";
  import { DashboardClient } from "@/app/dashboard/dashboard-client";
  import view from "dashboard-initial-view";

  window.__dashboardRequests = [];
  window.history.replaceState(null, "", "/dashboard?range=last30&platform=instagram");
  createRoot(document.getElementById("root")).render(
    <DashboardClient
      view={view}
      activePlatform="instagram"
      selectedRange="last30"
      requestedAnchor={null}
      requestedConnectionId={null}
    />
  );
`;

async function bundle() {
  const result = await build({
    stdin: {
      contents: ENTRY,
      resolveDir: __dirname,
      loader: "tsx",
      sourcefile: "dashboard-platform-switch-harness.tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform: "browser",
    format: "iife",
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [shims],
  });
  const js = result.outputFiles.find((file) => file.path.endsWith(".js")) ?? result.outputFiles[0];
  if (!js) throw new Error("esbuild returned no output files");
  return js.text;
}

async function measureSwitch(page, platformLabel, text) {
  await page.evaluate((target) => {
    window.__switchRenderMs = null;
    window.__switchClickAt = null;
    const onClick = () => {
      window.__switchClickAt = performance.now();
      document.removeEventListener("click", onClick, true);
    };
    document.addEventListener("click", onClick, true);
    const observer = new MutationObserver(() => {
      if (
        window.__switchClickAt !== null &&
        window.__switchRenderMs === null &&
        document.body.textContent?.includes(target)
      ) {
        window.__switchRenderMs = performance.now() - window.__switchClickAt;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }, text);
  await page.getByRole("link", { name: platformLabel, exact: true }).click();
  await page.waitForFunction(() => window.__switchRenderMs !== null);
  return page.evaluate(() => window.__switchRenderMs);
}

async function main() {
  const appJs = await bundle();

  const browser = await chromium.launch({ timeout: 10000 });
  const results = {};
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      timezoneId: "UTC",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(5000);
    const pageErrors = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
      console.error("[pageerror]", error);
    });
    page.on("console", (message) => {
      if (message.type() === "error") console.error("[console]", message.text());
    });


  let reloadCount = 0;
  async function loadFresh(page) {
    // Park the pointer off the filter bar: a stationary cursor would fire
    // pointerenter after navigation and warm a platform behind the test's back.
    await page.mouse.move(0, 0);
    reloadCount += 1;
    await page.goto(origin + "/?reload=" + reloadCount);
    await page.getByText("Post Instagram", { exact: true }).waitFor();
    await page.mouse.move(0, 0);
    await page.evaluate(
      () => new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
      ),
    );
    await page.waitForTimeout(300);
  }

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === "/") {
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;width:1280px"><div id="root"></div><script defer src="/app.js"></script></body></html>',
        });
      }
      if (url.origin === origin && url.pathname === "/app.js") {
        return route.fulfill({ contentType: "text/javascript", body: appJs });
      }
      if (url.origin === origin && url.pathname === "/__dashboard_overview") {
        return route.fulfill({ json: makeView(url.searchParams.get("platform")) });
      }
      return route.abort();
    });

    await loadFresh(page);
    results.initialRequests = await page.evaluate(() => window.__dashboardRequests.length);

    // Intent prefetch: hover starts one request; clicking reuses it.
    await page.getByRole("link", { name: "TikTok", exact: true }).hover();
    await page.waitForFunction(() => window.__dashboardRequests.length === 1);
    await page.waitForTimeout(150);
    const hoverRequests = await page.evaluate(() => window.__dashboardRequests.length);
    const afterHover = await page.evaluate(() => window.__dashboardRequests.slice());
    const cachedTikTokMs = await measureSwitch(page, "TikTok", "Post Tiktok");
    results.hoverPrefetchRequests = hoverRequests;
    results.hoverRequestPlatforms = afterHover.map((entry) => entry.platform);
    results.cachedTikTokSwitchMs = Number(cachedTikTokMs.toFixed(2));
    results.requestsAfterCachedTikTok = await page.evaluate(() => window.__dashboardRequests.length);
    results.urlAfterTikTok = await page.evaluate(() => window.location.pathname + window.location.search);
    assert.equal(results.requestsAfterCachedTikTok, 1, "cached switch must not refetch");
    assert.ok(cachedTikTokMs < 250, "cached platform switch should render in <250ms");

    // Switching back to the server-seeded platform is also cache-only.
    const cachedInstagramMs = await measureSwitch(page, "Instagram", "Post Instagram");
    results.cachedInstagramSwitchMs = Number(cachedInstagramMs.toFixed(2));
    results.requestsAfterCachedInstagram = await page.evaluate(() => window.__dashboardRequests.length);
    assert.equal(results.requestsAfterCachedInstagram, 1);

    // Cold switch: one request (150ms simulated) and no hover warming.
    await loadFresh(page);
    await page.evaluate(() => {
      window.__dashboardRequests.length = 0;
      window.__dashboardDelays = { tiktok: 150 };
    });
    const uncachedTikTokMs = await measureSwitch(page, "TikTok", "Post Tiktok");
    results.uncachedTikTokSwitchMs = Number(uncachedTikTokMs.toFixed(2));
    results.uncachedRequests = await page.evaluate(() => window.__dashboardRequests.length);
    assert.equal(results.uncachedRequests, 1);

    // Reload to clear the client cache: the race needs two uncached requests.
    await loadFresh(page);

    // Race: a slow TikTok response must not overwrite a faster YouTube one.
    await page.evaluate(() => {
      window.__dashboardRequests.length = 0;
      window.__dashboardDelays = { tiktok: 220, youtube: 40 };
    });
    await page.getByRole("link", { name: "TikTok", exact: true }).click();
    await page.waitForFunction(() =>
      window.__dashboardRequests.some((entry) => entry.platform === "tiktok"),
    );
    await page.getByRole("link", { name: "YouTube", exact: true }).click();
    await page.getByText("Post Youtube", { exact: true }).waitFor();
    await page.waitForTimeout(300);
    results.race = {
      requests: await page.evaluate(() => window.__dashboardRequests.map((entry) => entry.platform)),
      finalText: await page.evaluate(() => document.body.textContent?.includes("Post Youtube")),
      leakTikTok: await page.evaluate(() => document.body.textContent?.includes("Post Tiktok")),
      active: await page.evaluate(
        () => [...document.querySelectorAll('a[aria-current="page"]')].map((element) => element.textContent?.trim()).filter((text) => ["Instagram", "TikTok", "YouTube"].includes(text)),
      ),
      url: await page.evaluate(() => window.location.pathname + window.location.search),
    };
    assert.deepEqual([...results.race.requests].sort(), ["tiktok", "youtube"]);
    assert.equal(results.race.finalText, true);
    assert.equal(results.race.leakTikTok, false, "a stale platform response must not render");
    assert.deepEqual(results.race.active, ["YouTube"]);
    assert.match(results.race.url, /platform=youtube/);

    // Reload again to test a pending switch from the server-seeded platform.
    await loadFresh(page);
    await page.evaluate(() => {
      window.__dashboardRequests.length = 0;
      window.__dashboardDelays = { tiktok: 250 };
    });
    await page.getByRole("link", { name: "TikTok", exact: true }).click();
    await page.waitForFunction(() =>
      window.__dashboardRequests.some((entry) => entry.platform === "tiktok"),
    );
    await page.waitForTimeout(60);
    results.pending = {
      activeBeforeResponse: await page.evaluate(
        () => [...document.querySelectorAll('a[aria-current="page"]')].map((element) => element.textContent?.trim()).filter((text) => ["Instagram", "TikTok", "YouTube"].includes(text)),
      ),
      showsOldPlatform: await page.evaluate(() => document.body.textContent?.includes("Post Instagram")),
      showsNewPlatform: await page.evaluate(() => document.body.textContent?.includes("Post Tiktok")),
      urlBeforeResponse: await page.evaluate(() => window.location.pathname + window.location.search),
    };
    assert.deepEqual(results.pending.activeBeforeResponse, ["Instagram"]);
    assert.equal(results.pending.showsOldPlatform, true);
    assert.equal(results.pending.showsNewPlatform, false);
    assert.match(results.pending.urlBeforeResponse, /platform=instagram/);

    await page.getByText("Post Tiktok", { exact: true }).waitFor();
    results.pending.urlAfterResponse = await page.evaluate(() => window.location.pathname + window.location.search);
    results.pageErrors = pageErrors;
    assert.equal(pageErrors.length, 0, pageErrors.join(" | "));

    console.log(JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});