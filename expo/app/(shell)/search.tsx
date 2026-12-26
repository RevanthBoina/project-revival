import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { FlatList, Pressable, TextInput, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { relativeTime } from "@/lib/kaggle";
import { hitsIn, searchAll, type SearchCategory, type SearchHit } from "@/lib/search";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

type Filter = "all" | SearchCategory;

// The same five chips the reference image shows, with the count each one would open.
const FILTERS: { label: string; value: Filter }[] = [
  { label: "All", value: "all" },
  { label: "Chats", value: "chats" },
  { label: "Tasks", value: "tasks" },
  { label: "Files", value: "files" },
  { label: "Models", value: "models" },
];

const ICONS: Record<
  SearchCategory,
  { icon: "bubble.left" | "cpu" | "doc.text" | "cube"; android: string }
> = {
  chats: { icon: "bubble.left", android: "chat_bubble" },
  tasks: { icon: "cpu", android: "memory" },
  files: { icon: "doc.text", android: "description" },
  models: { icon: "cube", android: "deployed_code" },
};

/** Search over what this device holds: chats, runs, saved files and the model presets. */
export default function SearchScreen() {
  const colors = useThemeColors();
  const { state, selectConversation } = useEmptyFaceState();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const hits = useMemo(
    () =>
      searchAll(
        {
          conversations: state.conversations,
          jobs: state.kaggle.jobs,
          artifacts: state.kaggle.artifacts,
        },
        query,
      ),
    [state.conversations, state.kaggle.jobs, state.kaggle.artifacts, query],
  );
  const shown = useMemo(() => hitsIn(hits, filter), [hits, filter]);
  const trimmed = query.trim();

  const open = (hit: SearchHit) => {
    switch (hit.target.type) {
      case "chats":
        selectConversation(hit.target.id);
        router.navigate("/");
        return;
      case "tasks":
        router.navigate(`/kaggle-job?jobId=${encodeURIComponent(hit.target.id)}`);
        return;
      case "files":
        router.navigate("/library");
        return;
      case "models":
        router.navigate("/models");
        return;
    }
  };

  return (
    <View className="flex-1 bg-background">
      <AppBar title="Search" />

      <View className="px-4 pb-2 pt-3">
        <View className="flex-row items-center gap-2 rounded-control bg-secondary px-3">
          <SymbolView
            {...symbolProps("magnifyingglass")}
            size={17}
            tintColor={colors.mutedForeground}
          />
          <TextInput
            accessibilityLabel="Search chats, runs, files and models"
            className="min-h-[44px] flex-1 text-[16px] text-foreground"
            placeholder="Chats, runs, files, models"
            placeholderTextColor={colors.mutedForeground}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            autoFocus
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              className="min-h-[36px] min-w-[36px] items-center justify-center active:opacity-65"
              onPress={() => setQuery("")}
            >
              <SymbolView
                {...symbolProps("xmark.circle.fill")}
                size={17}
                tintColor={colors.mutedForeground}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View className="flex-row gap-2 px-4 pb-3">
        {FILTERS.map((option) => {
          const selected = filter === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={`min-h-[32px] flex-1 items-center justify-center rounded-full px-2 ${
                selected ? "bg-primary" : "bg-secondary active:opacity-70"
              }`}
              onPress={() => setFilter(option.value)}
            >
              <Text
                className={`text-[13px] font-medium ${
                  selected ? "text-primary-foreground" : "text-foreground"
                }`}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {trimmed.length === 0 ? (
        <EmptyState
          title="Search this device"
          description="Your chats, Kaggle runs, saved files and the model presets — nothing leaves the device."
        />
      ) : shown.length === 0 ? (
        <EmptyState
          title="No matches"
          description={`Nothing on this device matches “${trimmed}”.`}
        />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 32 }}
          ItemSeparatorComponent={() => <View className="ml-[56px] h-hairline bg-border" />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.title}`}
              accessibilityHint={item.snippet ?? undefined}
              className="min-h-[56px] flex-row items-center gap-3 px-4 py-2 active:bg-secondary"
              onPress={() => open(item)}
            >
              <SymbolView
                {...symbolProps(ICONS[item.category].icon)}
                size={20}
                tintColor={colors.primary}
              />
              <View className="flex-1">
                <Text className="font-medium" numberOfLines={1}>
                  {item.title}
                </Text>
                <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={2}>
                  {item.snippet ?? item.category}
                </Text>
              </View>
              <Text className="text-[12px] text-muted-foreground">
                {item.at > 0 ? relativeTime(item.at) : item.category}
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
