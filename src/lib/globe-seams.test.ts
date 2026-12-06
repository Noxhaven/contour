import { describe, expect, it } from "vitest";
import { continentHighlightMeshes } from "@/lib/globe";

describe("continent reveal seams", () => {
  it("packs North America highlight meshes for per-country fill and stroke", () => {
    const meshes = continentHighlightMeshes("North America");
    expect(meshes.length).toBeGreaterThan(0);
  });
});