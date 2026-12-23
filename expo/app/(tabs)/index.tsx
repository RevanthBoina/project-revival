import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyFaceMark } from "@/components/EmptyFaceMark";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { ChatConnectionError, streamCompletion } from "@/lib/chat-api";
import type { ChatMessage } from "@/lib/conversation";
import { readProviderKey } from "@/lib/secure-provider-key";
import { useTabBarClearance } from "@/components/floating-tab-bar";
import { useThemeColors } from "@/lib/theme";

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const barClearance = useTabBarClearance();
  const { state, ready, storageIssue, createConversation, startTurn, updateAssistant } = useEmptyFaceState();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendIssue, setSendIssue] = useState<string | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const conversation = state.conversations.find((item) => item.id === state.activeConversationId) ?? null;
  const messages = conversation?.messages ?? [];
  const lastMessageId = messages[messages.length - 1]?.id;
  const canSend = ready && !!state.provider && !!draft.trim() && !sending;

  useEffect(() => {
    setSendIssue(null);
    setDraft("");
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
    try {
      const provider = state.provider;
      if (!provider) throw new ChatConnectionError("Connect a chat provider in Profile before sending a prompt.");
      const apiKey = await readProviderKey();
      if (!apiKey) throw new ChatConnectionError("The provider key is missing. Reconnect it in Profile.");

      for await (const part of streamCompletion({
        baseUrl: provider.baseUrl,
        modelId: provider.modelId,
        apiKey,
        messages: requestMessages,
      })) {
        content += part;
        if (Date.now() - lastFlush >= 80) {
          updateAssistant(conversationId, assistantId, content, "streaming");
          lastFlush = Date.now();
        }
      }
      if (!content.trim()) throw new ChatConnectionError("The model finished without returning a text reply.");
      updateAssistant(conversationId, assistantId, content, "complete");
    } catch (error) {
      const message = error instanceof ChatConnectionError
        ? error.message
        : "The reply could not be completed. Your prompt and any partial reply are saved.";
      updateAssistant(conversationId, assistantId, content, "failed");
      setSendIssue(message);
    } finally {
      setSending(false);
    }
  };

  const send = () => {
    const prompt = draft.trim();
    if (!ready || !state.provider || sending || !prompt) return;
    const turn = startTurn(prompt);
    setDraft("");
    void runReply(turn.conversationId, turn.assistantId, turn.messages);
  };

  const retry = (failed: ChatMessage) => {
    if (!conversation || sending || !state.provider) return;
    const requestMessages = conversation.messages
      .filter((message) => message.id !== failed.id && (message.role === "user" || message.status === "complete"))
      .map(({ role, content }) => ({ role, content }));
    updateAssistant(conversation.id, failed.id, "", "streaming");
    void runReply(conversation.id, failed.id, requestMessages);
  };

  const renderMessage = ({ item }: ListRenderItemInfo<ChatMessage>) => (
    <MessageRow message={item} onRetry={() => retry(item)} retryEnabled={!sending && !!state.provider && item.id === lastMessageId} />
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
      <Text className="mt-5 text-center text-[22px] font-semibold">Start with a prompt</Text>
      <Text className="mt-2 max-w-[340px] text-center text-[15px] leading-5 text-muted-foreground">
        {state.provider ? "Your new conversation is ready." : "Connect a text model to start chatting below."}
      </Text>
    </View>
  );

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View className="flex-1 bg-background">
        <View style={{ paddingTop: insets.top }} className="flex-row items-center justify-between px-5 pb-2">
          <Text accessibilityRole="header" className="text-[28px] font-semibold tracking-tight">Chat</Text>
          <View className="flex-row">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous chats"
              className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
              onPress={() => router.push("/history")}
            >
              <SymbolView name={{ ios: "clock", android: "history", web: "history" }} size={22} tintColor={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New chat"
              className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
              onPress={createConversation}
            >
              <SymbolView name={{ ios: "square.and.pencil", android: "edit_note", web: "edit_note" }} size={23} tintColor={colors.primary} />
            </Pressable>
          </View>
        </View>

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
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (messages.length) listRef.current?.scrollToEnd({ animated: true });
          }}
        />

        <View style={{ paddingBottom: Platform.OS === "web" ? barClearance : Math.max(insets.bottom, 12) }} className="bg-background px-5 pt-4">
          {state.provider ? (
            <Text className="mb-2 px-1 text-[13px] text-muted-foreground">{state.provider.modelId}</Text>
          ) : (
            <Pressable className="mb-2 min-h-[44px] flex-row items-center gap-2 px-1" onPress={() => router.push("/provider")}>
              <SymbolView name={{ ios: "link", android: "link", web: "link" }} size={17} tintColor={colors.primary} />
              <Text className="text-[13px] font-medium text-primary">Connect a chat provider</Text>
            </Pressable>
          )}
          <View className="min-h-[52px] flex-row items-end gap-2 rounded-card border border-border bg-card px-2 py-1.5 shadow-sm dark:shadow-none">
            <TextInput
              accessibilityLabel="Message your model"
              className="max-h-[120px] min-h-[44px] flex-1 px-2 py-2.5 text-[16px] text-foreground"
              placeholder={state.provider ? "Message your model" : "Connect a provider to begin"}
              placeholderTextColor={colors.mutedForeground}
              value={draft}
              onChangeText={setDraft}
              editable={ready && !!state.provider && !sending}
              multiline
              textAlignVertical="center"
              returnKeyType="send"
              onSubmitEditing={send}
              autoCorrect
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sending ? "Waiting for response" : "Send message"}
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-control ${canSend ? "bg-primary active:opacity-80" : "bg-secondary"}`}
              onPress={send}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.mutedForeground} />
              ) : (
                <SymbolView
                  name={{ ios: "arrow.up", android: "arrow_upward", web: "arrow_upward" }}
                  size={21}
                  tintColor={canSend ? colors.primaryForeground : colors.mutedForeground}
                />
              )}
            </Pressable>
          </View>
          {sendIssue ? (
            <Text accessibilityRole="alert" className="px-1 pt-2 text-sm text-destructive">{sendIssue}</Text>
          ) : null}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function MessageRow({ message, onRetry, retryEnabled }: { message: ChatMessage; onRetry: () => void; retryEnabled: boolean }) {
  const user = message.role === "user";
  const colors = useThemeColors();
  return (
    <View className={`mb-4 w-full ${user ? "items-end" : "items-start"}`}>
      <View className={`${user ? "max-w-[88%] rounded-card bg-primary px-4 py-3" : "w-full max-w-[640px] py-1"}`}>
        {message.content ? (
          <Text selectable className={user ? "text-[16px] leading-6 text-primary-foreground" : "text-[16px] leading-6 text-foreground"}>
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
              <Pressable accessibilityRole="button" className="min-h-[44px] flex-row items-center gap-1 px-2 active:bg-secondary" onPress={onRetry}>
                <SymbolView name={{ ios: "arrow.clockwise", android: "refresh", web: "refresh" }} size={17} tintColor={colors.primary} />
                <Text className="font-medium text-primary">Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}