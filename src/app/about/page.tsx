import { CalendarDays, FileText, FolderKanban, LayoutDashboard, Puzzle } from "lucide-react";
import type { Metadata } from "next";
import { BrandRing } from "@/components/app-shell";
import { DeployActions } from "./deploy-actions";
import { ThemeToggle } from "./theme-toggle";
import { VideoSlot } from "./video-slot";
import { parseYouTubeId } from "./youtube";

export const metadata: Metadata = {
  title: "CONTENT-OS",
  description: "Su sistema operativo de contenido opensource",
};

// Public page: static copy only. Never read accounts, content or the session here.
// Icons match the app's own navigation.
const FEATURES = [
  {
    name: "Dashboard",
    icon: LayoutDashboard,
    description: "Métricas agregadas, tendencias y comparación entre períodos de tus cuentas conectadas.",
  },
  {
    name: "Biblioteca",
    icon: FolderKanban,
    description: "Tus publicaciones sincronizadas, con filtros y detalle por pieza. Con tus claves de IA suma transcripción y análisis.",
  },
  {
    name: "Calendario",
    icon: CalendarDays,
    description: "Lo publicado y los guiones con fecha en una vista mensual. Cambiar una fecha no publica ni programa nada.",
  },
  {
    name: "Guiones",
    icon: FileText,
    description: "Editor de guiones con estados de trabajo configurables, en vista de lista o tablero.",
  },
  {
    name: "Agentes MCP",
    icon: Puzzle,
    description: "Tus agentes consultan datos y crean o editan guiones. No publican contenido ni administran cuentas.",
  },
];

export default function AboutPage() {
  // Inlined at build time: changing the video needs a rebuild.
  const videoId = parseYouTubeId(process.env.NEXT_PUBLIC_CONTENTOS_YOUTUBE_ID);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-16 sm:px-6 sm:pb-24">
      <header className="flex h-14 items-center justify-between border-b border-line">
        <p className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true">
            <BrandRing className="size-5" />
          </span>
          AI Growth
        </p>
        <ThemeToggle />
      </header>

      <main>
        <div className="@container pt-10 ds-animate-in motion-reduce:animate-none sm:pt-16">
          {/* A masthead: sized from the column so the single word always fills one line. */}
          <h1 className="whitespace-nowrap text-[16.6cqi] font-semibold leading-none tracking-[-0.06em]">
            CONTENT<span className="text-brand">-</span>OS
          </h1>
          <p className="mt-4 border-t border-line-strong pt-4 text-title text-muted-foreground sm:mt-6 sm:text-2xl">
            Su sistema operativo de contenido opensource
          </p>
        </div>

        <div className="mt-8 ds-animate-in ds-delay-2 motion-reduce:animate-none">
          <DeployActions />
        </div>

        <div className="mt-8 ds-animate-in ds-delay-4 motion-reduce:animate-none">
          <VideoSlot videoId={videoId} />
        </div>

        <section aria-labelledby="about-features" className="mt-16 sm:mt-24">
          <h2 id="about-features" className="ds-label pb-3">
            Qué incluye
          </h2>
          <ul className="border-t border-line-strong">
            {FEATURES.map(({ name, icon: Icon, description }) => (
              <li key={name} className="grid gap-2 border-b border-line py-5 sm:grid-cols-[14rem_1fr] sm:gap-6 sm:py-7">
                <h3 className="flex items-center gap-3 self-start text-title font-semibold tracking-snug">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {name}
                </h3>
                <p className="max-w-[52ch] text-lead leading-relaxed text-muted-foreground">{description}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
