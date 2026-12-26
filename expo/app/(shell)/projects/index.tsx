import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, TextInput, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { useComposerClearance } from "@/lib/layout";
import { projectSummaries, UNTITLED_PROJECT } from "@/lib/projects";
import { relativeTime } from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Projects this device holds. A project groups chats; its files stay in Library. */
export default function ProjectsScreen() {
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const { state, addProject } = useEmptyFaceState();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  const summaries = useMemo(
    () => projectSummaries(state.projects, state.conversations),
    [state.projects, state.conversations],
  );

  const create = () => {
    const project = addProject(name);
    setName("");
    setNaming(false);
    router.push(`/projects/${project.id}`);
  };

  return (
    <View className="flex-1 bg-background">
      <AppBar
        title="Projects"
        action={{
          label: "New project",
          icon: "folder.badge.plus",
          onPress: () => setNaming((open) => !open),
        }}
      />

      {naming ? (
        <View className="flex-row items-center gap-2 px-4 py-3">
          <TextInput
            accessibilityLabel="Project name"
            className="min-h-[44px] flex-1 rounded-control bg-secondary px-3 text-[16px] text-foreground"
            placeholder="Project name"
            placeholderTextColor={colors.mutedForeground}
            value={name}
            onChangeText={setName}
            onSubmitEditing={create}
            returnKeyType="done"
            autoFocus
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create project"
            className="min-h-[44px] items-center justify-center rounded-control bg-primary px-4 active:opacity-70"
            onPress={create}
          >
            <Text className="text-[15px] font-semibold text-primary-foreground">Create</Text>
          </Pressable>
        </View>
      ) : null}

      {summaries.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Group related chats into a project. Its chats stay on this device, and its files stay in Library."
          action={{ label: "New project", onPress: () => setNaming(true) }}
        />
      ) : (
        <FlatList
          data={summaries}
          keyExtractor={(item) => item.project.id}
          contentContainerStyle={{ paddingBottom: Platform.OS === "web" ? barClearance : 32 }}
          ItemSeparatorComponent={() => <View className="ml-[56px] h-hairline bg-border" />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.project.name}`}
              accessibilityHint={`${
                item.chatCount === 0
                  ? "No chats yet"
                  : item.chatCount === 1
                    ? "1 chat"
                    : `${item.chatCount} chats`
              }${item.lastActivityAt ? `, last used ${relativeTime(item.lastActivityAt)}` : ""}`}
              className="min-h-[64px] flex-row items-center gap-3 px-4 py-2 active:bg-secondary"
              onPress={() => router.push(`/projects/${item.project.id}`)}
            >
              <SymbolView
                {...symbolProps("folder", { android: "folder" })}
                size={22}
                tintColor={colors.primary}
              />
              <View className="flex-1">
                <Text className="font-medium" numberOfLines={1}>
                  {item.project.name || UNTITLED_PROJECT}
                </Text>
                <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={1}>
                  {item.chatCount === 0
                    ? "No chats yet"
                    : `${item.chatCount} chat${item.chatCount === 1 ? "" : "s"}`}
                  {item.lastActivityAt ? ` · ${relativeTime(item.lastActivityAt)}` : ""}
                </Text>
              </View>
              <SymbolView
                {...symbolProps("chevron.right")}
                size={16}
                tintColor={colors.mutedForeground}
              />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
