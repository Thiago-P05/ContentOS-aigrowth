"use client";

import {
  type ReactNode,
  type RefObject,
} from "react";
import { PromptInputBox, type ModelOption } from "@/components/ui/ai-prompt-box";
import { cn } from "@/lib/utils";

type RuixenMoonChatProps = {
  title?: string;
  subtitle?: string;
  value: string;
  onValueChange: (value: string) => void;
  onSend: (message: string) => void;
  placeholder?: string;
  disabled?: boolean;
  isLoading?: boolean;
  showWelcome?: boolean;
  content?: ReactNode;
  contentRef?: RefObject<HTMLDivElement | null>;
  topLeft?: ReactNode;
  aboveInput?: ReactNode;
  modelOptions?: ModelOption[];
  selectedModelKey?: string;
  onModelChange?: (key: string) => void;
};

export default function RuixenMoonChat({
  title = "Mimir AI",
  subtitle = "Build something amazing — just start typing below.",
  value,
  onValueChange,
  onSend,
  placeholder = "Pregunta lo que quieras...",
  disabled = false,
  isLoading = false,
  showWelcome = true,
  content,
  contentRef,
  topLeft,
  aboveInput,
  modelOptions,
  selectedModelKey,
  onModelChange,
}: RuixenMoonChatProps) {
  return (
    <div className="relative flex h-[calc(100vh-1.5rem)] w-full flex-col items-center overflow-hidden rounded-[20px] bg-black">
      {topLeft ? (
        <div className="absolute left-4 top-4 z-20 sm:left-6 sm:top-6">{topLeft}</div>
      ) : null}

      {showWelcome ? (
        <div className="relative z-10 flex flex-1 w-full flex-col items-center justify-center px-4">
          <div className="text-center">
            <h1 className="text-4xl font-semibold text-white drop-shadow-sm">
              {title}
            </h1>
            <p className="mt-2 text-neutral-200">{subtitle}</p>
          </div>
        </div>
      ) : (
        <div ref={contentRef} className="relative z-10 flex-1 w-full overflow-y-auto bg-black">
          <div className="mx-auto w-full max-w-4xl px-4 pb-8 pt-24 sm:px-6 lg:px-8">
            {content}
          </div>
        </div>
      )}

      <div
        className={cn(
          "relative z-10 w-full max-w-3xl px-4 sm:px-6",
          showWelcome ? "mb-[20vh]" : "mb-8",
        )}
      >
        {aboveInput ? <div className="mb-3">{aboveInput}</div> : null}

        <PromptInputBox
          onSend={onSend}
          value={value}
          onValueChange={onValueChange}
          placeholder={placeholder}
          disabled={disabled}
          isLoading={isLoading}
          modelOptions={modelOptions}
          selectedModelKey={selectedModelKey}
          onModelChange={onModelChange}
        />
      </div>
    </div>
  );
}