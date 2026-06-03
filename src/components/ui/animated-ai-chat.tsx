"use client";

import {
  useEffect,
  useRef,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import {
  Activity,
  ArrowUpRight,
  LoaderIcon,
  SendIcon,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

/* ── auto-resize textarea ── */
function useAutoResizeTextarea(minHeight: number, maxHeight = 200) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const adjust = useCallback(
    (reset?: boolean) => {
      const el = ref.current;
      if (!el) return;
      if (reset) { el.style.height = `${minHeight}px`; return; }
      el.style.height = `${minHeight}px`;
      el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    },
    [minHeight, maxHeight],
  );

  useEffect(() => {
    if (ref.current) ref.current.style.height = `${minHeight}px`;
  }, [minHeight]);

  return { ref, adjust };
}

/* ── typing dots ── */
function TypingDots() {
  return (
    <div className="flex items-center ml-1">
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          className="mx-0.5 size-1.5 rounded-full bg-white/90"
          animate={{ opacity: [0.3, 0.9, 0.3], scale: [0.85, 1.1, 0.85] }}
          transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
          style={{ boxShadow: "0 0 4px rgba(255,255,255,0.3)" }}
        />
      ))}
    </div>
  );
}

/* ── quick suggestions ── */
interface Suggestion {
  icon: ReactNode;
  label: string;
  text: string;
}

const SUGGESTIONS: Suggestion[] = [
  { icon: <Activity className="size-4" />, label: "Analizar rendimiento", text: "¿Cuál es el contenido con mejor engagement del mes?" },
  { icon: <TrendingUp className="size-4" />, label: "Ideas virales", text: "Dame 5 ideas de reels virales para mi nicho." },
  { icon: <Sparkles className="size-4" />, label: "Mejorar hook", text: "¿Cómo puedo mejorar el hook de mis videos?" },
  { icon: <ArrowUpRight className="size-4" />, label: "Estrategia", text: "¿Qué estrategia de publicación me recomiendas?" },
];

/* ── model option type ── */
export interface ModelOption {
  id: string;
  label: string;
}

/* ── props ── */
interface AnimatedAIChatInputProps {
  value: string;
  onChange: (v: string) => void;
  onSend: (content: string) => void;
  disabled?: boolean;
  isLoading?: boolean;
  modelOptions?: ModelOption[];
  selectedModelKey?: string;
  onModelChange?: (key: string) => void;
}

export function AnimatedAIChatInput({
  value,
  onChange,
  onSend,
  disabled = false,
  isLoading = false,
  modelOptions = [],
  selectedModelKey,
  onModelChange,
}: AnimatedAIChatInputProps) {
  const { ref: textareaRef, adjust } = useAutoResizeTextarea(60, 200);
  const [inputFocused, setInputFocused] = useState(false);
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handler = (e: MouseEvent) => setMousePosition({ x: e.clientX, y: e.clientY });
    window.addEventListener("mousemove", handler);
    return () => window.removeEventListener("mousemove", handler);
  }, []);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (value.trim() && !disabled && !isLoading) {
        onSend(value.trim());
        adjust(true);
      }
    }
  }

  function handleSend() {
    if (value.trim() && !disabled && !isLoading) {
      onSend(value.trim());
      adjust(true);
    }
  }

  return (
    <div className="relative flex min-h-[calc(100vh-120px)] w-full flex-col items-center justify-center overflow-hidden px-6 py-10">
      {/* Background blobs */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/4 top-0 size-96 animate-pulse rounded-full bg-violet-500/10 mix-blend-normal blur-[128px]" />
        <div className="absolute bottom-0 right-1/4 size-96 animate-pulse rounded-full bg-indigo-500/10 mix-blend-normal blur-[128px] [animation-delay:700ms]" />
        <div className="absolute right-1/3 top-1/4 size-64 animate-pulse rounded-full bg-fuchsia-500/10 mix-blend-normal blur-[96px] [animation-delay:1000ms]" />
      </div>

      <div className="relative z-10 w-full max-w-2xl space-y-10">
        {/* Heading */}
        <motion.div
          className="space-y-3 text-center"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="inline-block"
          >
            <h1 className="bg-gradient-to-r from-white/90 to-white/40 bg-clip-text pb-1 text-3xl font-medium tracking-tight text-transparent">
              ¿En qué te puedo ayudar?
            </h1>
            <motion.div
              className="h-px bg-gradient-to-r from-transparent via-white/20 to-transparent"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: "100%", opacity: 1 }}
              transition={{ delay: 0.5, duration: 0.8 }}
            />
          </motion.div>
          <motion.p
            className="text-sm text-white/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
          >
            Hacé una pregunta o elegí una sugerencia
          </motion.p>
        </motion.div>

        {/* Input box */}
        <motion.div
          className="relative rounded-2xl border border-white/[0.05] bg-white/[0.02] shadow-2xl backdrop-blur-2xl"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1, duration: 0.5 }}
        >
          {/* Textarea */}
          <div className="p-4">
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => { onChange(e.target.value); adjust(); }}
              onKeyDown={handleKeyDown}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              placeholder="Preguntame lo que quieras sobre tu contenido..."
              disabled={disabled}
              className={cn(
                "min-h-[60px] w-full resize-none border-none bg-transparent px-4 py-3",
                "text-sm text-white/90 placeholder:text-white/20",
                "focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
              )}
              style={{ overflow: "hidden" }}
            />
          </div>

          {/* Bottom bar: model selector left, send right */}
          <div className="flex items-center justify-between gap-4 border-t border-white/[0.05] px-4 py-3">
            {/* Model selector */}
            {modelOptions.length > 0 ? (
              <div className="flex items-center gap-1.5">
                {modelOptions.map((opt) => {
                  const isActive = opt.id === selectedModelKey;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onModelChange?.(opt.id)}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                        isActive
                          ? "bg-white/10 text-white"
                          : "text-white/40 hover:bg-white/[0.05] hover:text-white/70",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div />
            )}

            {/* Send button */}
            <motion.button
              type="button"
              onClick={handleSend}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              disabled={isLoading || !value.trim() || disabled}
              className={cn(
                "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all",
                value.trim() && !disabled && !isLoading
                  ? "bg-white text-black shadow-lg shadow-white/10"
                  : "bg-white/[0.05] text-white/40",
              )}
            >
              {isLoading ? (
                <LoaderIcon className="size-4 animate-spin" />
              ) : (
                <SendIcon className="size-4" />
              )}
              <span>Enviar</span>
            </motion.button>
          </div>
        </motion.div>

        {/* Quick suggestion buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {SUGGESTIONS.map((s, i) => (
            <motion.button
              key={s.label}
              type="button"
              onClick={() => onChange(s.text)}
              className="relative flex items-center gap-2 rounded-lg bg-white/[0.02] px-3 py-2 text-sm text-white/60 transition hover:bg-white/[0.05] hover:text-white/90"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 + 0.3 }}
            >
              {s.icon}
              <span>{s.label}</span>
              <motion.div
                className="absolute inset-0 rounded-lg border border-white/[0.05]"
                initial={false}
                animate={{ opacity: [0, 1], scale: [0.98, 1] }}
                transition={{ duration: 0.3, ease: "easeOut" }}
              />
            </motion.button>
          ))}
        </div>
      </div>

      {/* Thinking indicator */}
      <AnimatePresence>
        {isLoading && (
          <motion.div
            className="fixed bottom-8 left-1/2 -translate-x-1/2 rounded-full border border-white/[0.05] bg-white/[0.02] px-4 py-2 shadow-lg backdrop-blur-2xl"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
          >
            <div className="flex items-center gap-3">
              <div className="flex size-7 items-center justify-center rounded-full bg-white/[0.05]">
                <span className="mb-0.5 text-xs font-medium text-white/90">AI</span>
              </div>
              <div className="flex items-center gap-2 text-sm text-white/70">
                <span>Pensando</span>
                <TypingDots />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mouse glow when focused */}
      {inputFocused && (
        <motion.div
          className="pointer-events-none fixed size-[50rem] rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-indigo-500 opacity-[0.02] blur-[96px]"
          animate={{ x: mousePosition.x - 400, y: mousePosition.y - 400 }}
          transition={{ type: "spring", damping: 25, stiffness: 150, mass: 0.5 }}
        />
      )}
    </div>
  );
}
