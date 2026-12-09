import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import AboutPage from "./page";
import { parseYouTubeId } from "./youtube";

const REPOSITORY_URL = "https://github.com/example/contentos";

const render = () => renderToStaticMarkup(<AboutPage />);

const stubRepository = (value = REPOSITORY_URL) => {
  vi.stubEnv("NEXT_PUBLIC_REPOSITORY_URL", value);
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parseYouTubeId", () => {
  it("accepts exactly 11 URL-safe characters", () => {
    expect(parseYouTubeId("aB3_-xY9zQ0")).toBe("aB3_-xY9zQ0");
  });

  it.each([
    undefined,
    "",
    "short",
    "aB3_-xY9zQ01",
    " aB3_-xY9zQ0",
    "aB3_-xY9zQ0\n",
    "aB3_-xY9z?0",
    "https://youtu.be/aB3_-xY9zQ0",
  ])("rejects %j", (value) => {
    expect(parseYouTubeId(value)).toBeNull();
  });
});

describe("/about", () => {
  it("shows the exact heading and description", () => {
    const html = render();
    const heading = html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1] ?? "";

    expect(heading.replace(/<[^>]+>/g, "")).toBe("CONTENT-OS");
    expect(html).toContain(">Su sistema operativo de contenido opensource</p>");
  });

  it("puts both deploy options ahead of the video slot", () => {
    stubRepository();
    const html = render();

    expect(html).toContain("deploy in VPS");
    expect(html).toContain("Deploy in Vercel");
    expect(html).toContain(
      'href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fexample%2Fcontentos"',
    );
    expect(html.indexOf("deploy in VPS")).toBeLessThan(html.indexOf('data-slot="video-empty"'));
    expect(html.indexOf("Deploy in Vercel")).toBeLessThan(html.indexOf('data-slot="video-empty"'));
  });

  it("keeps the VPS steps closed, with manual configuration between the two command blocks", () => {
    stubRepository();
    const html = render();

    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/<section[^>]*hidden=""/);
    const order = ["cp .env.example .env", "Configurá a mano", "docker compose up -d --build"].map((text) => html.indexOf(text));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('href="https://github.com/example/contentos"');
    expect(html).toContain("git clone https://github.com/example/contentos.git");
    expect(html).toContain("cd contentos");
    expect(html).not.toMatch(/curl|\| *(ba)?sh\b/);
  });

  it("normalizes a .git repository URL", () => {
    stubRepository("https://github.com/example/contentos.git");
    const html = render();

    expect(html).toContain('href="https://github.com/example/contentos"');
    expect(html).toContain(
      'repository-url=https%3A%2F%2Fgithub.com%2Fexample%2Fcontentos"',
    );
    expect(html).not.toContain("contentos.git.git");
  });

  it("hides deploy actions when the repository URL is empty", () => {
    stubRepository("");
    const html = render();

    expect(html).not.toContain("deploy in VPS");
    expect(html).not.toContain("Deploy in Vercel");
    expect(html).not.toContain("github.com");
  });

  it.each([
    "http://github.com/example/contentos",
    "https://github.com/example",
    "https://github.com/example/contentos?ref=main",
    "https://gitlab.com/example/contentos",
    "https://user:pass@github.com/example/contentos",
    "https://github.com/example/contentos/extra",
  ])("hides deploy actions for invalid repository URL %j", (value) => {
    stubRepository(value);
    const html = render();

    expect(html).not.toContain("deploy in VPS");
    expect(html).not.toContain("Deploy in Vercel");
  });

  it("lists the five features", () => {
    const names = [...render().matchAll(/<h3[^>]*>.*?<\/svg>(.*?)<\/h3>/g)].map((match) => match[1]);

    expect(names).toEqual(["Dashboard", "Biblioteca", "Calendario", "Guiones", "Agentes MCP"]);
  });

  it.each(["", "invalid", "https://youtu.be/aB3_-xY9zQ0"])("shows the unconfigured video state for %j", (value) => {
    vi.stubEnv("NEXT_PUBLIC_CONTENTOS_YOUTUBE_ID", value);
    const html = render();

    expect(html).toContain("Video todavía no configurado");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("youtube");
  });

  it("embeds a valid video lazily from the no-cookie host, with a safe alternative link", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTENTOS_YOUTUBE_ID", "aB3_-xY9zQ0");
    const html = render();
    const iframe = html.match(/<iframe[^>]*>/)?.[0] ?? "";

    expect(iframe).toContain('src="https://www.youtube-nocookie.com/embed/aB3_-xY9zQ0"');
    expect(iframe).toContain('loading="lazy"');
    expect(iframe).toContain('title="');
    expect(html).toMatch(/<a href="https:\/\/www\.youtube\.com\/watch\?v=aB3_-xY9zQ0" target="_blank" rel="noopener noreferrer"/);
    expect(html).not.toContain("Video todavía no configurado");
  });
});
