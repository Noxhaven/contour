import { afterEach, describe, expect, it } from "vitest";
import { loadWorld, resetWorldStateForTests, setAtlasImporterForTests } from "@/lib/globe";

describe("loadWorld atlas chunk", () => {
  afterEach(() => {
    setAtlasImporterForTests(() => import("@/data/atlas.json"));
    resetWorldStateForTests();
  });

  it("clears the cached promise after a chunk load failure so retry can fetch again", async () => {
    let attempts = 0;
    setAtlasImporterForTests(() => {
      attempts++;
      if (attempts === 1) return Promise.reject(new Error("chunk load failed"));
      return import("@/data/atlas.json");
    });
    resetWorldStateForTests();
    await expect(loadWorld()).rejects.toThrow("chunk load failed");
    await expect(loadWorld()).resolves.toMatchObject({ items: expect.any(Array) });
    expect(attempts).toBe(2);
  });
});