import { router } from "expo-router";
import { FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";

import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import type { Conversation } from "@/lib/conversation";
import { useThemeColors } from "@/lib/theme";

function dateLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { state, ready, createConversation, selectConversation } = useEmptyFaceState();
  const conversations = [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt);

  const startNewChat = () => {
    createConversation();
    router.back();
  };

  const renderConversation = ({ item }: { item: Conversation }) => {
    const lastMessage = item.messages[item.messages.length - 1];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.title}`}
        className="min-h-[68px] flex-row items-center gap-3 px-5 active:bg-secondary"
        onPress={() => {
          selectConversation(item.id);
          router.back();
        }}
      >
        <View className="min-w-[42px] items-center">
          <SymbolView name={{ ios: "bubble.left", android: "chat_bubble_outline", web: "chat_bubble_outline" }} size={22} tintColor={colors.mutedForeground} />
        </View>
        <View className="flex-1 py-3">
          <Text className="font-medium">{item.title}</Text>
          {lastMessage ? (
            <Text className="mt-1 text-sm text-muted-foreground" numberOfLines={1}>{lastMessage.content}</Text>
          ) : null}
        </View>
        <Text className="text-sm text-muted-foreground">{dateLabel(item.updatedAt)}</Text>
      </Pressable>
    );
  };

  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top }} className="flex-row items-center justify-between px-3 pb-3">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to chat" className="min-h-[44px] min-w-[44px] items-center justify-center" onPress={() => router.back()}>
          <SymbolView name={{ ios: "chevron.left", android: "arrow_back", web: "arrow_back" }} size={22} tintColor={colors.foreground} />
        </Pressable>
        <Text accessibilityRole="header" className="flex-1 px-2 text-[22px] font-semibold">Previous chats</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="New chat" className="min-h-[44px] min-w-[44px] items-center justify-center" onPress={startNewChat}>
          <SymbolView name={{ ios: "square.and.pencil", android: "edit_note", web: "edit_note" }} size={23} tintColor={colors.primary} />
        </Pressable>
      </View>
      <FlatList
        data={ready ? conversations : []}
        keyExtractor={(item) => item.id}
        renderItem={renderConversation}
        ItemSeparatorComponent={() => <View className="ml-[68px] h-hairline bg-border" />}
        ListEmptyComponent={ready ? (
          <EmptyState title="No conversations yet" description="Your chats will appear here after you send a prompt." action={{ label: "Start a new chat", onPress: startNewChat }} />
        ) : <View className="mx-5 mt-4 h-[58px] rounded-control bg-muted" />}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 16 }}
      />
    </View>
  );
}