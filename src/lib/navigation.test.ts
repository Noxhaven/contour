import { describe, expect, it } from "vitest";
import { DEFAULT_GLOBE_ROTATE, leaveRoundUiState, resetGlobeView } from "@/lib/navigation";
import type { View } from "@/lib/globe";

describe("leaveRoundUiState", () => {
  it("returns home phase and clears round UI without touching memory", () => {
    expect(leaveRoundUiState()).toEqual({
      phase: "home",
      round: null,
      lock: null,
      note: null,
      review: null,
    });
  });
});

describe("resetGlobeView", () => {
  it("restores default rotation and scale relative to base", () => {
    const view: View = { rotate: [40, 60], scale: 800, base: 200 };
    resetGlobeView(view);
    expect(view.rotate).toEqual(DEFAULT_GLOBE_ROTATE);
    expect(view.scale).toBe(200);
  });

  it("leaves scale unchanged when base is not set yet", () => {
    const view: View = { rotate: [10, 20], scale: 150, base: 0 };
    resetGlobeView(view);
    expect(view.rotate).toEqual(DEFAULT_GLOBE_ROTATE);
    expect(view.scale).toBe(150);
  });
});