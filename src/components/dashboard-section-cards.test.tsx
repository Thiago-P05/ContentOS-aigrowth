import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardSectionCards } from "@/components/dashboard-section-cards";
import type { DashboardTrendMetricKey } from "@/lib/types";

function render(key: DashboardTrendMetricKey, value: number) {
  return renderToStaticMarkup(
    <DashboardSectionCards
      cards={[{ key, label: "Metrica", value: "160", comparison: { value, label: "vs. periodo ant." } }]}
      selectedMetric={key}
      onMetricChange={() => undefined}
    />,
  );
}

describe("DashboardSectionCards comparison colors", () => {
  it("muestra en rojo el aumento de suscriptores perdidos", () => {
    const html = render("subscribersLost", 160);
    expect(html).toContain("+160.0%");
    expect(html).toContain("text-danger");
    expect(html).not.toContain("text-success");
  });

  it("muestra en verde una mejora de suscriptores perdidos y en rojo una caida de views", () => {
    expect(render("subscribersLost", -20)).toContain("text-success");
    const views = render("views", -10);
    expect(views).toContain("text-danger");
    expect(render("views", 10)).toContain("text-success");
  });
});
