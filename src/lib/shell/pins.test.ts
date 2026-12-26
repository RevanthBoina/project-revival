// The sidebar's two lists are pure functions over saved conversations, so they are tested without React: the
// grouping has to hold across midnight and week boundaries, and a pin must never point at a chat that is gone.
import { describe, expect, it } from "vitest";

import type { Conversation } from "../../../expo/lib/conversation";
import {
  daysAgo,
  historySections,
  pinnedConversations,
  sanitizePins,
  togglePin,
} from "../../../expo/lib/pins";

const NOW = new Date(2026, 11, 26, 10, 30, 0).getTime();
const HOUR = 3_600_000;
const DAY = 86_400_000;

function chat(id: string, updatedAt: number): Conversation {
  return {
    id,
    title: id,
    createdAt: updatedAt,
    updatedAt,
    messages: [],
  };
}

describe("history grouping in the sidebar", () => {
  it("groups newest first under Today, Yesterday, the previous week and older", () => {
    const sections = historySections(
      [
        chat("old", NOW - 30 * DAY),
        chat("today-early", new Date(2026, 11, 26, 0, 5).getTime()),
        chat("yesterday-late", new Date(2026, 11, 25, 23, 50).getTime()),
        chat("week", NOW - 4 * DAY),
        chat("today-late", NOW - HOUR),
      ],
      NOW,
    );

    expect(sections.map((section) => section.label)).toEqual([
      "Today",
      "Yesterday",
      "Previous 7 days",
      "Older",
    ]);
    expect(sections[0]?.items.map((item) => item.id)).toEqual(["today-late", "today-early"]);
    expect(sections[1]?.items.map((item) => item.id)).toEqual(["yesterday-late"]);
    expect(sections[3]?.items.map((item) => item.id)).toEqual(["old"]);
  });

  it("leaves out sections with nothing in them", () => {
    const sections = historySections([chat("only", NOW - HOUR)], NOW);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe("Today");
  });

  it("counts a late-night chat as yesterday even when less than a day has passed", () => {
    const justAfterMidnight = new Date(2026, 11, 26, 0, 20).getTime();
    const lateLastNight = new Date(2026, 11, 25, 23, 40).getTime();

    expect(daysAgo(lateLastNight, justAfterMidnight)).toBe(1);
    expect(historySections([chat("late", lateLastNight)], justAfterMidnight)[0]?.label).toBe(
      "Yesterday",
    );
  });
});

describe("pinned conversations", () => {
  const conversations = [chat("a", NOW), chat("b", NOW - DAY), chat("c", NOW - 2 * DAY)];

  it("keeps the order the person pinned, not the order of the list", () => {
    expect(pinnedConversations(conversations, ["c", "a"]).map((item) => item.id)).toEqual([
      "c",
      "a",
    ]);
  });

  it("skips a pin whose chat no longer exists", () => {
    expect(pinnedConversations(conversations, ["gone", "b"]).map((item) => item.id)).toEqual(["b"]);
  });

  it("toggles one pin without disturbing the others", () => {
    expect(togglePin(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(togglePin(["a", "b"], "a")).toEqual(["b"]);
  });

  it("reads saved pins back as known ids only, without duplicates", () => {
    const saved: unknown = ["a", "a", "gone", 42, null, "b"];

    expect(sanitizePins(saved, conversations)).toEqual(["a", "b"]);
    expect(sanitizePins("nonsense", conversations)).toEqual([]);
  });
});
