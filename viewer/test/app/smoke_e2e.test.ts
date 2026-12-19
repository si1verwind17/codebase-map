// The one browser test CI runs: the built page starts, its inlined layout worker runs, and a floor opens, with no page
// error. It holds what a bundler can break and nothing that depends on speed, so it passes on a small machine without a
// GPU; the other browser tests need a fast one and run before a merge (DEVELOPMENT.md, Workflow). Needs `npm run build`
// first and a Chromium: VIZ_CHROMIUM=/usr/bin/chromium npm run smoke. A VIZ_CHROMIUM that is not there fails, not skips.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";
import { GL_ARGS } from "../gl";

const CHROMIUM = process.env.VIZ_CHROMIUM ?? "";
const BUILT = new URL("../../../skills/visualizing-codebases/viewer/dist/viewer.html", import.meta.url);
const WAIT = { timeout: 60_000 };

describe.runIf(CHROMIUM)("the built viewer starts", () => {
  it("draws the first floor, plans in the layout worker and opens a service's floor, with no page error", async () => {
    const map = readFileSync(new URL("../fixtures/shop.code-map.json", import.meta.url), "utf8");
    const dir = mkdtempSync(join(tmpdir(), "viz-smoke-"));
    const file = join(dir, "index.html");
    writeFileSync(file, readFileSync(BUILT, "utf8").replace("/*CODE_MAP*/", () => map.replaceAll("<", "\\u003c")));
    const errors: string[] = [];
    try {
      const browser = await chromium.launch({ executablePath: CHROMIUM, args: GL_ARGS });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
        await page.goto("file://" + file);
        // a page whose script does not parse never draws: report its error, not the wait that ran out
        await page.waitForSelector("canvas[data-camera=idle]", WAIT).catch((e: Error) => { throw new Error([...errors, e.message].join("\n")); });
        const attr = (n: string) => page.locator("canvas").getAttribute(n);
        const first = await attr("data-floor");
        await page.getByRole("searchbox", { name: "Find a node by name or code" }).fill("worker");
        await page.locator(".rail .list button").filter({ hasText: /^S\d\s*worker/ }).first().click(WAIT);
        await page.locator(".floors button.down:enabled").click(WAIT);
        await page.waitForFunction((f) => {
          const c = document.querySelector("canvas")!;
          return c.dataset.floor !== f && c.dataset.camera === "idle";
        }, first, WAIT);
        await page.waitForFunction(() => document.querySelector("canvas")!.dataset.planner, null, WAIT);
        expect(await attr("data-planner"), "floors are planned in the worker, not on the page as a fallback").toBe("worker");
      } finally {
        await browser.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(errors).toEqual([]);
  }, 180_000);
});
