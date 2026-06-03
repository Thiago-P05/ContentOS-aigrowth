import { AudiencePanel } from "@/components/audience-panel";
import { PlatformIcon } from "@/components/platform-icon";
import { fetchInstagramAudienceOverview } from "@/lib/instagram-live";
import { normalizePlatformFilter, PLATFORM_OPTIONS } from "@/lib/platforms";
import { resolvePreferredConnectionId } from "@/lib/preferred-connection";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { listPlatformConnections } from "@/lib/supabase/repository";
import Link from "next/link";

export const dynamic = "force-dynamic";
type PageProps = {
  searchParams: Promise<{
    platform?: string;
    connection?: string;
  }>;
};

function getAudienceHref(platform: string, connectionId?: string | null) {
  const params = new URLSearchParams();

  if (platform !== "all") {
    params.set("platform", platform);
  }

  if (platform === "instagram" && connectionId) {
    params.set("connection", connectionId);
  }

  const query = params.toString();
  return query ? "/audience?" + query : "/audience";
}

export default async function AudiencePage({ searchParams }: PageProps) {
  await requireAllowedPageUser();

  const params = await searchParams;
  const selectedPlatform = normalizePlatformFilter(params.platform);
  const connections = await listPlatformConnections({ includeDisconnected: false });
  const availableConnections =
    selectedPlatform === "instagram"
      ? connections.filter((connection) => connection.platform === "instagram")
      : [];
  const selectedConnectionId = resolvePreferredConnectionId(
    availableConnections,
    params.connection ?? null,
  );
  let audience = null;
  let audienceError: string | null = null;

  if (selectedPlatform !== "tiktok") {
    try {
      audience = await fetchInstagramAudienceOverview(selectedConnectionId);
    } catch (error) {
      audienceError = error instanceof Error ? error.message : "Error al cargar datos de audiencia.";
      console.error("No se pudo cargar la audiencia de Instagram.", error);
    }
  }

  return (
    <div className="space-y-4 py-1">
      <section className="animate-in">
        <p className="font-mono text-[9px] uppercase tracking-[0.32em] text-muted">Publico</p>
        <h1 className="mt-2 text-[1.6rem] font-semibold tracking-[-0.04em] text-foreground">
          Audiencia y demografia
        </h1>
      </section>

      <section className="animate-in delay-1 flex flex-wrap gap-2">
        {PLATFORM_OPTIONS.filter((option) => option.value !== "all").map((option) => {
          const isActive = option.value === selectedPlatform;

          return (
            <Link
              key={option.value}
              href={getAudienceHref(option.value, null)}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[12px] transition ${
                isActive
                  ? "border-line-strong bg-surface-elevated text-foreground"
                  : "border-line bg-transparent text-muted hover:border-line-strong hover:text-foreground"
              }`}
            >
              <PlatformIcon platform={option.value} />
              {option.label}
            </Link>
          );
        })}
      </section>

      {selectedPlatform === "instagram" && availableConnections.length > 1 ? (
        <section className="animate-in delay-1 glass-panel rounded-[var(--r-md)] p-4">
          <div className="flex flex-col gap-3">
            <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
              Cuenta de Instagram
            </span>
            <div className="flex flex-wrap gap-2">
              <Link href={getAudienceHref(selectedPlatform, null)} className={`rounded-full border px-3.5 py-2 text-[12px] transition ${!selectedConnectionId ? "border-line-strong bg-accent-soft text-foreground" : "border-line bg-transparent text-muted hover:border-line-strong hover:text-foreground"}`}>
                Todas las cuentas
              </Link>
              {availableConnections.map((connection) => {
                const isActive = connection.id === selectedConnectionId;
                return (
                  <Link key={connection.id} href={getAudienceHref(selectedPlatform, connection.id)} className={`rounded-full border px-3.5 py-2 text-[12px] transition ${isActive ? "border-line-strong bg-accent-soft text-foreground" : "border-line bg-transparent text-muted hover:border-line-strong hover:text-foreground"}`}>
                    {connection.accountUsername ?? connection.displayName ?? connection.accountExternalId}
                  </Link>
                );
              })}
            </div>







          </div>
        </section>
      ) : null}


      <section className="animate-in delay-2">
        <AudiencePanel audience={audience} selectedPlatform={selectedPlatform} error={audienceError} />
      </section>
    </div>
  );
}

