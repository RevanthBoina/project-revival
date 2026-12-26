// A drawer that opens under the screens it must cover is worse than no drawer: the modal window it used to live
// in let the Home screen paint over it on web. These assertions pin the shape that keeps it above the navigator.
import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const NAVIGATION_DIR = path.join(import.meta.dirname, "../../../expo/components/navigation");

describe("the sidebar overlay", () => {
  it("is mounted after the navigator, so it paints on top of every screen", async () => {
    const provider = await readFile(path.join(NAVIGATION_DIR, "SidebarProvider.tsx"), "utf8");
    const children = provider.indexOf("{children}");
    const drawer = provider.indexOf("<EmptyFaceSidebar");

    expect(children).toBeGreaterThan(-1);
    expect(drawer).toBeGreaterThan(children);
  });

  it("is an overlay inside the app, not a modal window of its own", async () => {
    const sidebar = await readFile(path.join(NAVIGATION_DIR, "EmptyFaceSidebar.tsx"), "utf8");

    // A modal owns its own window and can end up beneath the screens; the drawer must share their parent.
    expect(sidebar).not.toContain("<Modal");
    expect(sidebar).toContain("StyleSheet.absoluteFill");
    expect(sidebar).toMatch(/zIndex:\s*\d+/);
  });

  it("closes on its own for each platform without DOM code in shared files", async () => {
    const shared = await readFile(path.join(NAVIGATION_DIR, "use-sidebar-dismiss.ts"), "utf8");
    const web = await readFile(path.join(NAVIGATION_DIR, "use-sidebar-dismiss.web.ts"), "utf8");

    expect(shared).toContain("hardwareBackPress");
    expect(shared).not.toContain("document.");
    expect(web).toContain("Escape");
  });
});
