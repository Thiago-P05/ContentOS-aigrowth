import type { Platform, PlatformFilter } from "@/lib/types";

export const PLATFORM_OPTIONS: Array<{ value: PlatformFilter; label: string }> = [
  { value: "all", label: "Todo" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];

export const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
};

export function normalizePlatformFilter(value: string | null | undefined): PlatformFilter {
  return PLATFORM_OPTIONS.some((option) => option.value === value)
    ? (value as PlatformFilter)
    : "all";
}

export function normalizePlatform(value: string | null | undefined): Platform | null {
  if (value === "instagram" || value === "tiktok") {
    return value;
  }

  return null;
}

export function getPlatformLabel(platform: Platform | PlatformFilter) {
  if (platform === "all") {
    return "Todo";
  }

  return PLATFORM_LABELS[platform];
}
