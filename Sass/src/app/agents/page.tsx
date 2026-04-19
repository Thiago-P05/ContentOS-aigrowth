import Link from "next/link";
import { getEnabledAgents } from "@/lib/ai/agents";

export default function AgentsPage() {
  const agents = getEnabledAgents();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-2 py-4 sm:px-4">
      <div>
        <p className="mb-2 text-[11px] uppercase tracking-[0.28em] text-muted">AI Agents</p>
        <h1 className="text-3xl font-semibold text-foreground">Sistema de agentes</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-muted">Elegi un agente para trabajar ideas, copy o futuras automatizaciones creativas.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => {
          const content = (
            <>
              <p className="mb-3 text-[11px] uppercase tracking-[0.28em] text-muted">{agent.enabled ? "Disponible" : "Proximamente"}</p>
              <h2 className="text-2xl font-semibold text-foreground">{agent.name}</h2>
              <p className="mt-3 text-sm leading-7 text-muted">{agent.description}</p>
              <span className="mt-8 inline-flex rounded-full border border-line px-3 py-1 text-xs font-medium text-foreground">{agent.enabled ? "Abrir agente" : "En construccion"}</span>
            </>
          );
          return agent.enabled ? (
            <Link key={agent.id} href={`/agents/${agent.id}`} className="rounded-[28px] border border-line bg-surface p-6 transition hover:border-line-strong hover:bg-surface-elevated">{content}</Link>
          ) : (
            <div key={agent.id} className="rounded-[28px] border border-line bg-surface p-6 opacity-80">{content}</div>
          );
        })}
      </div>
    </div>
  );
}
