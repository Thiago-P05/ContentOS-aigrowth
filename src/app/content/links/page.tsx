import Link from "next/link";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { listTranscriptLinks } from "@/lib/transcript-links";
import { getContentPageDetail } from "@/lib/supabase/repository";
import { getTranscriptTextAsset } from "@/lib/content-media";
import { reviewTranscriptLink } from "./actions";

export const dynamic = "force-dynamic";
const pageSize = 6;

function Piece({ item, label }: { item: NonNullable<Awaited<ReturnType<typeof getContentPageDetail>>>["item"] | undefined; label: string }) {
  if (!item) return <p>Publicación no disponible</p>;
  return (
    <Link href={`/content/${item.id}`} target="_blank" rel="noopener" className="flex min-w-0 gap-3 rounded-lg border border-border p-3 hover:bg-surface-hover">
      {item.thumbnailUrl?.startsWith("https://") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-24 w-16 shrink-0 rounded object-cover" />
      ) : null}
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-muted-foreground">{label} · {item.platform}</p>
        <p className="line-clamp-2 break-words font-medium">{item.title || item.caption || "Ver publicación"}</p>
        <p className="text-xs text-muted-foreground">{new Date(item.publishedAt).toLocaleString("es-AR", { timeZone: "UTC" })} UTC · {item.durationSeconds == null ? "Sin duración" : item.durationSeconds + " s"}</p>
      </div>
    </Link>
  );
}

export default async function TranscriptLinks({ searchParams }: { searchParams: Promise<{ result?: string; page?: string }> }) {
  const user = await requireAllowedPageUser();
  const params = await searchParams;
  const page = Math.min(10000, Math.max(1, Math.floor(Number(params.page)) || 1));
  const data = await listTranscriptLinks(user.id, pageSize, (page - 1) * pageSize).catch(() => null);
  const ids = [...new Set(data?.pending.flatMap(p => [p.source_id, p.target_id]) ?? [])];
  const details = new Map(await Promise.all(ids.map(async id => [id, await getContentPageDetail(id)] as const)));
  const message = params.result === "approved" ? "Cambio aprobado." : params.result === "rejected" ? "Propuesta rechazada."
    : params.result ? "No se aplicó el cambio. Revisá si la propuesta sigue vigente." : null;
  return (
    <main className="mx-auto max-w-4xl space-y-5 py-4">
      <Link href="/content" className="text-sm text-muted-foreground hover:underline">← Biblioteca</Link>
      <h1 className="text-2xl font-semibold">Vínculos de transcripción</h1>
      <p className="text-sm text-muted-foreground">Abrí ambas publicaciones y compará el audio antes de aprobar. La duración y la fecha por sí solas no confirman que sean iguales.</p>
      {message ? <p role="status">{message}</p> : null}
      {!data ? <p role="alert">No se pudieron consultar los vínculos. Comprobá la conexión y la migración de Supabase.</p> : (
        <>
          <h2 className="font-semibold">Pendientes de tu aprobación</h2>
          {!data.pending.length ? <p>No hay propuestas pendientes en esta página.</p> : null}
          {data.pending.map(request => {
            const source = details.get(request.source_id);
            const target = details.get(request.target_id);
            const transcript = getTranscriptTextAsset(source?.textAssets ?? []);
            const linking = request.action === "link";
            return (
              <article key={request.id} className="space-y-4 rounded-xl border border-border bg-card p-4 text-sm">
                <h3 className="font-semibold">{linking ? "Compartir transcripción" : "Quitar vínculo"} · {request.client_id}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Piece item={source?.item} label="Original" />
                  <Piece item={target?.item} label="Destino" />
                </div>
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{request.reason}</p>
                <details>
                  <summary className="cursor-pointer">Leer transcripción del original</summary>
                  <p className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap">{transcript?.content || "Sin texto disponible"}</p>
                </details>
                <form action={reviewTranscriptLink} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="requestId" value={request.id} />
                  <button name="decision" value="reject" className="rounded border border-border px-3 py-2">Rechazar</button>
                  <button name="decision" value="approve" disabled={!source || !target || (linking && !transcript)}
                    className="rounded bg-primary px-3 py-2 font-medium text-primary-foreground disabled:opacity-50">
                    {linking ? "Aprobar vínculo" : "Aprobar desvinculación"}
                  </button>
                </form>
              </article>
            );
          })}
          <h2 className="font-semibold">Vínculos activos</h2>
          {!data.active.length ? <p>No hay vínculos activos en esta página.</p> : null}
          {data.active.map(pair => <div key={pair.target_id} className="flex flex-wrap gap-3 text-sm">
            <Link className="underline" href={`/content/${pair.source_id}`}>Original</Link> →
            <Link className="underline" href={`/content/${pair.target_id}`}>Destino</Link>
            <span>{new Date(pair.created_at).toLocaleDateString("es-AR")}</span>
          </div>)}
          <nav className="flex gap-4 text-sm underline">
            {page > 1 ? <Link href={`/content/links?page=${page - 1}`}>Anterior</Link> : null}
            {Math.max(data.active.length, data.pending.length) === pageSize ? <Link href={`/content/links?page=${page + 1}`}>Siguiente</Link> : null}
          </nav>
        </>
      )}
    </main>
  );
}
