"use client";

import { Check, Copy, Server } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";

const REPOSITORY_PATH = /^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9][A-Za-z0-9._-]{0,99}?)(?:\.git)?\/?$/;

type Repository = {
  url: string;
  name: string;
};

function parseRepository(value: string | undefined): Repository | null {
  const normalized = value?.trim();
  if (!normalized) return null;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "github.com" ||
    parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  const match = REPOSITORY_PATH.exec(parsed.pathname);
  if (!match) return null;

  const name = match[2].replace(/\.git$/, "");
  if (!name || name === "." || name === "..") return null;

  return { url: `https://github.com/${match[1]}/${name}`, name };
}

// The shared Button only draws a faint ring; this keeps focus obvious in both themes.
const FOCUS_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid";
const CTA_CLASS = `h-11 w-full rounded-full px-2 sm:w-auto sm:px-6 ${FOCUS_CLASS}`;

export function DeployActions() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const repository = parseRepository(process.env.NEXT_PUBLIC_REPOSITORY_URL);

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    toggle.current?.focus();
  };

  if (!repository) return null;

  const vercelUrl = `https://vercel.com/new/clone?repository-url=${encodeURIComponent(repository.url)}`;
  const vpsGuideUrl = repository.url;
  // Two separate blocks on purpose: nothing can be pasted through to `docker compose`
  // without stopping at the manual configuration in between.
  const prepareCommands = [
    `git clone ${repository.url}.git`,
    `cd ${repository.name}`,
    "cp .env.example .env",
    "chmod 600 .env",
  ].join("\n");
  const startCommands = ["docker compose up -d --build", "docker compose ps"].join("\n");

  return (
    <div onKeyDown={closeOnEscape}>
      <div data-slot="deploy-actions" className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
        <Button
          ref={toggle}
          type="button"
          className={CTA_CLASS}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <Server aria-hidden="true" />
          deploy in VPS
        </Button>
        <Button asChild variant="outline" className={CTA_CLASS}>
          <a href={vercelUrl} target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 16 16" className="size-3!" fill="currentColor" aria-hidden="true">
              <path d="M8 1 16 15H0z" />
            </svg>
            Deploy in Vercel
            <span className="sr-only"> (se abre en una pestaña nueva)</span>
          </a>
        </Button>
      </div>
      <p className="mt-3 text-body text-muted-foreground">
        Las dos opciones requieren tu propio proyecto de Supabase y tus variables de entorno.
      </p>

      <section
        id={panelId}
        hidden={!open}
        aria-label="Instalación en un VPS"
        className="ds-card mt-4 p-4 ds-animate-in motion-reduce:animate-none sm:p-6"
      >
        <p className="text-lead text-muted-foreground">
          Necesitás Docker Engine con Compose, Python 3, psql, un proyecto de Supabase y un dominio que apunte al servidor.
        </p>
        <ol className="mt-5 space-y-6">
          <li>
            <Step number="1" title="Cloná el repositorio y creá tu .env" />
            <CommandBlock name="preparación" commands={prepareCommands} />
          </li>
          <li>
            <Step number="2" title="Configurá a mano antes de seguir" />
            <ul className="mt-2 list-disc space-y-1 pl-5 text-lead text-muted-foreground">
              <li>Prepará la base de datos de Supabase según la guía.</li>
              <li>Apuntá el DNS del dominio al VPS y abrí los puertos TCP 80 y 443.</li>
              <li className="break-words">
                Completá <Code>.env</Code>: <Code>CONTENTOS_DOMAIN</Code>, <Code>APP_URL</Code>, <Code>MCP_SERVER_URL</Code>,
                URL y claves de Supabase, <Code>CRON_SECRET</Code>, <Code>CONNECTION_ENCRYPTION_SECRET</Code>, usuario
                autorizado y las claves de las integraciones que uses.
              </li>
            </ul>
          </li>
          <li>
            <Step number="3" title="Construí y levantá los servicios" />
            <CommandBlock name="arranque" commands={startCommands} />
          </li>
        </ol>
        <p className="mt-6 border-t border-line pt-4 text-body text-muted-foreground">
          <a href={vpsGuideUrl} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4">
            Guía completa en el README<span className="sr-only"> (se abre en una pestaña nueva)</span>
          </a>
          . Si GitHub responde 404, tu cuenta todavía no tiene acceso al repositorio.
        </p>
      </section>
    </div>
  );
}

function Step({ number, title }: { number: string; title: string }) {
  return (
    <h2 className="flex items-baseline gap-3 text-lead font-medium tracking-normal">
      <span aria-hidden="true" className="font-mono text-body-sm text-muted-foreground">{number}</span>
      {title}
    </h2>
  );
}

function Code({ children }: { children: string }) {
  return <code className="font-mono text-body-sm text-foreground">{children}</code>;
}

function CommandBlock({ name, commands }: { name: string; commands: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const code = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      // Throws where the Clipboard API is unavailable (plain HTTP) or denied.
      await navigator.clipboard.writeText(commands);
      setStatus("copied");
    } catch {
      setStatus("failed");
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
    }
  };

  return (
    <div className="mt-2">
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <pre
          ref={code}
          tabIndex={0}
          aria-label={`Comandos de ${name}`}
          className="overflow-x-auto px-3 py-3 font-mono text-body-sm leading-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <code>{commands}</code>
        </pre>
        <div className="flex justify-end border-t border-line p-1.5">
          <Button type="button" variant="ghost" className={FOCUS_CLASS} onClick={copy} aria-label={`Copiar comandos de ${name}`}>
            {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {status === "copied" ? "Copiado" : "Copiar"}
          </Button>
        </div>
      </div>
      <p role="status" className={status === "failed" ? "mt-2 text-body text-destructive" : "sr-only"}>
        {status === "copied" ? `Comandos de ${name} copiados.` : null}
        {status === "failed" ? "No se pudo copiar. El texto quedó seleccionado: copialo a mano." : null}
      </p>
    </div>
  );
}
