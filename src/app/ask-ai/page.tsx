"use client";

import {
  PanelRightClose,
  PanelRightOpen,
  PlusIcon,
  Trash2,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { MarkdownMessage } from "@/components/markdown-message";
import { getAgentDefinition } from "@/lib/agents/definitions";
import type { AgentMessage, AgentThread } from "@/lib/types";
import { cn } from "@/lib/utils";

function AskAIShellSkeleton() {
  return (
    <div
      className="h-[calc(100vh-3.5rem)] w-full animate-pulse bg-black"
      aria-busy="true"
      aria-label="Cargando chat"
    />
  );
}

const AnimatedAIChatInput = dynamic(
  () =>
    import("@/components/ui/animated-ai-chat").then(
      (mod) => mod.AnimatedAIChatInput,
    ),
  { loading: () => <AskAIShellSkeleton /> },
);

const RuixenMoonChat = dynamic(
  () => import("@/components/ui/ruixen-moon-chat"),
  { loading: () => <AskAIShellSkeleton /> },
);

const CHAT_PANEL_STORAGE_KEY = "ask-ai.chat-panel-hidden";

async function fetchJson<T>(input: RequestInfo, init?: RequestInit) {
  const response = await fetch(input, init);
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Request failed");
  return payload;
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatThreadDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
  }).format(new Date(value));
}

function metadataNumber(metadata: Record<string, unknown>, key: string) {
  const usage = metadata.usage;
  if (!usage || typeof usage !== "object") return null;
  const value = (usage as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function metadataString(metadata: Record<string, unknown>, key: string) {
  const usage = metadata.usage;
  if (!usage || typeof usage !== "object") return null;
  const value = (usage as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function directMetadataString(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function formatDurationMs(value: number) {
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

function formatUsd(value: number) {
  if (value > 0 && value < 0.01) {
    return `$${value.toFixed(6)}`;
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  }).format(value);
}

function formatAssistantMeta(message: AgentMessage) {
  const parts = [formatMessageTime(message.createdAt)];
  const durationMs = metadataNumber(message.metadata, "durationMs");
  const totalTokens = metadataNumber(message.metadata, "totalTokens");
  const totalCostUsd = metadataNumber(message.metadata, "totalCostUsd");
  const provider = directMetadataString(message.metadata, "provider");
  const model =
    directMetadataString(message.metadata, "modelCompany") ??
    (provider === "gemini" ? "Google" : null) ??
    metadataString(message.metadata, "provider");

  if (durationMs !== null) parts.push(formatDurationMs(durationMs));
  if (totalTokens !== null) {
    parts.push(`${new Intl.NumberFormat("es-AR").format(totalTokens)} tokens`);
  }
  if (totalCostUsd !== null) parts.push(formatUsd(totalCostUsd));
  if (model) parts.push(model);

  return parts.join(" · ");
}

function AskAIPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedThreadId = searchParams.get("thread");
  const agent = getAgentDefinition("content_assistant");

  const selectedThreadId = requestedThreadId;
  const [threads, setThreads] = useState<AgentThread[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [chatStarted, setChatStarted] = useState(false);
  const [chatPanelHidden, setChatPanelHidden] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const chatPanelPreferenceLoadedRef = useRef(false);
  const skipNextThreadFetchRef = useRef<string | null>(null);

  useEffect(() => {
    let storedPanelHidden = false;
    try {
      storedPanelHidden =
        window.localStorage.getItem(CHAT_PANEL_STORAGE_KEY) === "true";
    } catch {}

    const timeoutId = window.setTimeout(() => {
      chatPanelPreferenceLoadedRef.current = true;
      setChatPanelHidden(storedPanelHidden);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    if (!chatPanelPreferenceLoadedRef.current) return;

    try {
      window.localStorage.setItem(
        CHAT_PANEL_STORAGE_KEY,
        String(chatPanelHidden),
      );
    } catch {}
  }, [chatPanelHidden]);

  useEffect(() => {
    void fetchJson<{ threads: AgentThread[] }>(
      "/api/agents/threads?agentType=content_assistant",
    )
      .then((payload) => {
        setThreads(payload.threads);
      })
      .catch(() => undefined);
  }, [selectedThreadId]);

  useEffect(() => {
    let cancelled = false;

    if (skipNextThreadFetchRef.current === requestedThreadId) {
      skipNextThreadFetchRef.current = null;
      return;
    }

    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;

      if (!requestedThreadId) {
        setMessages([]);
        setChatStarted(false);
        setError(null);
        return;
      }

      setChatStarted(true);
      setError(null);
      void fetchJson<{ messages: AgentMessage[] }>(
        `/api/agents/threads/${requestedThreadId}/messages`,
      )
        .then((payload) => {
          if (!cancelled) setMessages(payload.messages);
        })
        .catch((currentError) => {
          if (cancelled) return;
          setError(
            currentError instanceof Error
              ? currentError.message
              : "No se pudieron cargar los mensajes.",
          );
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [requestedThreadId]);

  useEffect(() => {
    const element = messagesViewportRef.current;
    if (!element) return;
    requestAnimationFrame(() => {
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    });
  }, [messages]);

  const hasMessages = messages.length > 0;
  const showChatUI = chatStarted || hasMessages;
  const FIXED_PROVIDER = "anthropic" as const;
  const FIXED_MODEL_KEY = "anthropic" as const;

  async function handleSend(rawContent: string) {
    const content = rawContent.trim();
    if (!content || isSending) return;

    setError(null);
    setIsSending(true);
    setChatStarted(true);

    try {
      let threadId = selectedThreadId;

      if (!threadId) {
        const created = await fetchJson<{ thread: AgentThread }>("/api/agents/threads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Nuevo chat",
            platform: agent.defaultPlatform,
            agentType: "content_assistant",
          }),
        });
        threadId = created.thread.id;
        skipNextThreadFetchRef.current = threadId;
        setThreads((current) => [created.thread, ...current]);
        router.replace(`/ask-ai?thread=${threadId}`);
      }

      if (!threadId) return;

      const optimisticUserMessage: AgentMessage = {
        id: `local-user-${crypto.randomUUID()}`,
        threadId,
        role: "user",
        content,
        model: null,
        metadata: { optimistic: true },
        createdAt: new Date().toISOString(),
      };

      const optimisticAssistantMessage: AgentMessage = {
        id: `pending-assistant-${crypto.randomUUID()}`,
        threadId,
        role: "assistant",
        content: "",
        model: null,
        metadata: { typing: true },
        createdAt: new Date().toISOString(),
      };

      setMessages((current) => [
        ...current,
        optimisticUserMessage,
        optimisticAssistantMessage,
      ]);
      setDraft("");

      const payload = await fetchJson<{ messages: AgentMessage[] }>(
        `/api/agents/threads/${threadId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            provider: FIXED_PROVIDER,
            modelKey: FIXED_MODEL_KEY,
          }),
        },
      );

      setMessages(payload.messages);
      void fetchJson<{ threads: AgentThread[] }>(
        "/api/agents/threads?agentType=content_assistant",
      )
        .then((threadsPayload) => {
          setThreads(threadsPayload.threads);
        })
        .catch(() => undefined);
    } catch (currentError) {
      setDraft(content);
      setMessages((current) =>
        current.filter((message) => message.metadata.typing !== true),
      );
      setError(
        currentError instanceof Error
          ? currentError.message
          : "No se pudo responder en Ask AI.",
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleNewChat() {
    setMessages([]);
    setChatStarted(false);
    setDraft("");
    setError(null);
    router.replace("/ask-ai");
  }

  function handleSelectThread(threadId: string) {
    setError(null);
    router.replace(`/ask-ai?thread=${threadId}`);
  }

  async function handleDeleteThread(threadId: string) {
    try {
      await fetchJson(`/api/agents/threads/${threadId}`, { method: "DELETE" });
      setThreads((current) => current.filter((t) => t.id !== threadId));
      if (selectedThreadId === threadId) {
        handleNewChat();
      }
    } catch {}
  }

  const topLeft = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleNewChat}
        className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-white/50 backdrop-blur-xl transition hover:bg-white/[0.07] hover:text-white/90"
      >
        <PlusIcon className="size-4" />
        <span>Nuevo</span>
      </button>
      <button
        type="button"
        onClick={() => setChatPanelHidden((current) => !current)}
        className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-white/50 backdrop-blur-xl transition hover:bg-white/[0.07] hover:text-white/90"
      >
        {chatPanelHidden ? (
          <PanelRightOpen className="size-4" />
        ) : (
          <PanelRightClose className="size-4" />
        )}
        <span>Chats</span>
      </button>
    </div>
  );

  const aboveInput = error ? (
    <div className="rounded-[16px] border border-red-400/20 bg-red-500/10 px-4 py-3 text-[13px] text-red-100">
      {error}
    </div>
  ) : null;

  const content = hasMessages ? (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {messages.map((message) => {
        const isUser = message.role === "user";
        const isTyping = message.metadata.typing === true;

        return (
          <article
            key={message.id}
            className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[min(72ch,82%)] rounded-[22px] border px-5 py-4 backdrop-blur-md",
                isUser
                  ? "border-neutral-700 bg-black/60 text-white"
                  : "border-black bg-black/45 text-neutral-100",
              )}
            >
              {!isUser ? (
                <p className="mb-3 text-[11px] font-medium tracking-[0.08em] text-neutral-400">
                  Mimir AI
                </p>
              ) : null}

              {isTyping ? (
                <div className="flex items-center gap-1.5 py-1 text-white">
                  <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite]" />
                  <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite] [animation-delay:150ms]" />
                  <span className="size-2 rounded-full bg-current/75 [animation:pulse_1s_ease-in-out_infinite] [animation-delay:300ms]" />
                </div>
              ) : isUser ? (
                <div className="whitespace-pre-wrap text-[15px] leading-7 text-white">
                  {message.content}
                </div>
              ) : (
                <MarkdownMessage content={message.content} />
              )}

              <p className="mt-3 text-[11px] text-neutral-400">
                {isUser
                  ? formatMessageTime(message.createdAt)
                  : formatAssistantMeta(message)}
              </p>
            </div>
          </article>
        );
      })}
    </div>
  ) : null;

  const chatPanel = !chatPanelHidden ? (
    <aside className="absolute bottom-0 left-0 top-0 z-20 hidden w-[260px] flex-col border-r border-white/[0.06] bg-black/60 backdrop-blur-xl lg:flex">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.18em] text-white/30">
            Historial
          </p>
          <p className="mt-1 text-sm font-medium text-white/80">
            Chats
          </p>
        </div>
        <button
          type="button"
          onClick={() => setChatPanelHidden(true)}
          className="flex size-7 items-center justify-center rounded-lg text-white/30 transition hover:bg-white/[0.06] hover:text-white/80"
          aria-label="Ocultar panel de chats"
        >
          <PanelRightClose className="size-4" />
        </button>
      </div>

      {/* Thread list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <div className="space-y-0.5">
          {/* New chat */}
          <button
            type="button"
            onClick={handleNewChat}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition",
              !selectedThreadId
                ? "bg-white/10 text-white"
                : "text-white/40 hover:bg-white/[0.05] hover:text-white/80",
            )}
          >
            <PlusIcon className="size-4 shrink-0" />
            <span className="truncate text-[13px] font-medium">Nuevo chat</span>
          </button>

          {threads.map((thread) => {
            const isActive = thread.id === selectedThreadId;
            const isPendingDelete = confirmDeleteId === thread.id;

            if (isPendingDelete) {
              return (
                <div key={thread.id} className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5">
                  <p className="mb-2 truncate text-[12px] font-medium text-white/70">
                    {thread.title}
                  </p>
                  <p className="mb-2.5 text-[11px] text-white/40">
                    ¿Eliminar este chat? No se puede deshacer.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] py-1.5 text-[11px] text-white/60 transition hover:bg-white/[0.08] hover:text-white/90"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void handleDeleteThread(thread.id);
                      }}
                      className="flex-1 rounded-lg bg-red-500/80 py-1.5 text-[11px] font-medium text-white transition hover:bg-red-500"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div key={thread.id} className="group relative">
                <button
                  type="button"
                  onClick={() => handleSelectThread(thread.id)}
                  className={cn(
                    "flex w-full flex-col rounded-xl px-3 py-2.5 text-left transition",
                    isActive
                      ? "bg-white/10 text-white"
                      : "text-white/40 hover:bg-white/[0.05] hover:text-white/80",
                  )}
                >
                  <span className="truncate text-[13px] font-medium">
                    {thread.title}
                  </span>
                  <span className="mt-0.5 text-[11px] text-white/25">
                    {formatThreadDate(thread.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(thread.id);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex size-7 items-center justify-center rounded-lg text-white/20 opacity-0 transition hover:bg-white/[0.06] hover:text-red-400 group-hover:opacity-100"
                  aria-label="Eliminar chat"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  ) : null;

  /* ── Welcome screen (no messages yet) ── */
  if (!showChatUI) {
    return (
      <div className="relative -mx-4 -my-5 sm:-mx-6 sm:-my-6 xl:-mx-8 xl:-my-8">
        {chatPanel}
        <div className={cn("transition-all", !chatPanelHidden ? "lg:pl-[260px]" : "")}>
          {/* Top bar */}
          <div className="flex items-center gap-2 p-4">
            {topLeft}
          </div>
          {error ? (
            <div className="mx-6 mb-2 rounded-lg border border-red-400/20 bg-red-500/10 px-4 py-3 text-[13px] text-red-100">
              {error}
            </div>
          ) : null}
          <AnimatedAIChatInput
            value={draft}
            onChange={setDraft}
            onSend={(content) => { void handleSend(content); }}
            disabled={isSending}
            isLoading={isSending}
          />
        </div>
      </div>
    );
  }

  /* ── Active chat (has messages) ── */
  return (
    <div className="relative -mx-4 -my-5 sm:-mx-6 sm:-my-6 xl:-mx-8 xl:-my-8">
      <RuixenMoonChat
        title="Mimir AI"
        subtitle="Pregunta lo que quieras..."
        value={draft}
        onValueChange={setDraft}
        onSend={handleSend}
        placeholder="Pregunta lo que quieras..."
        disabled={isSending}
        isLoading={isSending}
        showWelcome={false}
        content={content}
        contentRef={messagesViewportRef}
        topLeft={topLeft}
        aboveInput={aboveInput}
      />
      {chatPanel}
    </div>
  );
}

export default function AskAIPage() {
  return (
    <Suspense fallback={<div className="h-screen bg-black" />}>
      <AskAIPageInner />
    </Suspense>
  );
}
