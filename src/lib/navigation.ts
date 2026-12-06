import type { View } from "@/lib/globe";

export type QuizPhase = "home" | "play" | "result";

/** Default globe rotation when idle on the topic picker (matches contour-app initial view). */
export const DEFAULT_GLOBE_ROTATE: [number, number] = [-12, -18];

export type LeaveRoundUiState = {
  phase: "home";
  round: null;
  lock: null;
  note: null;
  review: null;
};

/** Clears in-round UI state when returning to the topic picker. Memory / streak are untouched. */
export function leaveRoundUiState(): LeaveRoundUiState {
  return {
    phase: "home",
    round: null,
    lock: null,
    note: null,
    review: null,
  };
}

/** Reset pan and zoom so the next round starts from the default whole-Earth view. */
export function resetGlobeView(view: View): void {
  view.rotate = [DEFAULT_GLOBE_ROTATE[0], DEFAULT_GLOBE_ROTATE[1]];
  if (view.base > 0) {
    view.scale = view.base;
  }
}