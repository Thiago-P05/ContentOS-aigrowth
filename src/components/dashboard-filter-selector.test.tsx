import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DashboardFilterSelector } from "./dashboard-filter-selector";

const options = [
  { label: "Instagram", value: "instagram" },
  { label: "TikTok", value: "tiktok" },
  { label: "YouTube", value: "youtube", disabled: true },
];

function render(overrides: Partial<Parameters<typeof DashboardFilterSelector>[0]> = {}) {
  return renderToStaticMarkup(
    <DashboardFilterSelector
      options={options}
      active="instagram"
      buildHref={(value) => `/dashboard?platform=${value}`}
      {...overrides}
    />,
  );
}

describe("dashboard filter selector", () => {
  it("keeps real hrefs and marks the active option", () => {
    const html = render();

    expect(html).toContain('href="/dashboard?platform=instagram"');
    expect(html).toContain('href="/dashboard?platform=tiktok"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Instagram");
  });

  it("shows the pending platform without changing the active one", () => {
    const html = render({ pendingValue: "tiktok" });

    expect(html).toContain('data-pending="true"');
    expect(html).toContain('aria-busy="true"');
    // Only Instagram stays current while TikTok loads.
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("renders disabled options as non-links", () => {
    const html = render();

    expect(html).not.toContain("/dashboard?platform=youtube");
    expect(html).toContain('aria-disabled="true"');
  });

  it("does not call intent callbacks during a static render", () => {
    const onIntent = vi.fn();
    render({ onIntent });

    expect(onIntent).not.toHaveBeenCalled();
  });
});
