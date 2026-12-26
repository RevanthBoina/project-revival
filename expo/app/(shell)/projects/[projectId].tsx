import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, TextInput, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { relativeTime } from "@/lib/kaggle";
import { useComposerClearance } from "@/lib/layout";
import { chatsOf, chatsWithoutProject } from "@/lib/projects";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const ADD_LIMIT = 20;

/** One project: the chats filed under it, and the chats it can still adopt. Files stay in Library. */
export default function ProjectScreen() {
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const {
    state,
    createConversation,
    selectConversation,
    setConversationProject,
    renameProject,
    deleteProject,
  } = useEmptyFaceState();

  const project = state.projects.find((item) => item.id === projectId) ?? null;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(project?.name ?? "");
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const chats = useMemo(
    () => (project ? chatsOf(state.conversations, project.id) : []),
    [state.conversations, project],
  );
  const adoptable = useMemo(
    () => chatsWithoutProject(state.conversations, state.projects).slice(0, ADD_LIMIT),
    [state.conversations, state.projects],
  );

  if (!project) {
    return (
      <View className="flex-1 bg-background">
        <AppBar title="Project" />
        <EmptyState
          title="This project is gone"
          description="It was deleted on this device, or the link is out of date."
          action={{ label: "All projects", onPress: () => router.replace("/projects") }}
        />
      </View>
    );
  }

  const startChat = () => {
    const conversation = createConversation(project.id);
    selectConversation(conversation.id);
    router.navigate("/");
  };

  const saveName = () => {
    renameProject(project.id, name);
    setRenaming(false);
  };

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    deleteProject(project.id);
    router.replace("/projects");
  };

  return (
    <View className="flex-1 bg-background">
      <AppBar
        title={project.name}
        action={{
          label: "New chat in this project",
          icon: "square.and.pencil",
          android: "edit_square",
          onPress: startChat,
        }}
      />

      <ScrollView
        contentContainerStyle={{
          paddingBottom: Platform.OS === "web" ? barClearance : 32,
        }}
      >
        <View className="px-4 pb-2 pt-4">
          <Text className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Chats
          </Text>
        </View>

        {chats.length === 0 ? (
          <Text className="px-4 pb-3 text-sm leading-5 text-muted-foreground">
            No chats in this project yet. Start one here, or add an existing chat below.
          </Text>
        ) : (
          chats.map((conversation) => (
            <View key={conversation.id} className="flex-row items-center">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${conversation.title}`}
                accessibilityHint={`Last used ${relativeTime(conversation.updatedAt)}`}
                className="min-h-[56px] flex-1 justify-center px-4 active:bg-secondary"
                onPress={() => {
                  selectConversation(conversation.id);
                  router.navigate("/");
                }}
              >
                <Text numberOfLines={1}>{conversation.title}</Text>
                <Text className="mt-0.5 text-sm text-muted-foreground">
                  {relativeTime(conversation.updatedAt)}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${conversation.title} from ${project.name}`}
                className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
                onPress={() => setConversationProject(conversation.id, null)}
              >
                <SymbolView
                  {...symbolProps("minus.circle", { android: "remove_circle" })}
                  size={18}
                  tintColor={colors.mutedForeground}
                />
              </Pressable>
            </View>
          ))
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: adding }}
          className="mt-2 min-h-[48px] flex-row items-center gap-2 px-4 active:opacity-65"
          onPress={() => setAdding((open) => !open)}
        >
          <SymbolView
            {...symbolProps(adding ? "chevron.up" : "plus.circle", {
              android: adding ? "expand_less" : "add_circle",
            })}
            size={17}
            tintColor={colors.primary}
          />
          <Text className="text-[15px] font-medium text-primary">Add an existing chat</Text>
        </Pressable>

        {adding ? (
          adoptable.length === 0 ? (
            <Text className="px-4 pb-2 text-sm text-muted-foreground">
              Every chat is already in a project.
            </Text>
          ) : (
            adoptable.map((conversation) => (
              <Pressable
                key={conversation.id}
                accessibilityRole="button"
                accessibilityLabel={`Add ${conversation.title} to ${project.name}`}
                className="min-h-[48px] justify-center px-6 active:bg-secondary"
                onPress={() => setConversationProject(conversation.id, project.id)}
              >
                <Text className="text-[15px] text-foreground" numberOfLines={1}>
                  {conversation.title}
                </Text>
              </Pressable>
            ))
          )
        ) : null}

        <View className="mt-6 border-t border-border px-4 pt-4">
          <Text className="pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Project
          </Text>

          {renaming ? (
            <View className="flex-row items-center gap-2 pb-2">
              <TextInput
                accessibilityLabel="Project name"
                className="min-h-[44px] flex-1 rounded-control bg-secondary px-3 text-[16px] text-foreground"
                value={name}
                onChangeText={setName}
                onSubmitEditing={saveName}
                returnKeyType="done"
                autoFocus
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save project name"
                className="min-h-[44px] items-center justify-center rounded-control bg-primary px-4 active:opacity-70"
                onPress={saveName}
              >
                <Text className="text-[15px] font-semibold text-primary-foreground">Save</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              className="min-h-[48px] flex-row items-center gap-3 active:bg-secondary"
              onPress={() => {
                setName(project.name);
                setRenaming(true);
              }}
            >
              <SymbolView {...symbolProps("pencil")} size={18} tintColor={colors.mutedForeground} />
              <Text className="flex-1 text-[15px] text-foreground">Rename project</Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              confirmDelete ? "Confirm deleting this project" : "Delete this project"
            }
            className="min-h-[48px] flex-row items-center gap-3 active:bg-secondary"
            onPress={remove}
          >
            <SymbolView {...symbolProps("trash")} size={18} tintColor={colors.destructive} />
            <Text className="flex-1 text-[15px] text-destructive">
              {confirmDelete ? "Tap again to delete" : "Delete project"}
            </Text>
          </Pressable>
          <Text className="text-sm leading-5 text-muted-foreground">
            Deleting a project keeps its chats: they return to your history. Files saved from its
            runs stay in Library.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
