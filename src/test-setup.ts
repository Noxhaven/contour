import { beforeAll } from "vitest";
import { loadWorld } from "@/lib/globe";

beforeAll(async () => {
  await loadWorld();
});