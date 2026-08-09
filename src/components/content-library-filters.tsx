"use client";

import { Filter } from "lucide-react";
import { useRouter } from "next/navigation";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type LibraryRange = "all" | "last30" | "last60" | "last90";
type ContentSection = "all" | "reels" | "videos" | "stories" | "carousel";
type PlatformFilter = "all" | "instagram" | "tiktok" | "youtube";

const timeOptions: Array<{ value: LibraryRange; label: string }> = [
  { value: "last30", label: "30 Dias" },
  { value: "last60", label: "60 Dias" },
  { value: "last90", label: "90 Dias" },
  { value: "all", label: "Todos" },
];
const contentOptions: Array<{ value: ContentSection; label: string }> = [
  { value: "all", label: "Todo el contenido" },
  { value: "reels", label: "Reels" },
  { value: "videos", label: "Videos" },
  { value: "stories", label: "Historias" },
  { value: "carousel", label: "Carruseles" },
];
const platformOptions: Array<{ value: PlatformFilter; label: string }> = [
  { value: "all", label: "Todas las plataformas" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
];

type Props = {
  range: LibraryRange;
  section: ContentSection;
  platform: PlatformFilter;
  connectionId: string;
  connections: Array<{ id: string; label: string; platform: PlatformFilter }>;
  query: string;
  sort: "recent" | "top";
};

function LibraryFilterSelect({ value, onValueChange, options }: { value: string; onValueChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
      <SelectContent position="popper"><SelectGroup>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>
  );
}

export function ContentLibraryFilters({ range, section, platform, connectionId, connections, query, sort }: Props) {
  const router = useRouter();
  const accountOptions = connections.filter((connection) => platform === "all" || connection.platform === platform);

  const navigate = (patch: Partial<Pick<Props, "range" | "section" | "platform" | "connectionId">>) => {
    const next = { range, section, platform, connectionId, ...patch };
    const params = new URLSearchParams();
    if (next.range !== "all") params.set("range", next.range);
    if (next.section !== "all") params.set("section", next.section);
    if (next.platform !== "all") params.set("platform", next.platform);
    if (next.connectionId !== "all") params.set("connection", next.connectionId);
    if (query) params.set("q", query);
    if (sort !== "recent") params.set("sort", sort);
    const search = params.toString();
    router.push(search ? `/content?${search}` : "/content");
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface/40 p-3">
      <span className="flex items-center gap-1.5 text-xs font-medium text-secondary-foreground"><Filter className="size-3.5" />Filtros</span>
      <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Tiempo</span><LibraryFilterSelect value={range} onValueChange={(value) => navigate({ range: value as LibraryRange })} options={timeOptions} /></div>
      <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Contenido</span><LibraryFilterSelect value={section} onValueChange={(value) => navigate({ section: value as ContentSection })} options={contentOptions} /></div>
      <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Plataforma</span><LibraryFilterSelect value={platform} onValueChange={(value) => navigate({ platform: value as PlatformFilter, connectionId: "all" })} options={platformOptions} /></div>
      <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Cuenta</span><LibraryFilterSelect value={connectionId} onValueChange={(value) => navigate({ connectionId: value })} options={[{ value: "all", label: "Todas las cuentas" }, ...accountOptions.map((connection) => ({ value: connection.id, label: connection.label }))]} /></div>
    </div>
  );
}
