import { beforeAll, expect } from "vitest";

beforeAll(async () => {
  const path = expect.getState().testPath ?? "";
  if (path.includes("globe-load.test.ts")) return;
  const { loadWorld } = await import("@/lib/globe");
  await loadWorld();
});