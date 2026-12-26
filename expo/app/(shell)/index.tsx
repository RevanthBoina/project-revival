import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyFaceMark } from "@/components/EmptyFaceMark";
import { Composer } from "@/components/chat/Composer";
import { PickerSheet } from "@/components/chat/PickerSheet";
import { QueueStrip } from "@/components/chat/QueueStrip";
import { AppBar } from "@/components/navigation/AppBar";
import { Text } from "@/components/ui/Text";
import { buildComposedPrompt, kaggleSnapshotOf } from "@/lib/agent/prompt";
import { createKaggleAgentRuntime } from "@/lib/agent/runtime";
import { runAgentTurn } from "@/lib/agent/turn";
import type { AgentEvent } from "@/lib/agent/tools";
import { useEmptyFaceState } from "@/lib/app-state";
import { useComposerClearance } from "@/lib/layout";
import { ChatConnectionError, streamCompletion } from "@/lib/chat-api";
import {
  describeForAgent,
  draftFor,
  modeLabel,
  NEW_CHAT_DRAFT_KEY,
  type ComposerMode,
} from "@/lib/composer";
import { modelsForTask } from "@/lib/models/registry";
import { makeChatEvent, type ChatEvent, type ChatMessage } from "@/lib/conversation";
import { summarizeCompute } from "@/lib/compute-summary";
import { readProviderKey } from "@/lib/secure-provider-key";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const PROMPT_IDEAS = [
  {
    label: "Run a notebook on Kaggle",
    prompt:
      "Write a small Python notebook, run it on Kaggle, then show me the log and save any output files to my Library.",
  },
  {
    label: "Check my runs",
    prompt: "Check my Kaggle runs and summarise where each one stands.",
  },
];

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const {
    state,
    ready,
    storageIssue,
    createConversation,
    startTurn,
    updateAssistant,
    saveKaggleJob,
    updateKaggleJob,
    applyKaggleStatus,
    addKaggleArtifacts,
    setComposerSettings,
    saveDraft,
  } = useEmptyFaceState();
  const [sending, setSending] = useState(false);
  const [sendIssue, setSendIssue] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [modelPicker, setModelPicker] = useState(false);
  const [modePicker, setModePicker] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const conversation =
    state.conversations.find((item) => item.id === state.activeConversationId) ?? null;
  const messages = conversation?.messages ?? [];

  // The draft follows the chat: leaving one keeps its text, and the sidebar closing over it changes nothing.
  const draftKey = conversation?.id ?? NEW_CHAT_DRAFT_KEY;
  const [draft, setDraft] = useState(() => draftFor(state.drafts, draftKey));
  const draftsRef = useRef(state.drafts);
  draftsRef.current = state.drafts;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const draftKeyRef = useRef(draftKey);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    saveDraft(draftKeyRef.current, draftRef.current);
    draftKeyRef.current = draftKey;
    setDraft(draftFor(draftsRef.current, draftKey));
  }, [draftKey, saveDraft]);

  const changeDraft = (text: string) => {
    setDraft(text);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => saveDraft(draftKeyRef.current, text), 600);
  };

  // Leaving Home for another screen keeps whatever was typed, not just what the debounce reached.
  useEffect(() => {
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      saveDraft(draftKeyRef.current, draftRef.current);
    };
  }, [saveDraft]);

  const lastMessageId = messages[messages.length - 1]?.id;
  const canSend = ready && !!state.provider && !!draft.trim() && !sending;
  const kaggle = state.kaggle;
  const composer = state.composer;
  const providerModelId = state.provider?.modelId ?? null;
  const compute = useMemo(() => summarizeCompute(kaggle.jobs), [kaggle.jobs]);

  // The agent reads the live Kaggle state through this ref, so a run it starts is visible to the next command.
  const kaggleRef = useRef(kaggle);
  kaggleRef.current = kaggle;

  const snapshot = useMemo(() => kaggleSnapshotOf(kaggle), [kaggle]);
  const choice = useMemo(
    () => describeForAgent(composer, state.provider?.modelId ?? null),
    [composer, state.provider?.modelId],
  );
  const systemPrompt = useMemo(() => buildComposedPrompt(snapshot, choice), [snapshot, choice]);
  const runtime = useMemo(
    () =>
      createKaggleAgentRuntime({
        getKaggleState: () => kaggleRef.current,
        saveJob: saveKaggleJob,
        updateJob: updateKaggleJob,
        applyStatus: applyKaggleStatus,
        addArtifacts: addKaggleArtifacts,
      }),
    [saveKaggleJob, updateKaggleJob, applyKaggleStatus, addKaggleArtifacts],
  );

  useEffect(() => {
    setSendIssue(null);
  }, [conversation?.id]);

  const runReply = async (
    conversationId: string,
    assistantId: string,
    requestMessages: Array<Pick<ChatMessage, "role" | "content">>,
  ) => {
    setSending(true);
    setSendIssue(null);
    let content = "";
    let lastFlush = 0;
    const cards: ChatEvent[] = [];
    const show = (status: ChatMessage["status"]) =>
      updateAssistant(
        conversationId,
        assistantId,
        content,
        status,
        cards.length ? [...cards] : undefined,
      );
    const addCard = (event: AgentEvent) => {
      cards.push(makeChatEvent(event));
      show("streaming");
    };

    try {
      const provider = state.provider;
      if (!provider)
        throw new ChatConnectionError(
          "Connect a chat provider in Profile before sending a prompt.",
        );
      const apiKey = await readProviderKey();
      if (!apiKey)
        throw new ChatConnectionError("The provider key is missing. Reconnect it in Profile.");

      const turn = await runAgentTurn({
        systemPrompt,
        messages: requestMessages.map(({ role, content: text }) => ({ role, content: text })),
        runtime,
        stream: ({ messages: request, tools }) =>
          streamCompletion({
            baseUrl: provider.baseUrl,
            modelId: composer.modelId ?? provider.modelId,
            apiKey,
            messages: request,
            ...(tools.length > 0 ? { tools } : {}),
          }),
        onText: (text) => {
          content = text;
          if (Date.now() - lastFlush >= 80) {
            lastFlush = Date.now();
            show("streaming");
          }
        },
        onToolStart: (label) => setWorking(label),
        onEvent: (event) => {
          setWorking(null);
          addCard(event);
        },
        onNotice: (text) =>
          addCard({ tone: "warning", title: "Kaggle commands unavailable", detail: text }),
      });

      content = turn.text;
      setWorking(null);
      if (!content.trim() && cards.length === 0) {
        throw new ChatConnectionError("The model finished without returning a text reply.");
      }
      show("complete");
    } catch (error) {
      const message =
        error instanceof ChatConnectionError
          ? error.message
          : "The reply could not be completed. Your prompt and any partial reply are saved.";
      updateAssistant(
        conversationId,
        assistantId,
        content,
        "failed",
        cards.length ? [...cards] : undefined,
      );
      setSendIssue(message);
    } finally {
      setSending(false);
      setWorking(null);
    }
  };

  const send = () => {
    const prompt = draft.trim();
    if (!ready || !state.provider || sending || !prompt) return;
    const turn = startTurn(prompt);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    saveDraft(draftKey, "");
    setDraft("");
    void runReply(turn.conversationId, turn.assistantId, turn.messages);
  };

  const retry = (failed: ChatMessage) => {
    if (!conversation || sending || !state.provider) return;
    const requestMessages = conversation.messages
      .filter(
        (message) =>
          message.id !== failed.id && (message.role === "user" || message.status === "complete"),
      )
      .map(({ role, content }) => ({ role, content }));
    // A retry starts the reply over: the cards from the failed attempt belong to that attempt.
    updateAssistant(conversation.id, failed.id, "", "streaming", []);
    void runReply(conversation.id, failed.id, requestMessages);
  };

  const renderMessage = ({ item }: ListRenderItemInfo<ChatMessage>) => (
    <MessageRow
      message={item}
      onRetry={() => retry(item)}
      retryEnabled={!sending && !!state.provider && item.id === lastMessageId}
    />
  );

  const emptyConversation = !ready ? (
    <View className="items-center px-6 pt-16">
      <View className="h-12 w-12 rounded-full bg-muted" />
      <View className="mt-5 h-5 w-40 rounded-control bg-muted" />
      <View className="mt-3 h-4 w-56 rounded-control bg-muted" />
    </View>
  ) : (
    <View className="flex-1 items-center justify-center px-7 pb-10">
      <EmptyFaceMark size={48} />
      <Text className="mt-5 text-center text-[22px] font-semibold">How can I help you today?</Text>
      <Text className="mt-2 max-w-[340px] text-center text-[15px] leading-5 text-muted-foreground">
        {state.provider
          ? kaggle.account
            ? "Ask a question, or let the agent run a notebook on your Kaggle account."
            : "Your new conversation is ready."
          : "Connect a text model to start chatting below."}
      </Text>
      {state.provider && kaggle.account ? (
        <View className="mt-5 w-full max-w-[360px] gap-2">
          {PROMPT_IDEAS.map((idea) => (
            <Pressable
              key={idea.label}
              accessibilityRole="button"
              className="min-h-[44px] flex-row items-center gap-2 rounded-control border border-border bg-card px-3 py-2 active:bg-secondary"
              onPress={() => changeDraft(idea.prompt)}
            >
              <SymbolView
                {...symbolProps("sparkles", { android: "auto_awesome" })}
                size={16}
                tintColor={colors.primary}
              />
              <Text className="flex-1 text-[14px] text-foreground">{idea.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 bg-background">
        <AppBar
          title="EmptyFace"
          action={{
            label: "New chat",
            icon: "square.and.pencil",
            android: "edit_note",
            onPress: createConversation,
          }}
        />

        {storageIssue ? (
          <Text accessibilityRole="alert" className="px-5 pb-2 text-sm text-destructive">
            Conversation history could not be saved on this device.
          </Text>
        ) : null}

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          ListEmptyComponent={emptyConversation}
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: 16,
          }}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (messages.length) listRef.current?.scrollToEnd({ animated: true });
          }}
        />

        {/* The ChatBAR: one line, one row of choices. The queue line appears only when a run is moving. */}
        <View
          style={{
            paddingBottom: Platform.OS === "web" ? barClearance : Math.max(insets.bottom, 8),
          }}
          className="bg-background px-4 pt-2"
        >
          <QueueStrip active={compute.active} onView={() => router.push("/compute")} />
          <Composer
            draft={draft}
            onChangeDraft={changeDraft}
            settings={composer}
            providerModelId={state.provider?.modelId ?? null}
            providerConnected={!!state.provider}
            sending={sending}
            canSend={canSend}
            onSend={send}
            onOpenModelPicker={() => setModelPicker(true)}
            onOpenModePicker={() => setModePicker(true)}
            onConnectProvider={() => router.push("/provider")}
            hint={state.provider ? null : "Connect a provider to begin"}
            issue={sendIssue}
            working={working}
          />
        </View>

        {modePicker ? (
          <PickerSheet
            title="Mode"
            onClose={() => setModePicker(false)}
            options={(["chat", "image", "video"] as ComposerMode[]).map((mode) => ({
              key: mode,
              label: modeLabel(mode),
              detail:
                mode === "chat"
                  ? "Answer in the conversation"
                  : `Run a ${modeLabel(mode).toLowerCase()} preset on Kaggle`,
              selected: composer.mode === mode,
              onPress: () => {
                setComposerSettings({ mode });
                setModePicker(false);
              },
            }))}
          />
        ) : null}

        {modelPicker && composer.mode !== "chat" ? (
          <PickerSheet
            title={`${modeLabel(composer.mode)} preset`}
            onClose={() => setModelPicker(false)}
            options={[
              {
                key: "auto",
                label: "Auto",
                detail: `The first ${modeLabel(composer.mode).toLowerCase()} preset`,
                selected: composer.presetId === null,
                onPress: () => {
                  setComposerSettings({ presetId: null });
                  setModelPicker(false);
                },
              },
              ...modelsForTask(composer.mode === "image" ? "image" : "video").map((preset) => ({
                key: preset.id,
                label: preset.label,
                detail: `${preset.status} · ${preset.license}`,
                selected: composer.presetId === preset.id,
                onPress: () => {
                  setComposerSettings({ presetId: preset.id });
                  setModelPicker(false);
                },
              })),
            ]}
            footer={{
              label: "Manage models",
              onPress: () => {
                setModelPicker(false);
                router.push("/models");
              },
            }}
          />
        ) : null}

        {modelPicker && composer.mode === "chat" ? (
          <PickerSheet
            title="Model"
            onClose={() => setModelPicker(false)}
            options={[
              {
                key: "auto",
                label: "Auto",
                detail: state.provider ? `Uses ${state.provider.modelId}` : "Uses your provider",
                selected: composer.modelId === null,
                onPress: () => {
                  setComposerSettings({ modelId: null });
                  setModelPicker(false);
                },
              },
              ...(state.provider
                ? [
                    {
                      key: providerModelId ?? "provider",
                      label: providerModelId ?? "Provider model",
                      detail: "Your provider's model",
                      selected: composer.modelId === providerModelId,
                      onPress: () => {
                        setComposerSettings({ modelId: providerModelId });
                        setModelPicker(false);
                      },
                    },
                  ]
                : []),
            ]}
            footer={{
              label: "Manage models",
              onPress: () => {
                setModelPicker(false);
                router.push("/models");
              },
            }}
          />
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

function toneColor(tone: ChatEvent["tone"], colors: ReturnType<typeof useThemeColors>): string {
  if (tone === "error") return colors.destructive;
  if (tone === "warning") return colors.mutedForeground;
  return colors.primary;
}

function toneSymbol(tone: ChatEvent["tone"]) {
  if (tone === "error") return symbolProps("xmark.circle", { android: "cancel" });
  if (tone === "warning") return symbolProps("exclamationmark.triangle", { android: "warning" });
  if (tone === "success") return symbolProps("checkmark.circle", { android: "check_circle" });
  return symbolProps("bolt", { android: "bolt" });
}

function EventCard({ event }: { event: ChatEvent }) {
  const colors = useThemeColors();
  const tint = toneColor(event.tone, colors);
  const href = event.href;
  return (
    <View
      accessibilityRole="summary"
      className="mb-2 rounded-card border border-border bg-card px-3 py-2"
    >
      <View className="flex-row items-center gap-2">
        <SymbolView {...toneSymbol(event.tone)} size={15} tintColor={tint} />
        <Text className="flex-1 text-[13px] font-semibold text-foreground">{event.title}</Text>
        {href ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${event.title}`}
            className="min-h-[32px] justify-center px-1 active:opacity-65"
            onPress={() => router.push(href)}
          >
            <Text className="text-[12px] font-semibold text-primary">Open</Text>
          </Pressable>
        ) : null}
      </View>
      {event.detail ? (
        <Text className="mt-1 text-[12px] leading-4 text-muted-foreground" numberOfLines={4}>
          {event.detail}
        </Text>
      ) : null}
    </View>
  );
}

function MessageRow({
  message,
  onRetry,
  retryEnabled,
}: {
  message: ChatMessage;
  onRetry: () => void;
  retryEnabled: boolean;
}) {
  const user = message.role === "user";
  const colors = useThemeColors();
  return (
    <View className={`mb-4 w-full ${user ? "items-end" : "items-start"}`}>
      <View
        className={`${user ? "max-w-[88%] rounded-card bg-primary px-4 py-3" : "w-full max-w-[640px] py-1"}`}
      >
        {!user && message.events && message.events.length > 0 ? (
          <View className="mb-2">
            {message.events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </View>
        ) : null}
        {message.content ? (
          <Text
            selectable
            className={
              user
                ? "text-[16px] leading-6 text-primary-foreground"
                : "text-[16px] leading-6 text-foreground"
            }
          >
            {message.content}
          </Text>
        ) : null}
        {!user && message.status === "streaming" ? (
          <Text accessibilityLiveRegion="polite" className="text-[14px] text-muted-foreground">
            {message.content ? "Generating response…" : "Waiting for response…"}
          </Text>
        ) : null}
        {!user && message.status === "failed" ? (
          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            <Text className="text-[14px] text-muted-foreground">Response incomplete</Text>
            {retryEnabled ? (
              <Pressable
                accessibilityRole="button"
                className="min-h-[44px] flex-row items-center gap-1 px-2 active:bg-secondary"
                onPress={onRetry}
              >
                <SymbolView
                  name={{ ios: "arrow.clockwise", android: "refresh", web: "refresh" }}
                  size={17}
                  tintColor={colors.primary}
                />
                <Text className="font-medium text-primary">Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
