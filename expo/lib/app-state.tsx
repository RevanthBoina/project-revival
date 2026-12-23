import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { fetchAccountConversations, uploadConversation } from "./cloud-sync";
import { makeLocalId, titleForPrompt, type ChatMessage, type Conversation, type MessageStatus } from "./conversation";
import { isBackendAvailable } from "./lovable-api";
import { useSession } from "./supabase-auth";
import { isSyncable, mergeConversations } from "./sync-merge";

export type AppearanceMode = "system" | "light" | "dark";

export interface ProviderSettings {
  baseUrl: string;
  modelId: string;
}

export interface AppState {
  version: 1;
  introductionComplete: boolean;
  appearanceMode: AppearanceMode;
  provider: ProviderSettings | null;
  activeConversationId: string | null;
  conversations: Conversation[];
  /** The account whose chats this device holds; null while chats belong to no account. */
  syncedUserId: string | null;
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
  createConversation(): Conversation;
  selectConversation(id: string): void;
  startTurn(prompt: string): { conversationId: string; assistantId: string; messages: ChatMessage[] };
  updateAssistant(conversationId: string, messageId: string, content: string, status: MessageStatus): void;
  setProvider(provider: ProviderSettings | null): void;
}

const STORAGE_KEY = "emptyface.local-state.v1";
const initialState: AppState = {
  version: 1,
  introductionComplete: false,
  appearanceMode: "light",
  provider: null,
  activeConversationId: null,
  conversations: [],
  syncedUserId: null,
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

function parseSavedState(raw: string): AppState {
  const value = JSON.parse(raw) as Partial<AppState>;
  const appearanceMode: AppearanceMode =
    value.appearanceMode === "dark" || value.appearanceMode === "system" ? value.appearanceMode : "light";
  const conversations = Array.isArray(value.conversations)
    ? value.conversations.filter(isConversation).map((conversation) => ({
        ...conversation,
        messages: conversation.messages.filter(isMessage).map((message) =>
          message.status === "streaming" ? { ...message, status: "failed" as const } : message,
        ),
      }))
    : [];
  const provider = isProvider(value.provider) ? { baseUrl: value.provider.baseUrl, modelId: value.provider.modelId } : null;

  return {
    version: 1,
    introductionComplete: value.introductionComplete === true,
    appearanceMode,
    provider,
    activeConversationId:
      typeof value.activeConversationId === "string" && conversations.some((item) => item.id === value.activeConversationId)
        ? value.activeConversationId
        : null,
    conversations,
    syncedUserId: typeof value.syncedUserId === "string" ? value.syncedUserId : null,
  };
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Conversation>;
  return typeof item.id === "string" && typeof item.title === "string" && typeof item.createdAt === "number" &&
    typeof item.updatedAt === "number" && Array.isArray(item.messages);
}

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ChatMessage>;
  return typeof item.id === "string" && (item.role === "user" || item.role === "assistant") &&
    typeof item.content === "string" && (item.status === "complete" || item.status === "streaming" || item.status === "failed") &&
    typeof item.createdAt === "number";
}

function isProvider(value: unknown): value is ProviderSettings {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ProviderSettings>;
  return typeof item.baseUrl === "string" && typeof item.modelId === "string";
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

  const syncAll = useCallback(async (account: string) => {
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
  }, [persist]);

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

  const setAppearanceMode = useCallback((mode: AppearanceMode) => {
    colorScheme.set(mode);
    persist({ ...stateRef.current, appearanceMode: mode });
  }, [persist]);

  const createConversation = useCallback(() => {
    const now = Date.now();
    const conversation: Conversation = {
      id: makeLocalId(),
      title: "New chat",
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    const current = stateRef.current;
    persist({
      ...current,
      activeConversationId: conversation.id,
      conversations: [conversation, ...current.conversations],
    });
    return conversation;
  }, [persist]);

  const selectConversation = useCallback((id: string) => {
    const current = stateRef.current;
    if (!current.conversations.some((item) => item.id === id)) return;
    persist({ ...current, activeConversationId: id });
  }, [persist]);

  const startTurn = useCallback((prompt: string) => {
    const current = stateRef.current;
    let conversation = current.conversations.find((item) => item.id === current.activeConversationId);
    if (!conversation) {
      const now = Date.now();
      conversation = { id: makeLocalId(), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
    }
    const now = Date.now();
    const userMessage: ChatMessage = {
      id: makeLocalId(), role: "user", content: prompt, status: "complete", createdAt: now,
    };
    const assistant: ChatMessage = {
      id: makeLocalId(), role: "assistant", content: "", status: "streaming", createdAt: now,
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
      conversations: [nextConversation, ...current.conversations.filter((item) => item.id !== conversation?.id)],
    };
    persist(next);
    return {
      conversationId: nextConversation.id,
      assistantId: assistant.id,
      messages: messages.filter((item) => item.id !== assistant.id && (item.role === "user" || item.status === "complete")),
    };
  }, [persist]);

  const updateAssistant = useCallback((conversationId: string, messageId: string, content: string, status: MessageStatus) => {
    const current = stateRef.current;
    const conversations = current.conversations.map((conversation) => {
      if (conversation.id !== conversationId) return conversation;
      return {
        ...conversation,
        updatedAt: Date.now(),
        messages: conversation.messages.map((message) =>
          message.id === messageId ? { ...message, content, status } : message,
        ),
      };
    });
    persist({ ...current, conversations });
    if (status !== "streaming") {
      const finished = conversations.find((conversation) => conversation.id === conversationId);
      if (finished) pushConversation(finished);
    }
  }, [persist, pushConversation]);

  const setProvider = useCallback((provider: ProviderSettings | null) => {
    persist({ ...stateRef.current, provider });
  }, [persist]);

  const value = useMemo<AppStateContextValue>(() => ({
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
    startTurn,
    updateAssistant,
    setProvider,
  }), [ready, storageIssue, accountEmail, userId, syncStatus, syncNow, state, completeIntroduction, setAppearanceMode, createConversation, selectConversation, startTurn, updateAssistant, setProvider]);

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useEmptyFaceState(): AppStateContextValue {
  const value = useContext(AppStateContext);
  if (!value) throw new Error("EmptyFaceStateProvider is missing.");
  return value;
}