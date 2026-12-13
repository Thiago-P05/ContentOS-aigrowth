import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { ScriptDrawer } from "./script-drawer";
import type { ContentScript } from "@/lib/types";

const initial = new URLSearchParams(location.search).get("content") ?? "";
const script: ContentScript = {
  id: "fixture", title: "Guion de prueba", status: "drafting", workflowColumnId: "draft",
  format: null, scheduledAt: null, sourceContentItemId: null, sourceContentItemIds: ["pieza-a", "pieza-b"],
  targetPlatforms: [], targetConnectionIds: [],
  creatorKind: "manual", creatorName: null, creatorAgentId: null, createdAt: "", updatedAt: "2026-01-01T00:00:00.000Z",
  document: { blocks: [{ id: "block", type: "paragraph", content: initial }], images: [] },
};
const fixture = window as typeof window & {
  saves: ContentScript[];
  closeCount: number;
  resolveUpload?: () => void;
  holdSave?: boolean;
  releaseSave?: () => void;
  applyExternalScript?: (patch: Partial<ContentScript>) => void;
};
fixture.saves = [];
fixture.closeCount = 0;
window.fetch = async () => {
  await new Promise<void>((resolve) => { fixture.resolveUpload = resolve; });
  return new Response(JSON.stringify({ image: { id: "img", storagePath: "scripts/fixture/img.png", alt: "Adjunto" } }), { status: 200 });
};

let clock = 0;
function nextUpdatedAt() {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString();
}

function App() {
  const [open, setOpen] = useState(true);
  const [current, setCurrent] = useState(script);

  useEffect(() => {
    fixture.applyExternalScript = (patch) => {
      setCurrent((previous) => ({ ...previous, ...patch, updatedAt: nextUpdatedAt() }));
    };
    return () => { fixture.applyExternalScript = undefined; };
  }, []);

  return <ScriptDrawer
    script={open ? current : null}
    allowImageUploads={new URLSearchParams(location.search).get("uploads") !== "no"}
    connections={[]}
    workflowColumns={[{ id: "draft", name: "Borrador", position: 0, lifecycle: "active", isDefault: true, legacyStatus: "drafting", createdAt: "", updatedAt: "" }]}
    onClose={() => { fixture.closeCount++; setOpen(false); }}
    onSave={async (snapshot) => {
      fixture.saves.push(structuredClone(snapshot));
      if (fixture.holdSave) await new Promise<void>((resolve) => { fixture.releaseSave = resolve; });
      setCurrent({ ...snapshot, updatedAt: nextUpdatedAt() });
    }}
    onDelete={async () => {}}
  />;
}

createRoot(document.getElementById("app")!).render(<App />);
