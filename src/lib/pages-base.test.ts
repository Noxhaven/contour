import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../..", import.meta.url);

describe("GitHub Pages base path", () => {
  it("serves public links under /contour/ instead of the domain root", () => {
    const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
    const base = vite.match(/base:\s*"([^"]*)"/);
    expect(base?.[1], 'Set base: "/contour/" in vite.config.ts so GitHub Pages project URLs resolve.').toBe("/contour/");

    const html = readFileSync(new URL("index.html", root), "utf8");
    const hrefs = [...html.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1]);
    for (const href of hrefs) {
      expect(
        href.startsWith("/"),
        `href="${href}" is root-absolute and ignores Vite base "/contour/". Write it as %BASE_URL%... (this broke the favicon on GitHub Pages).`,
      ).toBe(false);
    }
    expect(hrefs).toContain("%BASE_URL%favicon.svg");
  });
});
