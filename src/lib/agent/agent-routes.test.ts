// The cards the agent shows carry in-app links. Nothing else checks those strings, so this keeps every one of
// them pointing at a screen that exists: a typo here would be a dead "Open" button in the chat.
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  KAGGLE_TOOL_NAMES,
  runKaggleTool,
  type KaggleToolRuntime,
} from "../../../expo/lib/agent/tools";

const APP_DIR = path.join(import.meta.dirname, "../../../expo/app");

/** Every route the app can navigate to, from the files under `expo/app`. */
function routePaths(): Set<string> {
  const routes = new Set<string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // `(tabs)` and the like are groups that do not appear in a URL.
        const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
        walk(next, `${prefix}${segment}`);
        continue;
      }
      if (!entry.name.endsWith(".tsx") || entry.name.includes(".web.")) continue;
      if (entry.name === "_layout.tsx" || entry.name === "+not-found.tsx") continue;
      const name = entry.name.replace(/\.tsx$/, "");
      const route = name === "index" ? prefix || "/" : `${prefix}/${name}`;
      routes.add(route.replace(/\/+/g, "/") || "/");
    }
  };
  walk(APP_DIR, "");
  return routes;
}

function fakeRuntime(): KaggleToolRuntime {
  const view = {
    jobId: "gpucalc/house-prices#v3",
    title: "House prices",
    status: "running" as const,
    versionLabel: "v3",
    failureMessage: null,
    sessionId: null,
    checkedAt: Date.now(),
    notebookUrl: "https://www.kaggle.com/code/gpucalc/house-prices",
  };
  return {
    async snapshot() {
      return { connected: true, username: "gpucalc", runs: [], activeRuns: 0, savedFiles: 0 };
    },
    async createAndRun(request) {
      return {
        jobId: `${request.notebookRef}#v1`,
        title: request.title,
        status: "queued" as const,
        versionLabel: "v1",
        notebookUrl: `https://www.kaggle.com/code/${request.notebookRef}`,
        duplicate: false,
      };
    },
    async jobStatus() {
      return view;
    },
    async jobLogs() {
      return {
        jobId: view.jobId,
        status: "running" as const,
        log: "line",
        truncated: false,
        failureMessage: null,
      };
    },
    async saveOutputs() {
      return {
        jobId: view.jobId,
        files: [{ name: "metrics.csv", bytes: 1024 }],
        saved: 1,
        skipped: [],
      };
    },
    async cancel() {
      return {
        jobId: view.jobId,
        cancelled: false,
        status: "running" as const,
        message: "no session",
        sessionId: null,
        notebookUrl: view.notebookUrl,
      };
    },
  };
}

describe("links the sidebar puts in front of everyone", () => {
  it("only navigates to screens this app has", async () => {
    const source = await readFile(
      path.join(APP_DIR, "../components/navigation/EmptyFaceSidebar.tsx"),
      "utf8",
    );
    // Both shapes the drawer navigates with: `router.navigate("…")` and the `go("…")` helper for destinations.
    const targets = [
      ...source.matchAll(/router\.(?:navigate|push)\(`?"([^"`$]+)"/g),
      ...source.matchAll(/\bgo\("([^"$]+)"\)/g),
    ].map((match) => match[1] ?? "");

    expect(targets.length).toBeGreaterThan(0);
    const routes = routePaths();
    for (const target of targets) {
      expect(routes.has(target.split("?")[0] ?? target)).toBe(true);
    }
  });
});

describe("links the agent puts in the chat", () => {
  it("all point at screens this app actually has", async () => {
    const routes = routePaths();
    expect(routes.has("/")).toBe(true);
    expect(routes.has("/kaggle")).toBe(true);
    expect(routes.has("/kaggle-run")).toBe(true);

    const runtime = fakeRuntime();
    const argumentsFor = JSON.stringify({
      jobId: "gpucalc/house-prices#v3",
      code: "print(1)",
      title: "House prices",
    });

    const hrefs: string[] = [];
    for (const name of KAGGLE_TOOL_NAMES) {
      const outcome = await runKaggleTool(name, argumentsFor, runtime);
      if (outcome.event.href) hrefs.push(outcome.event.href);
    }

    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      const pathname = href.split("?")[0] ?? href;
      expect(routes.has(pathname)).toBe(true);
    }
  });

  it("sends a disconnected person to the connect screen", async () => {
    const routes = routePaths();
    const runtime: KaggleToolRuntime = {
      ...fakeRuntime(),
      async snapshot() {
        return { connected: false, username: null, runs: [], activeRuns: 0, savedFiles: 0 };
      },
    };

    const outcome = await runKaggleTool("kaggle_status", "{}", runtime);
    const pathname = (outcome.event.href ?? "").split("?")[0] ?? "";

    expect(routes.has(pathname)).toBe(true);
    expect(pathname).toBe("/kaggle");
  });
});
