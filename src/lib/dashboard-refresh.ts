/**
 * Next 16 can silently skip a client `router.refresh()` on streamed pages
 * (vercel/next.js#99028), which leaves the dashboard showing pre-sync data.
 * A navigation to a URL with a new search value always requests a fresh RSC
 * payload, so we use a short-lived internal marker to force it.
 *
 * The dashboard reads the marker to bypass its Redis read cache and clears it
 * from the address bar after the fresh render commits.
 */
export const DASHBOARD_SYNC_REFRESH_PARAM = "_sync";

const URL_BASE = "http://dashboard.local";

function toRelativeUrl(url: URL) {
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Adds/replaces the internal refresh marker, preserving the rest of the URL. */
export function buildDashboardSyncRefreshHref(
  href: string,
  nonce: string | number,
): string {
  const url = new URL(href, URL_BASE);
  url.searchParams.set(DASHBOARD_SYNC_REFRESH_PARAM, String(nonce));
  return toRelativeUrl(url);
}

/** Removes the internal marker; returned unchanged when it is not present. */
export function stripDashboardSyncRefreshParam(href: string): string {
  const url = new URL(href, URL_BASE);
  if (!url.searchParams.has(DASHBOARD_SYNC_REFRESH_PARAM)) {
    return href;
  }
  url.searchParams.delete(DASHBOARD_SYNC_REFRESH_PARAM);
  return toRelativeUrl(url);
}

type RefreshRouter = {
  refresh: () => void;
  replace: (href: string, options?: { scroll?: boolean }) => void;
};

/**
 * After a successful sync, prefer a real navigation over `router.refresh()`.
 * The marker makes the target URL unique, so Next cannot reuse a stale,
 * already-streamed Flight payload. Falls back to `refresh()` outside the
 * browser (tests/SSR).
 */
export function refreshDashboardAfterSync(
  router: RefreshRouter,
  currentHref: string | null,
  nonce: string | number = Date.now(),
): void {
  if (!currentHref) {
    router.refresh();
    return;
  }

  router.replace(buildDashboardSyncRefreshHref(currentHref, nonce), {
    scroll: false,
  });
}
