import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ScriptDrawer } from "./script-drawer";
import type { ContentScript } from "@/lib/types";

const initial = new URLSearchParams(location.search).get("content") ?? "";
const script: ContentScript = {
  id: "fixture", title: "Guion de prueba", status: "drafting", workflowColumnId: "draft",
  format: null, scheduledAt: null, sourceContentItemId: null, targetPlatforms: [], targetConnectionIds: [],
  creatorKind: "manual", creatorName: null, creatorAgentId: null, createdAt: "", updatedAt: "",
  document: { blocks: [{ id: "block", type: "paragraph", content: initial }], images: [] },
};
const fixture = window as typeof window & { saves: ContentScript[]; closeCount: number; resolveUpload?: () => void; holdSave?: boolean; releaseSave?: () => void };
fixture.saves = [];
fixture.closeCount = 0;
window.fetch = async () => {
  await new Promise<void>((resolve) => { fixture.resolveUpload = resolve; });
  return new Response(JSON.stringify({ image: { id: "img", storagePath: "scripts/fixture/img.png", alt: "Adjunto" } }), { status: 200 });
};

function App() {
  const [open, setOpen] = useState(true);
  return <ScriptDrawer
    script={open ? script : null}
    allowImageUploads={new URLSearchParams(location.search).get("uploads") !== "no"}
    connections={[]}
    workflowColumns={[{ id: "draft", name: "Borrador", position: 0, lifecycle: "active", isDefault: true, legacyStatus: "drafting", createdAt: "", updatedAt: "" }]}
    onClose={() => { fixture.closeCount++; setOpen(false); }}
    onSave={async (snapshot) => {
      fixture.saves.push(structuredClone(snapshot));
      if (fixture.holdSave) await new Promise<void>((resolve) => { fixture.releaseSave = resolve; });
    }}
    onDelete={async () => {}}
  />;
}

createRoot(document.getElementById("app")!).render(<App />);
