import { describe, it, expect } from "vitest";
import {
  isUuid,
  slugifyTourName,
  generateUniqueServiceSlug,
} from "../../serviceSlug.js";

describe("Tour SEO Slug Utility", () => {
  it("detects valid UUIDs vs slugs accurately", () => {
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUuid("phi-phi-island-speedboat-tour")).toBe(false);
    expect(isUuid("")).toBe(false);
  });

  it("generates lowercase hyphen-separated URL-safe slugs and strips special/accented characters", () => {
    expect(slugifyTourName("Phi Phi Island Speedboat Tour!")).toBe(
      "phi-phi-island-speedboat-tour"
    );
    expect(slugifyTourName("Jet Ski & Snorkelling — Café Edition")).toBe(
      "jet-ski-and-snorkelling-cafe-edition"
    );
    expect(slugifyTourName("ภูเก็ต ทัวร์")).toBe("tour");
  });

  it("handles duplicate tour names safely with incremental numeric suffixes", async () => {
    const existing = new Set([
      "phi-phi-island-tour",
      "phi-phi-island-tour-2",
    ]);

    const slug = await generateUniqueServiceSlug(
      "Phi Phi Island Tour",
      async (candidate) => existing.has(candidate)
    );

    expect(slug).toBe("phi-phi-island-tour-3");
  });
});
