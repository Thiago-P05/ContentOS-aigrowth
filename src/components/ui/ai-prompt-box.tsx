"use client";

import React from "react";
import { ArrowUp, Check, ChevronDown, Square } from "lucide-react";

const cn = (...classes: Array<string | undefined | null | false>) =>
  classes.filter(Boolean).join(" ");

function usePromptBoxStyles() {
  React.useEffect(() => {
    if (document.getElementById("ai-prompt-box-styles")) return;

    const styleSheet = document.createElement("style");
    styleSheet.id = "ai-prompt-box-styles";
    styleSheet.innerText = `
      .ai-prompt-box textarea::-webkit-scrollbar { width: 6px; }
      .ai-prompt-box textarea::-webkit-scrollbar-track { background: transparent; }
      .ai-prompt-box textarea::-webkit-scrollbar-thumb { background-color: #444444; border-radius: 3px; }
      .ai-prompt-box textarea::-webkit-scrollbar-thumb:hover { background-color: #555555; }
    `;
    document.head.appendChild(styleSheet);
  }, []);
}

interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  className?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        "flex min-h-[44px] w-full resize-none rounded-md border-none bg-transparent px-3 py-2.5 text-base text-gray-100 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      rows={1}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";

interface PromptInputContextType {
  isLoading: boolean;
  value: string;
  setValue: (value: string) => void;
  maxHeight: number | string;
  onSubmit?: () => void;
  disabled?: boolean;
}

const PromptInputContext = React.createContext<PromptInputContextType>({
  isLoading: false,
  value: "",
  setValue: () => {},
  maxHeight: 240,
  onSubmit: undefined,
  disabled: false,
});

function usePromptInput() {
  return React.useContext(PromptInputContext);
}

interface PromptInputProps {
  isLoading?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
  maxHeight?: number | string;
  onSubmit?: () => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

const PromptInput = React.forwardRef<HTMLDivElement, PromptInputProps>(
  (
    {
      className,
      isLoading = false,
      maxHeight = 240,
      value,
      onValueChange,
      onSubmit,
      children,
      disabled = false,
    },
    ref,
  ) => {
    const [internalValue, setInternalValue] = React.useState(value || "");
    const currentValue = value ?? internalValue;

    const handleChange = (newValue: string) => {
      setInternalValue(newValue);
      onValueChange?.(newValue);
    };

    return (
      <PromptInputContext.Provider
        value={{
          isLoading,
          value: currentValue,
          setValue: onValueChange ?? handleChange,
          maxHeight,
          onSubmit,
          disabled,
        }}
      >
        <div
          ref={ref}
          className={cn(
            "ai-prompt-box rounded-3xl border border-[#444444] bg-[#1f2023] p-2 shadow-[0_8px_30px_rgba(0,0,0,0.24)] transition-all duration-300",
            isLoading && "border-red-500/70",
            className,
          )}
        >
          {children}
        </div>
      </PromptInputContext.Provider>
    );
  },
);
PromptInput.displayName = "PromptInput";

interface PromptInputTextareaProps {
  disableAutosize?: boolean;
  placeholder?: string;
}

const PromptInputTextarea = ({
  className,
  onKeyDown,
  disableAutosize = false,
  placeholder,
  ...props
}: PromptInputTextareaProps & React.ComponentProps<typeof Textarea>) => {
  const { value, setValue, maxHeight, onSubmit, disabled } = usePromptInput();
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    if (disableAutosize || !textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    textareaRef.current.style.height =
      typeof maxHeight === "number"
        ? `${Math.min(textareaRef.current.scrollHeight, maxHeight)}px`
        : `min(${textareaRef.current.scrollHeight}px, ${maxHeight})`;
  }, [value, maxHeight, disableAutosize]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSubmit?.();
    }
    onKeyDown?.(event);
  };

  return (
    <Textarea
      ref={textareaRef}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      className={cn("text-base", className)}
      disabled={disabled}
      placeholder={placeholder}
      {...props}
    />
  );
};

export interface ModelOption {
  id: string;
  label: string;
}

export interface PromptInputBoxProps {
  onSend?: (message: string) => void;
  isLoading?: boolean;
  placeholder?: string;
  className?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  modelOptions?: ModelOption[];
  selectedModelKey?: string;
  onModelChange?: (key: string) => void;
}

export const PromptInputBox = React.forwardRef<HTMLDivElement, PromptInputBoxProps>(
  (
    {
      onSend = () => {},
      isLoading = false,
      placeholder = "Pregunta lo que quieras...",
      className,
      value,
      onValueChange,
      disabled = false,
      modelOptions,
      selectedModelKey,
      onModelChange,
    },
    ref,
  ) => {
    usePromptBoxStyles();

    const [internalInput, setInternalInput] = React.useState("");
    const input = value ?? internalInput;
    const setInput = onValueChange ?? setInternalInput;
    const promptBoxRef = React.useRef<HTMLDivElement>(null);
    const [isModelMenuOpen, setIsModelMenuOpen] = React.useState(false);
    const modelMenuRef = React.useRef<HTMLDivElement>(null);

    const handleSubmit = React.useCallback(() => {
      if (!input.trim()) return;
      onSend(input);
      setInput("");
    }, [input, onSend, setInput]);

    React.useEffect(() => {
      if (!isModelMenuOpen) return;
      const handleClickOutside = (event: MouseEvent) => {
        if (modelMenuRef.current && !modelMenuRef.current.contains(event.target as Node)) {
          setIsModelMenuOpen(false);
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [isModelMenuOpen]);

    const hasContent = input.trim() !== "";
    const selectedModel = modelOptions?.find((o) => o.id === selectedModelKey);

    return (
      <PromptInput
        value={input}
        onValueChange={setInput}
        isLoading={isLoading}
        onSubmit={handleSubmit}
        className={cn(
          "w-full border-[#444444] bg-[#1f2023] shadow-[0_8px_30px_rgba(0,0,0,0.24)] transition-all duration-300 ease-in-out",
          className,
        )}
        disabled={disabled}
        ref={ref || promptBoxRef}
      >
        <PromptInputTextarea
          placeholder={placeholder}
          className="text-base"
        />

        <div className="flex items-center justify-between gap-2 p-0 pt-2">
          <div className="flex min-w-0 items-center">
            {modelOptions && modelOptions.length > 0 && onModelChange ? (
              <div ref={modelMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsModelMenuOpen((current) => !current)}
                  className={cn(
                    "flex h-7 items-center gap-1 rounded-full border px-2.5 py-0.5 transition-all text-[12px]",
                    isModelMenuOpen
                      ? "border-[#444444] bg-[#2a2a2e] text-white"
                      : "border-transparent bg-transparent text-[#9ca3af] hover:text-[#d1d5db]",
                  )}
                >
                  <span className="font-medium">{selectedModel?.label ?? "Model"}</span>
                  <ChevronDown className={cn("h-3 w-3 transition-transform", isModelMenuOpen && "rotate-180")} />
                </button>

                {isModelMenuOpen ? (
                  <div className="absolute bottom-[calc(100%+8px)] left-0 z-50 min-w-[160px] rounded-[14px] border border-[#333333] bg-[#1f2023] p-1.5 shadow-[0_24px_80px_-56px_rgba(0,0,0,0.75)]">
                    {modelOptions.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          onModelChange(option.id);
                          setIsModelMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[12px] text-white transition hover:bg-white/10"
                      >
                        <span className="font-medium">{option.label}</span>
                        {selectedModelKey === option.id ? <Check className="h-3.5 w-3.5" /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={(!hasContent && !isLoading) || disabled}
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-200",
              isLoading
                ? "bg-white text-[#1f2023]"
                : hasContent
                  ? "bg-white text-[#1f2023] hover:bg-white/80"
                  : "bg-transparent text-[#5a5a5e] cursor-not-allowed",
            )}
          >
            {isLoading ? (
              <Square className="h-4 w-4 animate-pulse fill-current" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </PromptInput>
    );
  },
);
PromptInputBox.displayName = "PromptInputBox";