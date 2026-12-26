import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { fetchAccountConversations, uploadConversation } from "./cloud-sync";
import {
  isChatEvent,
  makeLocalId,
  titleForPrompt,
  type ChatEvent,
  type ChatMessage,
  type Conversation,
  type MessageStatus,
} from "./conversation";
import {
  DEFAULT_COMPOSER,
  sanitizeComposerSettings,
  sanitizeDrafts,
  withDraft,
  type ComposerDrafts,
  type ComposerSettings,
} from "./composer";
import { sanitizePins, togglePin } from "./pins";
import {
  createProject,
  deleteProject,
  renameProject,
  sanitizeProjects,
  type Project,
} from "./projects";
import { fetchKaggleStatus } from "./kaggle-api";
import { readKaggleCredential } from "./kaggle-credential";
import {
  isActiveStatus,
  isKaggleJobStatus,
  isKaggleRunConfig,
  statusChanged,
  withStatus,
  type KaggleAccount,
  type KaggleJob,
  type KaggleRunConfig,
  type SavedArtifact,
  type StatusReport,
} from "./kaggle";
import { isBackendAvailable } from "./lovable-api";
import { useSession } from "./supabase-auth";
import { isSyncable, mergeConversations } from "./sync-merge";

export type AppearanceMode = "system" | "light" | "dark";

export interface ProviderSettings {
  baseUrl: string;
  modelId: string;
}

/** Kaggle compute as this device sees it: the connected account name, its runs, and the files saved from them. */
export interface KaggleState {
  /** The Kaggle account whose key is in the device's secure store; null while disconnected. */
  account: KaggleAccount | null;
  jobs: KaggleJob[];
  artifacts: SavedArtifact[];
  /** What the last submitted run was made of, so the next one starts from it. */
  lastRun: KaggleRunConfig | null;
}

export interface AppState {
  version: 1;
  introductionComplete: boolean;
  appearanceMode: AppearanceMode;
  provider: ProviderSettings | null;
  activeConversationId: string | null;
  conversations: Conversation[];
  /** Conversations the person pinned in the sidebar, in the order they pinned them. */
  pinnedConversationIds: string[];
  /** This device's projects; chats point at one through `Conversation.projectId`. Never uploaded. */
  projects: Project[];
  /** What the composer is set to for the next message: mode and model. */
  composer: ComposerSettings;
  /** Unfinished text per conversation, so leaving a chat or opening the sidebar loses nothing. */
  drafts: ComposerDrafts;
  /** The account whose chats this device holds; null while chats belong to no account. */
  syncedUserId: string | null;
  kaggle: KaggleState;
}

export type SyncStatus = "off" | "unavailable" | "syncing" | "synced" | "failed";

interface AppStateContextValue {
  ready: boolean;
  storageIssue: boolean;
  /** Email of the signed-in account, or null when signed out. */
  accountEmail: string | null;
  signedIn: boolean;
  syncStatus: SyncStatus;
  syncNow(): void;
  state: AppState;
  completeIntroduction(): void;
  setAppearanceMode(mode: AppearanceMode): void;
  /** `projectId` files the new chat under a project; omitted, it joins the plain history. */
  createConversation(projectId?: string): Conversation;
  selectConversation(id: string): void;
  /** Adds or removes one conversation from the sidebar's pinned shortlist. */
  togglePinnedConversation(id: string): void;
  /** Creates a project and returns it, so a caller can open it in one step. */
  addProject(name: string): Project;
  renameProject(id: string, name: string): void;
  /** Removes the project only: its chats stay, back in the plain history. */
  deleteProject(id: string): void;
  /** Files one chat under a project, or back into the plain history with `null`. */
  setConversationProject(conversationId: string, projectId: string | null): void;
  /** Changes the composer's mode or model; it applies to the next message only. */
  setComposerSettings(patch: Partial<ComposerSettings>): void;
  /** Stores or clears the unfinished text of one conversation (`new` before a chat exists). */
  saveDraft(key: string, text: string): void;
  startTurn(prompt: string): {
    conversationId: string;
    assistantId: string;
    messages: ChatMessage[];
  };
  /** `events` replaces the reply's command cards when given; omitted, they are left as they are. */
  updateAssistant(
    conversationId: string,
    messageId: string,
    content: string,
    status: MessageStatus,
    events?: ChatEvent[],
  ): void;
  setProvider(provider: ProviderSettings | null): void;
  setKaggleAccount(account: KaggleAccount | null): void;
  /** Stores a submitted run; `run` is what it was made of, kept as the starting point for the next one. */
  saveKaggleJob(job: KaggleJob, run?: KaggleRunConfig): void;
  /** Folds one status answer into the stored run, closing it when Kaggle has finished with it. */
  applyKaggleStatus(jobId: string, report: StatusReport): void;
  updateKaggleJob(jobId: string, patch: Partial<KaggleJob>): void;
  addKaggleArtifacts(artifacts: SavedArtifact[]): void;
  removeKaggleArtifact(id: string): void;
}

const STORAGE_KEY = "emptyface.local-state.v1";
const initialState: AppState = {
  version: 1,
  introductionComplete: false,
  appearanceMode: "light",
  provider: null,
  activeConversationId: null,
  conversations: [],
  pinnedConversationIds: [],
  projects: [],
  composer: DEFAULT_COMPOSER,
  drafts: {},
  syncedUserId: null,
  kaggle: { account: null, jobs: [], artifacts: [], lastRun: null },
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

function parseSavedState(raw: string): AppState {
  const value = JSON.parse(raw) as Partial<AppState>;
  const appearanceMode: AppearanceMode =
    value.appearanceMode === "dark" || value.appearanceMode === "system"
      ? value.appearanceMode
      : "light";
  const conversations = Array.isArray(value.conversations)
    ? value.conversations.filter(isConversation).map((conversation) => ({
        ...conversation,
        messages: conversation.messages.filter(isMessage).map((message) => {
          const events = Array.isArray(message.events)
            ? message.events.filter(isChatEvent)
            : undefined;
          const next: ChatMessage =
            message.status === "streaming"
              ? { ...message, status: "failed" as const }
              : { ...message };
          return events && events.length > 0 ? { ...next, events } : { ...next, events: undefined };
        }),
      }))
    : [];
  // Pins are a shortlist of the chats above: a saved id whose chat is gone, or a duplicate, is dropped here.
  const pinnedConversationIds = sanitizePins(value.pinnedConversationIds, conversations);
  const provider = isProvider(value.provider)
    ? { baseUrl: value.provider.baseUrl, modelId: value.provider.modelId }
    : null;

  return {
    version: 1,
    introductionComplete: value.introductionComplete === true,
    appearanceMode,
    provider,
    kaggle: parseKaggleState((value as Partial<AppState>).kaggle),
    activeConversationId:
      typeof value.activeConversationId === "string" &&
      conversations.some((item) => item.id === value.activeConversationId)
        ? value.activeConversationId
        : null,
    conversations,
    pinnedConversationIds,
    projects: sanitizeProjects((value as Partial<AppState>).projects),
    composer: sanitizeComposerSettings((value as Partial<AppState>).composer),
    drafts: sanitizeDrafts((value as Partial<AppState>).drafts),
    syncedUserId: typeof value.syncedUserId === "string" ? value.syncedUserId : null,
  };
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Conversation>;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    typeof item.createdAt === "number" &&
    typeof item.updatedAt === "number" &&
    Array.isArray(item.messages)
  );
}

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ChatMessage>;
  return (
    typeof item.id === "string" &&
    (item.role === "user" || item.role === "assistant") &&
    typeof item.content === "string" &&
    (item.status === "complete" || item.status === "streaming" || item.status === "failed") &&
    typeof item.createdAt === "number"
  );
}

function isProvider(value: unknown): value is ProviderSettings {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ProviderSettings>;
  return typeof item.baseUrl === "string" && typeof item.modelId === "string";
}

const MAX_KAGGLE_JOBS = 40;
const KAGGLE_POLL_MS = 20_000;
const KAGGLE_POLL_START_MS = 4_000;

function isKaggleAccount(value: unknown): value is KaggleAccount {
  if (!value || typeof value !== "object") return false;
  const account = value as Partial<KaggleAccount>;
  return (
    typeof account.username === "string" &&
    account.username.length > 0 &&
    typeof account.connectedAt === "number"
  );
}

function isKaggleJob(value: unknown): value is KaggleJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<KaggleJob>;
  return (
    typeof job.jobId === "string" &&
    typeof job.username === "string" &&
    typeof job.notebookRef === "string" &&
    typeof job.versionLabel === "string" &&
    typeof job.versionNumber === "number" &&
    typeof job.submittedAt === "number" &&
    typeof job.lastCheckedAt === "number" &&
    isKaggleJobStatus(job.status)
  );
}

function isSavedArtifact(value: unknown): value is SavedArtifact {
  if (!value || typeof value !== "object") return false;
  const artifact = value as Partial<SavedArtifact>;
  return (
    typeof artifact.id === "string" &&
    typeof artifact.jobId === "string" &&
    typeof artifact.name === "string" &&
    typeof artifact.uri === "string" &&
    typeof artifact.bytes === "number" &&
    typeof artifact.savedAt === "number"
  );
}

/** Saved Kaggle state from an older build may be partial; anything unreadable is dropped, not guessed at. */
function parseKaggleState(value: unknown): KaggleState {
  if (!value || typeof value !== "object")
    return { account: null, jobs: [], artifacts: [], lastRun: null };
  const state = value as Partial<KaggleState>;
  return {
    account: isKaggleAccount(state.account)
      ? { username: state.account.username, connectedAt: state.account.connectedAt }
      : null,
    jobs: Array.isArray(state.jobs) ? state.jobs.filter(isKaggleJob).slice(0, MAX_KAGGLE_JOBS) : [],
    artifacts: Array.isArray(state.artifacts) ? state.artifacts.filter(isSavedArtifact) : [],
    lastRun: isKaggleRunConfig(state.lastRun) ? state.lastRun : null,
  };
}

export function EmptyFaceStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initialState);
  const [ready, setReady] = useState(false);
  const [storageIssue, setStorageIssue] = useState(false);
  const stateRef = useRef(state);
  const writes = useRef(Promise.resolve());
  const { session, loading: sessionLoading } = useSession();
  const userId = session?.user.id ?? null;
  const accountEmail = session?.user.email ?? null;
  const userIdRef = useRef<string | null>(null);
  const syncRun = useRef(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("off");

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active) return;
        const saved = raw ? parseSavedState(raw) : initialState;
        stateRef.current = saved;
        setState(saved);
        colorScheme.set(saved.appearanceMode);
      })
      .catch(() => {
        if (active) setStorageIssue(true);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
    writes.current = writes.current
      .catch(() => undefined)
      .then(() => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)))
      .then(() => setStorageIssue(false))
      .catch(() => setStorageIssue(true));
  }, []);

  const pushConversation = useCallback((conversation: Conversation) => {
    if (!userIdRef.current || !isBackendAvailable() || !isSyncable(conversation)) return;
    setSyncStatus("syncing");
    uploadConversation(conversation)
      .then(() => setSyncStatus("synced"))
      .catch(() => setSyncStatus("failed"));
  }, []);

  const syncAll = useCallback(
    async (account: string) => {
      if (!isBackendAvailable()) {
        setSyncStatus("unavailable");
        return;
      }
      const run = ++syncRun.current;
      setSyncStatus("syncing");
      try {
        const remote = await fetchAccountConversations();
        if (run !== syncRun.current || userIdRef.current !== account) return;
        const current = stateRef.current;
        const { merged, toPush } = mergeConversations(current.conversations, remote);
        persist({
          ...current,
          conversations: merged,
          activeConversationId: merged.some((item) => item.id === current.activeConversationId)
            ? current.activeConversationId
            : null,
        });
        for (const conversation of toPush) await uploadConversation(conversation);
        if (run === syncRun.current) setSyncStatus("synced");
      } catch {
        if (run === syncRun.current) setSyncStatus("failed");
      }
    },
    [persist],
  );

  // Chats follow the account: they load on sign-in and leave the device on sign-out or an account switch.
  useEffect(() => {
    if (!ready || sessionLoading) return;
    userIdRef.current = userId;
    const current = stateRef.current;
    if (current.syncedUserId && current.syncedUserId !== userId) {
      persist({ ...current, conversations: [], activeConversationId: null, syncedUserId: userId });
    } else if (userId && current.syncedUserId !== userId) {
      persist({ ...current, syncedUserId: userId });
    }
    if (!userId) {
      syncRun.current++;
      setSyncStatus("off");
      return;
    }
    void syncAll(userId);
  }, [ready, sessionLoading, userId, persist, syncAll]);

  const syncNow = useCallback(() => {
    if (userIdRef.current) void syncAll(userIdRef.current);
  }, [syncAll]);

  const completeIntroduction = useCallback(() => {
    persist({ ...stateRef.current, introductionComplete: true });
  }, [persist]);

  const setAppearanceMode = useCallback(
    (mode: AppearanceMode) => {
      colorScheme.set(mode);
      persist({ ...stateRef.current, appearanceMode: mode });
    },
    [persist],
  );

  const createConversation = useCallback(
    (projectId?: string) => {
      const now = Date.now();
      const conversation: Conversation = {
        id: makeLocalId(),
        title: "New chat",
        createdAt: now,
        updatedAt: now,
        messages: [],
        ...(projectId ? { projectId } : {}),
      };
      const current = stateRef.current;
      persist({
        ...current,
        activeConversationId: conversation.id,
        conversations: [conversation, ...current.conversations],
      });
      return conversation;
    },
    [persist],
  );

  const selectConversation = useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current.conversations.some((item) => item.id === id)) return;
      persist({ ...current, activeConversationId: id });
    },
    [persist],
  );

  const togglePinnedConversation = useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current.conversations.some((item) => item.id === id)) return;
      persist({
        ...current,
        pinnedConversationIds: togglePin(current.pinnedConversationIds, id),
      });
    },
    [persist],
  );

  const addProject = useCallback(
    (name: string) => {
      const project = createProject(name);
      const current = stateRef.current;
      persist({ ...current, projects: [project, ...current.projects] });
      return project;
    },
    [persist],
  );

  const renameProjectById = useCallback(
    (id: string, name: string) => {
      const current = stateRef.current;
      if (!current.projects.some((project) => project.id === id)) return;
      persist({ ...current, projects: renameProject(current.projects, id, name) });
    },
    [persist],
  );

  const deleteProjectById = useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current.projects.some((project) => project.id === id)) return;
      persist({
        ...current,
        projects: deleteProject(current.projects, id),
        // Its chats stay; they simply stop pointing at a project that is gone.
        conversations: current.conversations.map((conversation) =>
          conversation.projectId === id ? { ...conversation, projectId: undefined } : conversation,
        ),
      });
    },
    [persist],
  );

  const setConversationProject = useCallback(
    (conversationId: string, projectId: string | null) => {
      const current = stateRef.current;
      const project = projectId ? current.projects.find((item) => item.id === projectId) : null;
      if (projectId && !project) return;
      if (!current.conversations.some((item) => item.id === conversationId)) return;
      persist({
        ...current,
        conversations: current.conversations.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, projectId: project ? project.id : undefined }
            : conversation,
        ),
      });
    },
    [persist],
  );

  const setComposerSettings = useCallback(
    (patch: Partial<ComposerSettings>) => {
      const current = stateRef.current;
      const next = sanitizeComposerSettings({ ...current.composer, ...patch });
      persist({ ...current, composer: next });
    },
    [persist],
  );

  const saveDraft = useCallback(
    (key: string, text: string) => {
      const current = stateRef.current;
      const drafts = withDraft(current.drafts, key, text);
      if (drafts === current.drafts) return;
      persist({ ...current, drafts });
    },
    [persist],
  );

  const startTurn = useCallback(
    (prompt: string) => {
      const current = stateRef.current;
      let conversation = current.conversations.find(
        (item) => item.id === current.activeConversationId,
      );
      if (!conversation) {
        const now = Date.now();
        conversation = {
          id: makeLocalId(),
          title: "New chat",
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
      }
      const now = Date.now();
      const userMessage: ChatMessage = {
        id: makeLocalId(),
        role: "user",
        content: prompt,
        status: "complete",
        createdAt: now,
      };
      const assistant: ChatMessage = {
        id: makeLocalId(),
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: now,
      };
      const messages = [...conversation.messages, userMessage, assistant];
      const nextConversation: Conversation = {
        ...conversation,
        title: conversation.messages.length === 0 ? titleForPrompt(prompt) : conversation.title,
        updatedAt: now,
        messages,
      };
      const next: AppState = {
        ...current,
        activeConversationId: conversation.id,
        conversations: [
          nextConversation,
          ...current.conversations.filter((item) => item.id !== conversation?.id),
        ],
      };
      persist(next);
      return {
        conversationId: nextConversation.id,
        assistantId: assistant.id,
        messages: messages.filter(
          (item) =>
            item.id !== assistant.id && (item.role === "user" || item.status === "complete"),
        ),
      };
    },
    [persist],
  );

  const updateAssistant = useCallback(
    (
      conversationId: string,
      messageId: string,
      content: string,
      status: MessageStatus,
      events?: ChatEvent[],
    ) => {
      const current = stateRef.current;
      const conversations = current.conversations.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        return {
          ...conversation,
          updatedAt: Date.now(),
          messages: conversation.messages.map((message) =>
            message.id === messageId
              ? {
                  ...message,
                  content,
                  status,
                  ...(events ? { events } : {}),
                }
              : message,
          ),
        };
      });
      persist({ ...current, conversations });
      if (status !== "streaming") {
        const finished = conversations.find((conversation) => conversation.id === conversationId);
        if (finished) pushConversation(finished);
      }
    },
    [persist, pushConversation],
  );

  const setProvider = useCallback(
    (provider: ProviderSettings | null) => {
      persist({ ...stateRef.current, provider });
    },
    [persist],
  );

  // Kaggle runs are device data like chats: they survive a restart, and the key itself stays in SecureStore.
  const setKaggleAccount = useCallback(
    (account: KaggleAccount | null) => {
      const current = stateRef.current;
      persist({ ...current, kaggle: { ...current.kaggle, account } });
    },
    [persist],
  );

  const saveKaggleJob = useCallback(
    (job: KaggleJob, run?: KaggleRunConfig) => {
      const current = stateRef.current;
      const jobs = [job, ...current.kaggle.jobs.filter((item) => item.jobId !== job.jobId)].slice(
        0,
        MAX_KAGGLE_JOBS,
      );
      persist({
        ...current,
        kaggle: { ...current.kaggle, jobs, lastRun: run ?? current.kaggle.lastRun },
      });
    },
    [persist],
  );

  const applyKaggleStatus = useCallback(
    (jobId: string, report: StatusReport) => {
      const current = stateRef.current;
      const before = current.kaggle.jobs.find((job) => job.jobId === jobId);
      if (!before) return;
      const after = withStatus(before, report);
      if (!statusChanged(before, after)) return;
      const jobs = current.kaggle.jobs.map((job) => (job.jobId === jobId ? after : job));
      persist({ ...current, kaggle: { ...current.kaggle, jobs } });
    },
    [persist],
  );

  const updateKaggleJob = useCallback(
    (jobId: string, patch: Partial<KaggleJob>) => {
      const current = stateRef.current;
      const jobs = current.kaggle.jobs.map((job) =>
        job.jobId === jobId ? { ...job, ...patch } : job,
      );
      persist({ ...current, kaggle: { ...current.kaggle, jobs } });
    },
    [persist],
  );

  const addKaggleArtifacts = useCallback(
    (artifacts: SavedArtifact[]) => {
      if (artifacts.length === 0) return;
      const current = stateRef.current;
      const incoming = new Set(artifacts.map((item) => item.id));
      const kept = current.kaggle.artifacts.filter((item) => !incoming.has(item.id));
      persist({
        ...current,
        kaggle: { ...current.kaggle, artifacts: [...artifacts, ...kept].slice(0, 500) },
      });
    },
    [persist],
  );

  const removeKaggleArtifact = useCallback(
    (id: string) => {
      const current = stateRef.current;
      const artifacts = current.kaggle.artifacts.filter((item) => item.id !== id);
      persist({ ...current, kaggle: { ...current.kaggle, artifacts } });
    },
    [persist],
  );

  // A run left queued or running is followed from any screen the app is on, including after a restart. Polling
  // only reads: no path here can queue a second run, so a retry or a wake-up can never double-submit.
  const kaggleUsername = state.kaggle.account?.username ?? null;
  const hasActiveKaggleRun = state.kaggle.jobs.some((job) => isActiveStatus(job.status));

  useEffect(() => {
    if (!ready || !kaggleUsername || !hasActiveKaggleRun) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      const credential = await readKaggleCredential().catch(() => null);
      if (cancelled || !credential) return;
      const pending = stateRef.current.kaggle.jobs
        .filter((job) => isActiveStatus(job.status))
        .slice(0, 4);
      let failures = 0;
      for (const job of pending) {
        if (cancelled) return;
        try {
          const report = await fetchKaggleStatus(credential, job);
          if (cancelled) return;
          applyKaggleStatus(job.jobId, report);
        } catch {
          failures += 1;
          // Two failures in a row mean an offline device or a key Kaggle no longer accepts; the next
          // screen open or submission retries, so the app does not hammer Kaggle.
          if (failures >= 2) break;
        }
      }
      if (!cancelled) timer = setTimeout(() => void poll(), KAGGLE_POLL_MS);
    };

    timer = setTimeout(() => void poll(), KAGGLE_POLL_START_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, kaggleUsername, hasActiveKaggleRun, applyKaggleStatus]);

  const value = useMemo<AppStateContextValue>(
    () => ({
      ready,
      storageIssue,
      accountEmail,
      signedIn: userId !== null,
      syncStatus,
      syncNow,
      state,
      completeIntroduction,
      setAppearanceMode,
      createConversation,
      selectConversation,
      togglePinnedConversation,
      addProject,
      renameProject: renameProjectById,
      deleteProject: deleteProjectById,
      setConversationProject,
      setComposerSettings,
      saveDraft,
      startTurn,
      updateAssistant,
      setProvider,
      setKaggleAccount,
      saveKaggleJob,
      applyKaggleStatus,
      updateKaggleJob,
      addKaggleArtifacts,
      removeKaggleArtifact,
    }),
    [
      ready,
      storageIssue,
      accountEmail,
      userId,
      syncStatus,
      syncNow,
      state,
      completeIntroduction,
      setAppearanceMode,
      createConversation,
      selectConversation,
      togglePinnedConversation,
      addProject,
      renameProjectById,
      deleteProjectById,
      setConversationProject,
      setComposerSettings,
      saveDraft,
      startTurn,
      updateAssistant,
      setProvider,
      setKaggleAccount,
      saveKaggleJob,
      applyKaggleStatus,
      updateKaggleJob,
      addKaggleArtifacts,
      removeKaggleArtifact,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useEmptyFaceState(): AppStateContextValue {
  const value = useContext(AppStateContext);
  if (!value) throw new Error("EmptyFaceStateProvider is missing.");
  return value;
}
