import { formatDateTime } from "@/lib/format";
import type { TranscriptionStatus } from "@/lib/types";

type Props = {
  eligible: boolean;
  status: TranscriptionStatus;
  model: string | null;
  updatedAt: string | null;
  transcript: string | null;
  error: string | null;
};

function getStatusLabel(status: TranscriptionStatus) {
  switch (status) {
    case "ready": return "Lista";
    case "processing": return "Procesando";
    case "pending": return "Pendiente";
    case "failed": return "Fallida";
    default: return "Sin transcripcion";
  }
}

export function ReelTranscriptionCard({ eligible, status, model, updatedAt, transcript, error }: Props) {
  if (!eligible) {
    return null;
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-[#6df0d0]" />
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-secondary">
          Transcripcion
        </p>
      </div>

      <div className="glass-panel rounded-[var(--r-md)] px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <span className="rounded-full border border-line bg-surface-elevated px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-foreground">
            {getStatusLabel(status)}
          </span>
          {model ? <span>Modelo: {model}</span> : null}
          {updatedAt ? <span>Actualizada: {formatDateTime(updatedAt)}</span> : null}
        </div>

        {status === "ready" && transcript ? (
          <p className="mt-4 whitespace-pre-wrap text-[13px] leading-6 text-foreground">
            {transcript}
          </p>
        ) : null}

        {status === "pending" ? (
          <p className="mt-4 text-[13px] text-muted">
            El reel quedo marcado para transcripcion y se procesara en la sync automatica.
          </p>
        ) : null}

        {status === "processing" ? (
          <p className="mt-4 text-[13px] text-muted">
            La transcripcion se esta generando ahora mismo.
          </p>
        ) : null}

        {status === "failed" ? (
          <p className="mt-4 text-[13px] text-[#f4b8b8]">
            {error ?? "No se pudo generar la transcripcion de este reel."}
          </p>
        ) : null}
      </div>
    </div>
  );
}
