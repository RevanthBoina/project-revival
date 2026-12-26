// Projects group chats on this device only: nothing here is uploaded, and a project never owns its files — it
// points at the runs its chats started.
import { makeLocalId, type Conversation } from "./conversation";

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  /** When its name last changed; activity dates come from the chats, not from here. */
  updatedAt: number;
}

export const UNTITLED_PROJECT = "Untitled project";
const MAX_NAME_LENGTH = 60;

/** A project name on one line: empty reads as untitled, and a long name is cut, not wrapped. */
export function projectName(raw: string): string {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return UNTITLED_PROJECT;
  return normalized.length <= MAX_NAME_LENGTH
    ? normalized
    : `${normalized.slice(0, MAX_NAME_LENGTH - 1)}…`;
}

export function createProject(name: string, now = Date.now()): Project {
  return { id: makeLocalId(), name: projectName(name), createdAt: now, updatedAt: now };
}

/** Saved projects may hold anything; a record is kept only when every field reads back as itself. */
export function sanitizeProjects(value: unknown): Project[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const projects: Project[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const project = item as Partial<Project>;
    if (
      typeof project.id !== "string" ||
      project.id.length === 0 ||
      seen.has(project.id) ||
      typeof project.createdAt !== "number" ||
      typeof project.updatedAt !== "number"
    )
      continue;
    seen.add(project.id);
    projects.push({
      id: project.id,
      name: projectName(typeof project.name === "string" ? project.name : ""),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    });
  }
  return projects;
}

export function renameProject(
  projects: Project[],
  id: string,
  name: string,
  now = Date.now(),
): Project[] {
  return projects.map((project) =>
    project.id === id ? { ...project, name: projectName(name), updatedAt: now } : project,
  );
}

/** Deleting a project keeps its chats: they go back to the plain history instead of disappearing with it. */
export function deleteProject(projects: Project[], id: string): Project[] {
  return projects.filter((project) => project.id !== id);
}

/** The chats a project holds, newest activity first. */
export function chatsOf(conversations: Conversation[], projectId: string): Conversation[] {
  return conversations
    .filter((conversation) => conversation.projectId === projectId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Chats filed under no project — including under a project that has since been deleted — newest first. */
export function chatsWithoutProject(
  conversations: Conversation[],
  projects: Project[],
): Conversation[] {
  const known = new Set(projects.map((project) => project.id));
  return conversations
    .filter((conversation) => !conversation.projectId || !known.has(conversation.projectId))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface ProjectSummary {
  project: Project;
  chatCount: number;
  /** The last time a chat in this project was touched; null while it holds none. */
  lastActivityAt: number | null;
}

/** The Projects screen's rows: newest activity first, empty projects last and by name. */
export function projectSummaries(
  projects: Project[],
  conversations: Conversation[],
): ProjectSummary[] {
  return projects
    .map((project) => {
      const chats = chatsOf(conversations, project.id);
      return {
        project,
        chatCount: chats.length,
        lastActivityAt: chats[0]?.updatedAt ?? null,
      };
    })
    .sort((a, b) => {
      if (a.lastActivityAt !== null && b.lastActivityAt !== null)
        return b.lastActivityAt - a.lastActivityAt;
      if (a.lastActivityAt !== null) return -1;
      if (b.lastActivityAt !== null) return 1;
      return a.project.name.localeCompare(b.project.name);
    });
}
