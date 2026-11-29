import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceLogo } from "./workspace-logo";
import { WorkspaceLogoUploader } from "./workspace-logo-uploader";
import { WorkspaceOnboarding } from "./workspace-onboarding";
import { WorkspaceSwitcher } from "./workspace-switcher";

const noop = () => {};

const WORKSPACES = [
  { id: "w1", name: "AI Growth", logoUrl: "https://cdn.example.com/ai-growth.png" },
  { id: "w2", name: "Marca personal", logoUrl: null },
  { id: "w3", name: "Un espacio de trabajo con un nombre extremadamente largo que no entra en la barra lateral", logoUrl: "javascript:alert(1)" },
];

function count(html: string, needle: string) {
  return html.split(needle).length - 1;
}

/** Shadow *utilities* only: `transition-[color,box-shadow]` is not a shadow. */
function shadowUtilities(html: string) {
  const tokens = [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
  return tokens.filter((token) => /^(?:[\w-]+:)*(?:drop-)?shadow(?:-|$)/.test(token));
}

describe("WorkspaceOnboarding (SSR)", () => {
  const html = renderToStaticMarkup(<WorkspaceOnboarding onSubmit={noop} />);

  it("explains what to do and offers exactly one required name field and one Crear button", () => {
    expect(html).toContain("Creá tu espacio de trabajo");
    expect(html).toContain("<h1");
    expect(count(html, "<input")).toBe(1);
    expect(count(html, "<textarea")).toBe(0);
    expect(count(html, "<select")).toBe(0);
    expect(html).toContain("Nombre del espacio de trabajo");
    expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*>Nombre del espacio de trabajo/);
    expect(html).toContain("required");
    expect(html).toContain('type="submit"');
    expect(html).toContain(">Crear<");
  });

  it("starts without errors and delegates native validation to its own messages", () => {
    expect(html).toMatch(/novalidate/i);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("aria-busy");
  });

  it("is flat: no cards, shadows or gradients", () => {
    expect(shadowUtilities(html)).toEqual([]);
    expect(html).not.toContain("gradient");
    expect(html).not.toContain("backdrop");
  });

  it("shows the request error accessibly and links it to the field", () => {
    const withError = renderToStaticMarkup(<WorkspaceOnboarding onSubmit={noop} errorMessage="Ya existe un espacio con ese nombre." />);
    expect(withError).toContain('role="alert"');
    expect(withError).toContain("Ya existe un espacio con ese nombre.");
    const describedBy = /aria-describedby="([^"]+)"/.exec(withError)?.[1] ?? "";
    expect(describedBy).toBeTruthy();
    expect(withError).toContain(`id="${describedBy}"`);
  });

  it("shows the loading state without changing the field count", () => {
    const loading = renderToStaticMarkup(<WorkspaceOnboarding onSubmit={noop} isSubmitting />);
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("Creando…");
    expect(loading).toContain('aria-disabled="true"');
    expect(loading).toContain("readOnly");
    expect(count(loading, "<input")).toBe(1);
  });

  it("supports the reusable «next» mode, with Cancelar only when it can be handled", () => {
    const next = renderToStaticMarkup(<WorkspaceOnboarding mode="next" onSubmit={noop} />);
    expect(next).toContain("Nuevo espacio de trabajo");
    expect(next).toContain("<h2");
    expect(next).not.toContain("<h1");
    expect(next).not.toContain("Cancelar");
    expect(count(next, "<input")).toBe(1);

    const cancellable = renderToStaticMarkup(<WorkspaceOnboarding mode="next" onSubmit={noop} onCancel={noop} />);
    expect(cancellable).toContain("Cancelar");
    expect(shadowUtilities(cancellable)).toEqual([]);
  });

  it("can hide its header and keeps an accessible name on the form", () => {
    const headless = renderToStaticMarkup(<WorkspaceOnboarding mode="next" onSubmit={noop} hideHeader />);
    expect(headless).not.toContain("<h2");
    expect(headless).toContain('aria-label="Nuevo espacio de trabajo"');
  });

  it("pre-fills a default name", () => {
    expect(renderToStaticMarkup(<WorkspaceOnboarding onSubmit={noop} defaultName="Mi marca" />)).toContain('value="Mi marca"');
  });
});

describe("WorkspaceSwitcher (SSR)", () => {
  const render = (props: Partial<React.ComponentProps<typeof WorkspaceSwitcher>> = {}) =>
    renderToStaticMarkup(
      <WorkspaceSwitcher
        workspaces={WORKSPACES}
        activeWorkspaceId="w1"
        onSelectWorkspace={noop}
        onCreateWorkspace={noop}
        {...props}
      />,
    );

  it("renders a closed menu button with the active name, its logo and one discreet arrow", () => {
    const html = render();
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Espacio de trabajo: AI Growth"');
    expect(html).toContain(">AI Growth<");
    expect(html).toContain('<img src="https://cdn.example.com/ai-growth.png"');
    expect(count(html, "lucide-chevron-down")).toBe(1);
    expect(count(html, "<button")).toBe(1);
  });

  it("falls back to initials when there is no logo", () => {
    const html = render({ activeWorkspaceId: "w2" });
    expect(html).toContain(">Marca personal<");
    expect(html).toContain(">MP<");
    expect(html).not.toContain("<img");
  });

  it("never renders an unsafe logo URL", () => {
    const html = render({ activeWorkspaceId: "w3" });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<img");
  });

  it("keeps long names in a truncating, shrinkable slot", () => {
    const html = render({ activeWorkspaceId: "w3" });
    expect(html).toContain("min-w-0 flex-1 truncate");
    expect(html).toContain("extremadamente largo");
  });

  it("compact mode shows no name but keeps an accessible name", () => {
    const html = render({ compact: true });
    expect(html).not.toContain(">AI Growth<");
    expect(html).toContain('aria-label="Espacio de trabajo: AI Growth"');
    expect(html).toContain('data-compact="true"');
    expect(count(html, "lucide-chevron-down")).toBe(1);
  });

  it("copes with an unknown active workspace and an empty list", () => {
    expect(render({ activeWorkspaceId: "nope" })).toContain("Elegí un espacio de trabajo");
    expect(render({ activeWorkspaceId: null, workspaces: [] })).toContain("Elegí un espacio de trabajo");
  });

  it("shows the switching and disabled states", () => {
    const switching = render({ isSwitching: true });
    expect(switching).toContain('aria-busy="true"');
    expect(switching).toContain("disabled");
    expect(switching).not.toContain("lucide-chevron-down");
    expect(render({ disabled: true })).toContain("disabled");
  });

  it("has no shadow of its own", () => {
    expect(shadowUtilities(render())).toEqual([]);
  });
});

describe("WorkspaceLogo (SSR)", () => {
  it("renders initials, aria-hidden, when no safe logo is given", () => {
    const html = renderToStaticMarkup(<WorkspaceLogo name="Marca personal" />);
    expect(html).toContain('<span aria-hidden="true">MP</span>');
  });

  it("renders a decorative image with a restrictive referrer policy", () => {
    const html = renderToStaticMarkup(<WorkspaceLogo name="X" logoUrl="/api/workspaces/1/logo" />);
    expect(html).toContain('src="/api/workspaces/1/logo"');
    expect(html).toContain('alt=""');
    expect(html).toMatch(/referrerpolicy="no-referrer"/i);
  });

  it("accepts blob: only for previews", () => {
    expect(renderToStaticMarkup(<WorkspaceLogo name="X" logoUrl="blob:https://app/1" />)).not.toContain("<img");
    expect(renderToStaticMarkup(<WorkspaceLogo name="X" logoUrl="blob:https://app/1" allowBlobUrl />)).toContain("<img");
  });
});

describe("WorkspaceLogoUploader (SSR)", () => {
  const render = (props: Partial<React.ComponentProps<typeof WorkspaceLogoUploader>> = {}) =>
    renderToStaticMarkup(<WorkspaceLogoUploader workspaceName="AI Growth" onUpload={noop} {...props} />);

  it("offers PNG/JPEG/WebP only, with the limit stated up front", () => {
    const html = render();
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(html).not.toContain("image/svg");
    expect(html).not.toMatch(/\.svg/i);
    expect(html).toContain("PNG, JPG o WebP. Máximo 2 MB.");
    expect(html).toContain("Subir logo");
    expect(html).not.toContain("Quitar");
  });

  it("switches to Cambiar/Quitar when there is a logo", () => {
    const html = render({ logoUrl: "https://cdn.example.com/a.png", onRemove: noop });
    expect(html).toContain("Cambiar logo");
    expect(html).toContain("Quitar");
    expect(html).toContain("<img");
  });

  it("ignores an unsafe saved logo", () => {
    const html = render({ logoUrl: "javascript:alert(1)", onRemove: noop });
    expect(html).toContain("Subir logo");
    expect(html).not.toContain("Quitar");
    expect(html).not.toContain("javascript:");
  });

  it("shows uploading and error states", () => {
    const uploading = render({ isUploading: true });
    expect(uploading).toContain("Subiendo…");
    expect(uploading).toContain('aria-disabled="true"');
    const failed = render({ errorMessage: "El servidor rechazó el archivo." });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("El servidor rechazó el archivo.");
  });

  it("does nothing with files at render time", () => {
    expect(render()).not.toContain("blob:");
  });
});
