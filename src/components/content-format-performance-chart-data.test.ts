import { describe, expect, it } from "vitest";
import {
  MAX_FORMAT_PERFORMANCE_ENTRIES,
  selectTopFormatPerformance,
  shortenFormatLabel,
} from "@/components/content-format-performance-chart-data";
import { SCRIPT_FORMATS } from "@/lib/scripts";

type Entry = Parameters<typeof selectTopFormatPerformance>[0][number];

function entry(format: string, value: number | null): Entry {
  return {
    format,
    value,
    itemCount: value === null ? 0 : 1,
    observedItemCount: value === null ? 0 : 1,
  };
}

describe("selectTopFormatPerformance", () => {
  it("keeps at most five formats, the ones with the most views, highest first", () => {
    const result = selectTopFormatPerformance([
      entry("Texto", 10),
      entry("POV", 500),
      entry("Carrusel", 300),
      entry("Entrevista", 400),
      entry("Talking head", 200),
      entry("Video y pantalla", 100),
    ]);

    expect(MAX_FORMAT_PERFORMANCE_ENTRIES).toBe(5);
    expect(result).toEqual([
      { format: "POV", views: 500 },
      { format: "Entrevista", views: 400 },
      { format: "Carrusel", views: 300 },
      { format: "Talking head", views: 200 },
      { format: "Video y pantalla", views: 100 },
    ]);
  });

  it("returns every format when there are five or fewer", () => {
    expect(
      selectTopFormatPerformance([entry("POV", 5), entry("Texto", 9)]),
    ).toEqual([
      { format: "Texto", views: 9 },
      { format: "POV", views: 5 },
    ]);
    expect(selectTopFormatPerformance([])).toEqual([]);
  });

  it("keeps excluding Reel and Historia before taking the top five", () => {
    const result = selectTopFormatPerformance([
      entry("Reel", 9000),
      entry("Historia", 8000),
      entry("POV", 70),
      entry("Texto", 60),
      entry("Carrusel", 50),
      entry("Entrevista", 40),
      entry("Talking head", 30),
      entry("Video y pantalla", 20),
    ]);

    expect(result.map((datum) => datum.format)).toEqual([
      "POV",
      "Texto",
      "Carrusel",
      "Entrevista",
      "Talking head",
    ]);
  });

  it("treats formats without a usable value as zero views and ranks them last", () => {
    const result = selectTopFormatPerformance([
      entry("Texto", null),
      entry("POV", 0),
      entry("Carrusel", Number.NaN),
      entry("Entrevista", 25),
      entry("Talking head", Number.POSITIVE_INFINITY),
      entry("Video y pantalla", 1),
    ]);

    expect(result).toEqual([
      { format: "Entrevista", views: 25 },
      { format: "Video y pantalla", views: 1 },
      { format: "Texto", views: 0 },
      { format: "POV", views: 0 },
      { format: "Carrusel", views: 0 },
    ]);
  });

  it("keeps the incoming order on ties", () => {
    const result = selectTopFormatPerformance([
      entry("Carrusel", 10),
      entry("POV", 10),
      entry("Texto", 10),
    ]);

    expect(result.map((datum) => datum.format)).toEqual(["Carrusel", "POV", "Texto"]);
  });

  it("sorts unordered input without mutating it", () => {
    const input = [entry("Texto", 1), entry("POV", 3), entry("Carrusel", 2)];
    const snapshot = structuredClone(input);

    const result = selectTopFormatPerformance(input);

    expect(result.map((datum) => datum.format)).toEqual(["POV", "Carrusel", "Texto"]);
    expect(input).toEqual(snapshot);
  });

  it("honors a custom limit", () => {
    const result = selectTopFormatPerformance(
      [entry("Texto", 1), entry("POV", 3), entry("Carrusel", 2)],
      2,
    );

    expect(result.map((datum) => datum.format)).toEqual(["POV", "Carrusel"]);
  });
});

describe("shortenFormatLabel", () => {
  it("leaves every canonical script format untouched", () => {
    for (const format of SCRIPT_FORMATS) {
      expect(shortenFormatLabel(format)).toBe(format);
    }
  });

  it("cuts long custom names with an ellipsis", () => {
    expect(shortenFormatLabel("Formato personalizado extremadamente largo")).toBe("Formato personali…");
    expect(shortenFormatLabel("Electroencefalografia")).toBe("Electroenc…");
  });

  it("normalizes surrounding and repeated whitespace", () => {
    expect(shortenFormatLabel("  Talking   head ")).toBe("Talking head");
  });
});
