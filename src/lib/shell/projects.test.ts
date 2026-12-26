import { describe, expect, it } from "vitest";

import type { Conversation } from "../../../expo/lib/conversation";
import {
  chatsOf,
  chatsWithoutProject,
  createProject,
  deleteProject,
  projectName,
  projectSummaries,
  renameProject,
  sanitizeProjects,
  UNTITLED_PROJECT,
  type Project,
} from "../../../expo/lib/projects";

const conversation = (id: string, updatedAt: number, projectId?: string): Conversation => ({
  id,
  title: id,
  createdAt: 1,
  updatedAt,
  messages: [],
  ...(projectId ? { projectId } : {}),
});

describe("project names", () => {
  it("collapses whitespace and falls back to a title when empty", () => {
    expect(projectName("  My   film\nnotes ")).toBe("My film notes");
    expect(projectName("   ")).toBe(UNTITLED_PROJECT);
  });

  it("cuts a long name instead of wrapping it", () => {
    const name = projectName("a".repeat(80));
    expect(name.length).toBe(60);
    expect(name.endsWith("…")).toBe(true);
  });
});

describe("sanitising saved projects", () => {
  it("drops records that are not projects and duplicate ids", () => {
    const saved = [
      { id: "a", name: "A", createdAt: 1, updatedAt: 2 },
      { id: "a", name: "Again", createdAt: 1, updatedAt: 2 },
      { id: "", name: "No id", createdAt: 1, updatedAt: 2 },
      { id: "b", createdAt: 1 },
      "nonsense",
      null,
    ];
    expect(sanitizeProjects(saved).map((project) => project.id)).toEqual(["a"]);
    expect(sanitizeProjects(undefined)).toEqual([]);
  });

  it("names a project that was saved without one", () => {
    const saved = [{ id: "a", createdAt: 1, updatedAt: 2 }];
    expect(sanitizeProjects(saved)[0]?.name).toBe(UNTITLED_PROJECT);
  });
});

describe("a project's chats", () => {
  const projects: Project[] = [
    { id: "p1", name: "Film", createdAt: 1, updatedAt: 1 },
    { id: "p2", name: "Stills", createdAt: 1, updatedAt: 1 },
  ];
  const chats = [
    conversation("old", 10, "p1"),
    conversation("loose", 20),
    conversation("new", 30, "p1"),
    conversation("other", 40, "p2"),
    // Its project is gone: it must read as loose, not as belonging to a project that no longer exists.
    conversation("orphan", 50, "deleted"),
  ];

  it("lists them newest first", () => {
    expect(chatsOf(chats, "p1").map((chat) => chat.id)).toEqual(["new", "old"]);
  });

  it("treats chats of a deleted project as loose", () => {
    expect(chatsWithoutProject(chats, projects).map((chat) => chat.id)).toEqual([
      "orphan",
      "loose",
    ]);
  });

  it("counts chats and orders projects by their last activity", () => {
    const summaries = projectSummaries(projects, chats);
    // p2's single chat was touched last, so it leads even though p1 holds more chats.
    expect(summaries.map((item) => [item.project.id, item.chatCount])).toEqual([
      ["p2", 1],
      ["p1", 2],
    ]);
    expect(summaries[1]?.lastActivityAt).toBe(30);
  });

  it("puts empty projects last, by name", () => {
    const summaries = projectSummaries([createProject("Zebra", 1), createProject("Apple", 1)], []);
    expect(summaries.map((item) => item.project.name)).toEqual(["Apple", "Zebra"]);
    expect(summaries[0]?.lastActivityAt).toBeNull();
  });
});

describe("renaming and deleting", () => {
  const projects = [
    { id: "p1", name: "Film", createdAt: 1, updatedAt: 1 },
    { id: "p2", name: "Stills", createdAt: 1, updatedAt: 1 },
  ];

  it("renames one project and leaves the rest alone", () => {
    const renamed = renameProject(projects, "p1", "Night shoot", 99);
    expect(renamed[0]).toEqual({ id: "p1", name: "Night shoot", createdAt: 1, updatedAt: 99 });
    expect(renamed[1]).toBe(projects[1]);
  });

  it("deletes only the project record", () => {
    expect(deleteProject(projects, "p1").map((project) => project.id)).toEqual(["p2"]);
  });
});
