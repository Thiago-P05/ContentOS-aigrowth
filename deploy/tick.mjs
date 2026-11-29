// Overlapping ticks are safe: the application holds a global sync lock.
// Never log credentials or response bodies, even on failures.
if (!process.env.CRON_SECRET) {
  console.error("tick: CRON_SECRET missing");
  process.exit(1);
}
async function tick() {
  try {
    const response = await fetch("http://app:3000/api/sync/cron", {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      signal: AbortSignal.timeout(310_000),
    });
    if (!response.ok) console.error(`tick: HTTP ${response.status}`);
    await response.body?.cancel();
  } catch {
    console.error("tick: request failed or timed out");
  }
}
void tick();
setInterval(() => void tick(), 60_000);
