"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Pencil, Sparkles, Trash2 } from "lucide-react";
import { getAgentDefinition, isAgentType } from "@/lib/ai/agents";
import { MarkdownMessage } from "@/components/markdown-message";
import type { SparkMessage, SparkThread } from "@/lib/types";

type SparkProvider = "gemini" | "openai" | "lmstudio";
const MODEL_LABELS: Record<SparkProvider, string> = {
  gemini: "Gemini 2.5 Flash",
  openai: "ChatGPT 5 mini",
  lmstudio: "LM Studio",
};

const COMMAND_OPTIONS = [
  { command: "/ideas", label: "Explorar ideas" },
  { command: "/guion", label: "Bajar un guion" },
  { command: "/feedback", label: "Pedir feedback" },
  { command: "/analisis", label: "Analizar contenido" },
];

const SIDEBAR_KEY = "agents.sidebar.collapsed";
async function fetchJson<T>(input: RequestInfo, init?: RequestInit) {
  const response = await fetch(input, init);
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Request failed");
  return payload;
}

function formatThreadDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "short" }).format(new Date(value));
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function AgentPage() {
  const params = useParams<{ agent?: string }>();
  const routeAgent = typeof params.agent === "string" ? params.agent : null;
  const agentType = routeAgent && isAgentType(routeAgent) ? routeAgent : null;
  const agent = agentType ? getAgentDefinition(agentType) : null;
  const [threads, setThreads] = useState<SparkThread[]>([]);
  const threadsEndpoint = agentType ? `/api/spark/threads?agentType=${agentType}` : null;
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messagesByThread, setMessagesByThread] = useState<Record<string, SparkMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<SparkProvider>("gemini");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => { if (typeof window === "undefined") return false; try { return window.localStorage.getItem(SIDEBAR_KEY) === "true"; } catch { return false; } });
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const [isPending, startTransition] = useTransition();
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef(true);

  useEffect(() => { try { window.localStorage.setItem(SIDEBAR_KEY, String(sidebarCollapsed)); } catch {} }, [sidebarCollapsed]);
  useEffect(() => {
    if (!threadsEndpoint) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThreads([]);
    setSelectedThreadId(null);
    setMessagesByThread({});
    setError(null);
    void fetchJson<{ threads: SparkThread[] }>(threadsEndpoint)
      .then((payload) => {
        setThreads(payload.threads);
        setSelectedThreadId((current) => current ?? null);
      })
      .catch((currentError) => {
        setError(currentError instanceof Error ? currentError.message : `No se pudieron cargar los chats de ${agent?.name ?? "este agente"}.`);
      });
  }, [threadsEndpoint, agent?.name]);

  useEffect(() => {
    if (!selectedThreadId || messagesByThread[selectedThreadId]) return;
    void fetchJson<{ messages: SparkMessage[] }>(`/api/spark/threads/${selectedThreadId}/messages`)
      .then((payload) => {
        setMessagesByThread((current) => ({ ...current, [selectedThreadId]: payload.messages }));
      })
      .catch((currentError) => {
        setError(currentError instanceof Error ? currentError.message : "No se pudieron cargar los mensajes.");
      });
  }, [messagesByThread, selectedThreadId]);

  useEffect(() => {
    const element = messagesViewportRef.current;
    if (!element) return;
    const handleScroll = () => { shouldStickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120; };
    handleScroll();
    element.addEventListener("scroll", handleScroll);
    return () => element.removeEventListener("scroll", handleScroll);
  }, [selectedThreadId]);

  useEffect(() => {
    shouldStickToBottomRef.current = true;
    const element = messagesViewportRef.current;
    if (!element) return;
    requestAnimationFrame(() => {
      element.scrollTop = element.scrollHeight;
    });
  }, [selectedThreadId]);
  useEffect(() => {
    const element = messagesViewportRef.current;
    if (!element || !shouldStickToBottomRef.current) return;
    requestAnimationFrame(() => {
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    });
  }, [selectedThreadId, messagesByThread, isPending]);

  const selectedThread = useMemo(() => threads.find((thread) => thread.id === selectedThreadId) ?? null, [selectedThreadId, threads]);
  const activeMessages = selectedThreadId ? messagesByThread[selectedThreadId] ?? [] : [];
  const slashQuery = useMemo(() => { const match = draft.match(/(?:^|\s)\/(\w*)$/i); return match ? match[1].toLowerCase() : null; }, [draft]);
  const slashOptions = useMemo(() => slashQuery === null ? [] : COMMAND_OPTIONS.filter((option) => option.command.slice(1).includes(slashQuery) || option.label.toLowerCase().includes(slashQuery)), [slashQuery]);

  function handleCreateThread() {
    setError(null);
    startTransition(() => {
      void fetchJson<{ thread: SparkThread }>("/api/spark/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Nuevo chat", platform: agent?.defaultPlatform ?? "instagram", agentType: agentType ?? "copywriting" }),
      })
        .then((payload) => {
          setThreads((current) => [payload.thread, ...current]);
          setSelectedThreadId(payload.thread.id);
          setMessagesByThread((current) => ({ ...current, [payload.thread.id]: [] }));
        })
        .catch((currentError) => {
          setError(currentError instanceof Error ? currentError.message : `No se pudo crear el chat de ${agent?.name ?? "este agente"}.`);
        });
    });
  }

  function handleRenameThread(thread: SparkThread) {
    const nextTitle = window.prompt("Nuevo nombre del chat", thread.title);
    if (!nextTitle) return;
    const title = nextTitle.trim();
    if (!title || title === thread.title) return;
    setError(null);
    startTransition(() => {
      void fetchJson<{ thread: SparkThread }>(`/api/spark/threads/${thread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      })
        .then((payload) => {
          setThreads((current) => current.map((item) => (item.id === payload.thread.id ? payload.thread : item)));
        })
        .catch((currentError) => {
          setError(currentError instanceof Error ? currentError.message : "No se pudo renombrar el chat.");
        });
    });
  }

  function handleDeleteThread(threadId: string) {
    const confirmed = window.confirm("Eliminar este chat?");
    if (!confirmed) return;
    setError(null);
    startTransition(() => {
      void fetchJson<{ ok: true }>(`/api/spark/threads/${threadId}`, { method: "DELETE" })
        .then(() => {
          setThreads((current) => {
            const remaining = current.filter((thread) => thread.id !== threadId);
            setSelectedThreadId((selected) => (selected === threadId ? remaining[0]?.id ?? null : selected));
            return remaining;
          });
          setMessagesByThread((current) => {
            const next = { ...current };
            delete next[threadId];
            return next;
          });
        })
        .catch((currentError) => {
          setError(currentError instanceof Error ? currentError.message : "No se pudo eliminar el chat.");
        });
    });
  }

  function handleInsertCommand(command: string) { setDraft((current) => current.replace(/(?:^|\s)\/(\w*)$/i, (match) => `${match.startsWith(" ") ? " " : ""}${command} `)); }
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || isPending) return;

    setDraft("");
    setError(null);
    shouldStickToBottomRef.current = true;

    startTransition(() => {
      const runSubmit = async () => {
        let threadId = selectedThreadId;
        
        if (!threadId) {
          try {
            const res = await fetchJson<{ thread: SparkThread }>("/api/spark/threads", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ title: "Nuevo chat", platform: agent?.defaultPlatform ?? "instagram", agentType: agentType ?? "content_assistant" }),
            });
            threadId = res.thread.id;
            setThreads((current) => [res.thread, ...current]);
            setSelectedThreadId(threadId);
            setMessagesByThread((current) => ({ ...current, [res.thread.id]: [] }));
          } catch (err) {
            setError(err instanceof Error ? err.message : `No se pudo crear el chat.`);
            return;
          }
        }

        if (!threadId) return;
        const activeThreadId = threadId;

        const optimisticUserMessage: SparkMessage = {
          id: "local-user-" + crypto.randomUUID(),
          threadId: activeThreadId,
          role: "user",
          content,
          model: null,
          metadata: { optimistic: true },
          createdAt: new Date().toISOString(),
        };
        const optimisticAssistantMessage: SparkMessage = {
          id: "pending-assistant-" + crypto.randomUUID(),
          threadId: activeThreadId,
          role: "assistant",
          content: "",
          model: null,
          metadata: { typing: true },
          createdAt: new Date().toISOString(),
        };

        setMessagesByThread((current) => ({
          ...current,
          [activeThreadId]: [...(current[activeThreadId] ?? []), optimisticUserMessage, optimisticAssistantMessage],
        }));

        try {
          const payload = await fetchJson<{ messages: SparkMessage[]; thread?: SparkThread }>("/api/spark/threads/" + activeThreadId + "/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content, provider, model: provider === "gemini" ? "gemini-2.5-flash" : provider === "openai" ? "gpt-5-mini" : null }),
          });
          setMessagesByThread((current) => ({ ...current, [activeThreadId]: payload.messages }));
          if (payload.thread) { setThreads((current) => [payload.thread!, ...current.filter((item) => item.id !== payload.thread!.id)]); }
        } catch (currentError) {
          setMessagesByThread((current) => ({
            ...current,
            [activeThreadId]: (current[activeThreadId] ?? []).filter((message) => message.id !== optimisticAssistantMessage.id),
          }));
          setError(currentError instanceof Error ? currentError.message : `No se pudo responder en ${agent?.name ?? "este agente"}.`);
        }
      };

      void runSubmit();
    });
  }
  if (!agentType || !agent) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10">
        <p className="text-[11px] uppercase tracking-[0.28em] text-muted">AI Agents</p>
        <div className="rounded-[28px] border border-line bg-surface p-8">
          <h1 className="text-3xl font-semibold text-foreground">Agente no encontrado</h1>
          <p className="mt-3 text-sm leading-7 text-muted">Este agente no existe o todavia no esta disponible.</p>
          <Link href="/agents" className="mt-6 inline-flex rounded-full border border-line px-4 py-2 text-sm font-medium text-foreground">Volver a AI Agents</Link>
        </div>
      </div>
    );
  }

  if (!agent.enabled) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10">
        <p className="text-[11px] uppercase tracking-[0.28em] text-muted">AI Agents</p>
        <div className="rounded-[28px] border border-line bg-surface p-8">
          <h1 className="text-3xl font-semibold text-foreground">{agent.name}</h1>
          <p className="mt-3 text-sm leading-7 text-muted">En construccion. La estructura del agente ya esta reservada para esta v1.</p>
          <Link href="/agents" className="mt-6 inline-flex rounded-full border border-line px-4 py-2 text-sm font-medium text-foreground">Volver a AI Agents</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="-mx-3 -mt-3 -mb-20 flex h-[calc(100vh-1.5rem)] overflow-hidden bg-background md:-mx-4 lg:-mb-3 xl:-mx-5">
      <aside className={`hidden shrink-0 border-r border-line bg-surface lg:flex lg:flex-col ${sidebarCollapsed ? "w-0 overflow-hidden border-r-0 opacity-0" : "w-[232px]"}`}> 
        <div className="border-b border-line px-4 py-4">
          <button type="button" onClick={handleCreateThread} className="flex w-full items-center justify-center gap-2 rounded-[12px] border border-line px-3 py-2.5 text-[13px] font-medium text-foreground transition hover:border-line-strong hover:bg-accent-soft">
            <MessageSquarePlus className="size-4" />
            Nuevo chat
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3"><div className="space-y-1.5">
            {threads.map((thread) => {
              const active = thread.id === selectedThreadId;
              return (
                <div key={thread.id} className={`group flex items-center gap-1 rounded-[14px] px-2 py-1 transition ${active ? "bg-accent-soft" : "hover:bg-accent-soft/70"}`}> 
                  <button type="button" onClick={() => setSelectedThreadId(thread.id)} className="min-w-0 flex-1 px-2 py-2 text-left"><p className="truncate text-[13px] font-medium text-foreground">{thread.title}</p><p className="mt-1 text-[11px] text-muted">{formatThreadDate(thread.updatedAt)}</p></button>
                  <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100"><button type="button" onClick={() => handleRenameThread(thread)} className="rounded-full p-1.5 text-muted transition hover:bg-background hover:text-foreground" aria-label="Renombrar chat"><Pencil className="size-3.5" /></button><button type="button" onClick={() => handleDeleteThread(thread.id)} className="rounded-full p-1.5 text-muted transition hover:bg-background hover:text-danger" aria-label="Eliminar chat"><Trash2 className="size-3.5" /></button></div>
                </div>
              );
            })}
          </div>
          {threads.length === 0 ? <div className="mt-6 rounded-[20px] border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">Todavia no hay chats de {agent.name}.</div> : null}
        </div>
      </aside>




      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">

        <header className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-6 lg:px-8">
          <button type="button" onClick={() => setSidebarCollapsed((current) => !current)} className="flex size-9 items-center justify-center rounded-[12px] text-muted transition hover:bg-accent-soft hover:text-foreground" aria-label={sidebarCollapsed ? "Mostrar chats" : "Ocultar chats"}>{sidebarCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}</button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[1.15rem] font-semibold text-foreground sm:text-[1.3rem]">{selectedThread?.title ?? "Nuevo chat"}</h1>
          </div>
        </header>









        <div ref={messagesViewportRef} className="min-h-0 flex-1 overflow-y-auto">
          {!selectedThread ? (
            <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex size-14 items-center justify-center rounded-full border border-line bg-surface-elevated text-foreground"><Sparkles className="size-6" /></div>
              <h2 className="mt-6 text-[2rem] font-semibold text-foreground">{agent.name}</h2>
              <p className="mt-3 max-w-[620px] text-[15px] leading-7 text-muted">{agent.description}</p>
              <p className="mt-6 text-[13px] text-muted">Escribí tu primer mensaje o usá <span className="font-mono text-foreground">/ideas</span>, <span className="font-mono text-foreground">/guion</span> o <span className="font-mono text-foreground">/feedback</span></p>
            </div>
          ) : (
            <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col px-5 pb-24 pt-10 sm:px-8">
              {error ? <div className="mb-6 rounded-[20px] border border-danger/30 bg-danger/8 px-4 py-3 text-[13px] text-danger">{error}</div> : null}
              {activeMessages.length === 0 ? (
                <div className="flex min-h-[52vh] flex-1 flex-col items-center justify-center text-center">
                  <div className="flex size-12 items-center justify-center rounded-full border border-line bg-surface-elevated text-foreground"><Sparkles className="size-5" /></div>
                  <h2 className="mt-5 text-[1.8rem] font-semibold text-foreground">{agent.name}</h2>
                  <p className="mt-3 max-w-[640px] text-[15px] leading-7 text-muted">{agent.description}</p>
                </div>
              ) : (
                <div className="flex-1 space-y-10 pb-8">
                  {activeMessages.map((message) => {
                    const isUser = message.role === "user";
                    const isTyping = message.metadata.typing === true;
                    return (
                      <article key={message.id} className={`flex w-full ${isUser ? "justify-end" : "justify-start"}`}> 
                        <div className={isUser ? "max-w-[min(72ch,82%)] rounded-[26px] border border-line bg-surface-elevated px-5 py-4 shadow-[0_24px_80px_-64px_rgba(0,0,0,0.75)]" : "w-full max-w-[42rem] px-1 py-1"}>
                          {!isUser ? <p className="mb-3 text-[11px] font-medium tracking-[0.08em] text-muted">{agent.name}</p> : null}
                          {isTyping ? (
                            <div className="flex items-center gap-1.5 py-1 text-foreground">
                              <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite]" />
                              <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite] [animation-delay:150ms]" />
                              <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite] [animation-delay:300ms]" />
                            </div>
                          ) : isUser ? (
                            <div className="whitespace-pre-wrap text-[15px] leading-7 text-foreground">{message.content}</div>
                          ) : (
                            <MarkdownMessage content={message.content} />
                          )}
                          <p className="mt-3 text-[11px] text-muted">{formatMessageTime(message.createdAt)}</p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-line bg-background/94 px-4 py-4 backdrop-blur sm:px-6 lg:px-8">
          <form onSubmit={handleSubmit} className="mx-auto w-full max-w-[980px]">
            <div className="relative rounded-[24px] border border-line-strong bg-surface px-3.5 pb-2 pt-3 shadow-[0_20px_72px_-56px_rgba(0,0,0,0.65)]">
              {isComposerFocused && slashOptions.length > 0 ? <div className="absolute bottom-full left-0 mb-3 w-[240px] rounded-[18px] border border-line bg-surface-elevated p-2 shadow-[0_24px_80px_-56px_rgba(0,0,0,0.75)]">{slashOptions.map((option) => <button key={option.command} type="button" onMouseDown={(event) => { event.preventDefault(); handleInsertCommand(option.command); }} className="flex w-full items-center justify-between rounded-[12px] px-3 py-2 text-left transition hover:bg-accent-soft hover:text-foreground"><span className="text-[13px] font-medium text-foreground">{option.command}</span><span className="text-[12px] text-muted">{option.label}</span></button>)}</div> : null}
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onFocus={() => setIsComposerFocused(true)} onBlur={() => setTimeout(() => setIsComposerFocused(false), 120)} placeholder={selectedThreadId ? `Escribile a ${agent.name}...` : "Escribi tu primer mensaje para empezar el chat."} className="min-h-[24px] max-h-[120px] w-full resize-none bg-transparent text-[14px] leading-6 text-foreground outline-none placeholder:text-muted" />
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1 rounded-full border border-line bg-background p-1">{(["gemini", "openai", "lmstudio"] as SparkProvider[]).map((option) => (<button key={option} type="button" onClick={() => setProvider(option)} className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition ${provider === option ? "bg-accent-soft text-foreground" : "text-muted hover:text-foreground"}`}>{MODEL_LABELS[option]}</button>))}</div>
                <button type="submit" disabled={!draft.trim() || isPending} className="rounded-full bg-foreground px-4 py-2 text-[12px] font-medium text-background transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{isPending ? "Pensando..." : "Enviar"}</button>
              </div>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
