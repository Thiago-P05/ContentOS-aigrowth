// Optional Cloudflare Worker: scheduled only, no public fetch handler.
const worker = {
  async scheduled(_controller, env) {
    let origin;
    try {
      origin = new URL(env.APP_ORIGIN);
      if (origin.protocol !== "https:" || origin.username || origin.password ||
          origin.port || origin.pathname !== "/" || origin.search || origin.hash ||
          !env.CRON_SECRET || /[\r\n]/.test(env.CRON_SECRET)) throw new Error();
    } catch {
      throw new Error("tick: invalid configuration");
    }

    try {
      const response = await fetch(new URL("/api/sync/cron", origin), {
        method: "GET",
        headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
        redirect: "manual",
        signal: AbortSignal.timeout(310_000),
      });
      const status = response.status;
      await response.body?.cancel();
      if (status < 200 || status >= 300) throw new Error();
    } catch {
      // Never log the URL, header, body or upstream error.
      throw new Error("tick: request failed or returned non-2xx");
    }
  },
};

export default worker;
