import { describe, expect, it } from "vitest";
import { continentDrawMeshes, continentHighlightMeshes } from "@/lib/globe";

describe("continent reveal seams", () => {
  it("unions North America highlight meshes so internal borders are not stroked separately", () => {
    const merged = continentDrawMeshes("North America");
    const parts = continentHighlightMeshes("North America");
    expect(merged.length).toBeGreaterThan(0);
    expect(merged.length).toBeLessThan(parts.length);
  });
});