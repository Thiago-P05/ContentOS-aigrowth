"use client";

import { FormEvent, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowUpRight, Download, ImagePlus, Plus, RotateCcw } from "lucide-react";
import type { PlatformConnection, SparkMessage, SparkThread } from "@/lib/types";
import type { CarouselStructure } from "@/lib/carousel/types";

type PreviewState = "empty" | "generating" | "ready";

async function fetchJson<T>(input: RequestInfo, init?: RequestInit) {
  const res = await fetch(input, init);
  const payload = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(payload.error ?? "Request failed");
  return payload;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function DesignerPage() {
  const [connections, setConnections] = useState<PlatformConnection[]>([]);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [threads, setThreads] = useState<SparkThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messagesByThread, setMessagesByThread] = useState<Record<string, SparkMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [previewState, setPreviewState] = useState<PreviewState>("empty");
  const [carouselHtml, setCarouselHtml] = useState<string | null>(null);
  const [carouselStructure, setCarouselStructure] = useState<CarouselStructure | null>(null);
  const [carouselError, setCarouselError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [currentTopic, setCurrentTopic] = useState("");

  useEffect(() => {
    void fetchJson<{ availableConnections?: PlatformConnection[] }>("/api/dashboard/overview?range=week")
      .then((data) => {
        const list = data.availableConnections ?? [];
        setConnections(list);
        if (list.length > 0) setSelectedConnectionId(list[0]?.id ?? null);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void fetchJson<{ threads: SparkThread[] }>("/api/spark/threads?agentType=designer")
      .then((data) => {
        setThreads(data.threads);
        if (data.threads[0]) setSelectedThreadId(data.threads[0].id);
      })
      .catch((err: unknown) =>
        setChatError(err instanceof Error ? err.message : "No se pudieron cargar los chats."),
      );
  }, []);

  useEffect(() => {
    if (!selectedThreadId || messagesByThread[selectedThreadId]) return;
    void fetchJson<{ messages: SparkMessage[] }>(`/api/spark/threads/${selectedThreadId}/messages`)
      .then((data) =>
        setMessagesByThread((prev) => ({ ...prev, [selectedThreadId]: data.messages })),
      )
      .catch(() => {});
  }, [selectedThreadId, messagesByThread]);

  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }, [selectedThreadId, messagesByThread, isPending]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [draft]);

  function createThread() {
    startTransition(() => {
      void fetchJson<{ thread: SparkThread }>("/api/spark/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Nuevo carrusel", platform: "instagram", agentType: "designer" }),
      })
        .then((data) => {
          setThreads((prev) => [data.thread, ...prev]);
          setSelectedThreadId(data.thread.id);
          setMessagesByThread((prev) => ({ ...prev, [data.thread.id]: [] }));
        })
        .catch(() => {});
    });
  }

  function sendChatMessage(content: string) {
    if (!selectedThreadId || !content.trim()) return;
    const threadId = selectedThreadId;
    const optimisticUser: SparkMessage = {
      id: "local-" + crypto.randomUUID(), threadId, role: "user",
      content, model: null, metadata: { optimistic: true }, createdAt: new Date().toISOString(),
    };
    const optimisticAssistant: SparkMessage = {
      id: "pending-" + crypto.randomUUID(), threadId, role: "assistant",
      content: "", model: null, metadata: { typing: true }, createdAt: new Date().toISOString(),
    };
    setDraft("");
    setChatError(null);
    setMessagesByThread((prev) => ({
      ...prev,
      [threadId]: [...(prev[threadId] ?? []), optimisticUser, optimisticAssistant],
    }));
    startTransition(() => {
      void fetchJson<{ messages: SparkMessage[]; thread?: SparkThread }>(
        `/api/spark/threads/${threadId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, provider: "gemini", model: "gemini-2.5-flash" }),
        },
      )
        .then((data) => {
          setMessagesByThread((prev) => ({ ...prev, [threadId]: data.messages }));
          if (data.thread) {
            setThreads((prev) => [data.thread!, ...prev.filter((t) => t.id !== data.thread!.id)]);
          }
        })
        .catch((err: unknown) => {
          setMessagesByThread((prev) => ({
            ...prev,
            [threadId]: (prev[threadId] ?? []).filter((m) => !("typing" in m.metadata)),
          }));
          setChatError(err instanceof Error ? err.message : "No se pudo responder.");
        });
    });
  }

  function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    sendChatMessage(draft);
  }

  async function handleGenerate() {
    const topic = draft.trim() || currentTopic;
    if (!topic) return;
    setCurrentTopic(topic);
    setPreviewState("generating");
    setCarouselError(null);
    if (draft.trim() && selectedThreadId) sendChatMessage(draft.trim());
    else setDraft("");
    try {
      const data = await fetchJson<{ html: string; structure: CarouselStructure }>("/api/carousel/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, connectionId: selectedConnectionId }),
      });
      setCarouselHtml(data.html);
      setCarouselStructure(data.structure);
      setPreviewState("ready");
    } catch (err: unknown) {
      setCarouselError(err instanceof Error ? err.message : "No se pudo generar el carrusel.");
      setPreviewState("empty");
    }
  }

  async function handleExport() {
    if (!carouselHtml || !carouselStructure) return;
    setIsExporting(true);
    setCarouselError(null);
    try {
      const data = await fetchJson<{ slides: string[] }>("/api/carousel/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: carouselHtml, slideCount: carouselStructure.slides.length }),
      });
      data.slides.forEach((b64, i) => {
        const a = document.createElement("a");
        a.href = "data:image/png;base64," + b64;
        a.download = `${carouselStructure.design.handle.replace("@", "")}-slide-${String(i + 1).padStart(2, "0")}.png`;
        a.click();
      });
    } catch (err: unknown) {
      setCarouselError(err instanceof Error ? err.message : "No se pudo exportar.");
    } finally {
      setIsExporting(false);
    }
  }

  const activeMessages = selectedThreadId ? (messagesByThread[selectedThreadId] ?? []) : [];
  const canGenerate = (draft.trim().length > 2 || currentTopic.length > 0) && previewState !== "generating";

  return (
    <div className="-mx-3 -mt-3 -mb-20 flex h-[calc(100vh-1.5rem)] overflow-hidden bg-background">

      {/* ── LEFT: Chat ── */}
      <div className="flex w-full flex-shrink-0 flex-col border-r border-line lg:w-1/2">

        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <div className="flex items-center gap-2.5">
            <Link
              href="/agents"
              className="flex items-center gap-1 text-[11px] tracking-[0.22em] text-muted uppercase transition-colors hover:text-foreground"
            >
              Agents
              <ArrowUpRight className="size-2.5 opacity-50" />
            </Link>
            <span
              className="text-[22px] leading-none text-foreground"
              style={{ fontFamily: "var(--font-cormorant)", fontStyle: "italic", fontWeight: 600 }}
            >
              Designer
            </span>
          </div>

          <div className="flex items-center gap-2">
            {connections.length > 1 && (
              <select
                value={selectedConnectionId ?? ""}
                onChange={(e) => setSelectedConnectionId(e.target.value || null)}
                className="cursor-pointer rounded-full border border-line bg-transparent px-2.5 py-1 text-[11px] text-muted focus:outline-none hover:border-line-strong transition-colors"
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id} className="bg-surface text-foreground">
                    {c.accountUsername ?? c.displayName ?? c.platform}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={createThread}
              title="Nuevo chat"
              className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-line text-muted transition-all hover:border-line-strong hover:text-foreground"
              aria-label="Nuevo chat"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Thread tabs */}
        {threads.length > 0 && (
          <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-4 scrollbar-hide">
            {threads.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedThreadId(t.id)}
                className={`cursor-pointer flex-shrink-0 rounded-full px-3 py-1 text-[11px] transition-all ${
                  t.id === selectedThreadId
                    ? "bg-surface-elevated text-foreground"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {t.title.length > 22 ? t.title.slice(0, 22) + "…" : t.title}
              </button>
            ))}
          </div>
        )}

        {/* Messages */}
        <div ref={messagesRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-6">
          {chatError && (
            <div className="mb-4 rounded-xl border border-danger/20 bg-danger/5 px-4 py-2.5 text-[12px] text-danger">
              {chatError}
            </div>
          )}

          {!selectedThreadId ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p
                className="text-[52px] font-light leading-none text-foreground/[0.04] select-none"
                style={{ fontFamily: "var(--font-cormorant)", fontStyle: "italic" }}
              >
                Designer
              </p>
              <p className="mt-6 text-[12.5px] leading-6 text-muted max-w-[240px]">
                Describí el tema de tu carrusel. Cuando estés listo, presioná{" "}
                <span className="text-foreground/60">Generar</span>.
              </p>
              <button
                type="button"
                onClick={createThread}
                className="mt-6 cursor-pointer rounded-full border border-line px-4 py-2 text-[12px] text-muted transition-all hover:border-line-strong hover:text-foreground"
              >
                Nuevo chat
              </button>
            </div>
          ) : activeMessages.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <p className="text-[12.5px] text-muted">Contame sobre qué querés hacer el carrusel.</p>
            </div>
          ) : (
            <div className="space-y-6 pb-2">
              {activeMessages.map((msg) => {
                const isUser = msg.role === "user";
                const isTyping = msg.metadata.typing === true;
                return (
                  <article key={msg.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                    {isUser ? (
                      <div className="max-w-[78%] rounded-[20px] rounded-br-[5px] bg-surface-elevated px-4 py-2.5">
                        <p className="text-[13px] leading-[1.7] text-foreground">{msg.content}</p>
                        <p
                          className="mt-1 text-right text-[10px] text-muted"
                          style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
                        >
                          {formatTime(msg.createdAt)}
                        </p>
                      </div>
                    ) : (
                      <div className="w-full max-w-[90%]">
                        <p
                          className="mb-2 text-[10px] tracking-[0.22em] text-muted uppercase"
                          style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
                        >
                          Designer
                        </p>
                        {isTyping ? (
                          <div className="flex items-center gap-1.5 py-0.5">
                            <span className="size-1.5 rounded-full bg-muted/50 [animation:pulse_1.2s_ease-in-out_infinite]" />
                            <span className="size-1.5 rounded-full bg-muted/50 [animation:pulse_1.2s_ease-in-out_infinite] [animation-delay:180ms]" />
                            <span className="size-1.5 rounded-full bg-muted/50 [animation:pulse_1.2s_ease-in-out_infinite] [animation-delay:360ms]" />
                          </div>
                        ) : (
                          <p className="text-[13.5px] leading-[1.85] text-foreground/80">{msg.content}</p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-line px-5 py-4">
          <form onSubmit={handleChatSubmit}>
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                selectedThreadId
                  ? "Tema, ángulo, concepto del carrusel..."
                  : "Creá un chat para empezar."
              }
              rows={1}
              className="w-full resize-none bg-transparent text-[13.5px] leading-[1.7] text-foreground outline-none placeholder:text-muted/50"
              style={{ minHeight: "28px", maxHeight: "120px" }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleChatSubmit(e as unknown as FormEvent);
                }
              }}
            />
            <div className="mt-3.5 flex items-center justify-between">
              <button
                type="submit"
                disabled={!selectedThreadId || !draft.trim() || isPending}
                className="cursor-pointer rounded-full border border-line px-3.5 py-1.5 text-[11px] text-muted transition-all hover:border-line-strong hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
              >
                {isPending ? "…" : "Enviar"}
              </button>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={!canGenerate}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-foreground px-4 py-1.5 text-[11px] font-semibold text-background transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-25"
              >
                <ImagePlus className="size-3" />
                {previewState === "generating" ? "Generando…" : "Generar carrusel"}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* ── RIGHT: Preview ── */}
      <div className="hidden w-1/2 flex-shrink-0 flex-col bg-background lg:flex">

        {/* Preview toolbar */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          {previewState === "ready" && carouselStructure ? (
            <>
              <div className="flex items-center gap-3">
                <span
                  className="text-[11px] text-muted"
                  style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
                >
                  {carouselStructure.design.handle}
                </span>
                <span className="h-3 w-px bg-line-strong" />
                <span
                  className="text-[11px] text-muted"
                  style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
                >
                  {carouselStructure.slides.length} slides
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={isExporting}
                  className="flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[11px] text-muted transition-all hover:border-line-strong hover:text-foreground disabled:opacity-30"
                >
                  <RotateCcw className="size-3" />
                  Regenerar
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  disabled={isExporting}
                  className="flex cursor-pointer items-center gap-1.5 rounded-full bg-foreground px-4 py-1.5 text-[11px] font-semibold text-background transition-opacity hover:opacity-80 disabled:opacity-30"
                >
                  <Download className="size-3" />
                  {isExporting ? "Exportando…" : "Exportar PNG"}
                </button>
              </div>
            </>
          ) : (
            <p
              className="text-[11px] tracking-[0.22em] text-muted uppercase"
              style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
            >
              Preview
            </p>
          )}
        </div>

        {/* Stage */}
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-start overflow-y-auto px-8 py-8">

          {/* Error */}
          {carouselError && (
            <div className="mb-5 w-full max-w-[440px] rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-[12px] text-danger">
              {carouselError}
            </div>
          )}

          {/* Empty */}
          {previewState === "empty" && (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <p
                className="select-none text-[80px] font-light leading-none text-foreground/[0.03]"
                style={{ fontFamily: "var(--font-cormorant)", fontStyle: "italic" }}
              >
                Preview
              </p>
              <p className="mt-5 text-[12px] leading-6 text-muted">
                Tu carrusel aparecerá aquí.
              </p>
            </div>
          )}

          {/* Generating */}
          {previewState === "generating" && (
            <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className="size-1.5 rounded-full bg-foreground/20"
                    style={{
                      animation: "pulse 1.4s ease-in-out infinite",
                      animationDelay: `${i * 140}ms`,
                    }}
                  />
                ))}
              </div>
              <p
                className="text-[11px] tracking-[0.22em] text-muted uppercase"
                style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
              >
                Generando carrusel
              </p>
            </div>
          )}

          {/* Ready */}
          {previewState === "ready" && carouselHtml && carouselStructure && (
            <div className="flex w-full max-w-[420px] flex-col gap-4">
              {/* Carousel iframe */}
              <div
                className="w-full overflow-hidden rounded-2xl bg-white"
                style={{
                  boxShadow: "0 0 0 1px rgba(255,255,255,0.06), 0 24px 80px -24px rgba(0,0,0,0.7)",
                }}
              >
                <iframe
                  srcDoc={carouselHtml}
                  title="Carousel preview"
                  className="w-full"
                  style={{ height: "680px", border: "none", display: "block" }}
                />
              </div>

              {/* Topic */}
              <p
                className="px-1 text-[11px] text-muted/60 truncate"
                style={{ fontFamily: "var(--font-ibm-plex-mono)" }}
              >
                {currentTopic.slice(0, 80)}{currentTopic.length > 80 ? "…" : ""}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
