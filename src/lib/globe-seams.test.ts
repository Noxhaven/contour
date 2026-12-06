import { describe, expect, it } from "vitest";
import {
  continentHighlightMeshes,
  continentHighlightStrokeMeshes,
  isUsCanadaFortyNinthEdge,
} from "@/lib/globe";

function nanVerts(meshes: Float32Array[]): number {
  let n = 0;
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.length; i += 3) {
      if (!Number.isFinite(mesh[i])) n++;
    }
  }
  return n;
}

describe("continent reveal seams", () => {
  it("detects US–Canada 49th-parallel segments", () => {
    expect(isUsCanadaFortyNinthEdge([-120, 49], [-115, 49.05])).toBe(true);
    expect(isUsCanadaFortyNinthEdge([-100, 48], [-99, 48.5])).toBe(false);
  });

  it("breaks North America highlight strokes at the 49th parallel", () => {
    const fill = continentHighlightMeshes("North America");
    const stroke = continentHighlightStrokeMeshes("North America");
    expect(fill.length).toBeGreaterThan(0);
    expect(stroke.length).toBe(fill.length);
    expect(nanVerts(stroke)).toBeGreaterThan(nanVerts(fill));
  });
});