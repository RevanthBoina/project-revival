import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useEmptyFaceState } from "@/lib/app-state";
import { artifactExists, deleteArtifactFile, openArtifact } from "@/lib/kaggle-files";
import { formatBytes, relativeTime, type SavedArtifact } from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Files saved from Kaggle runs, newest first. */
export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const toast = useToast();
  const barClearance = useTabBarClearance();
  const { ready, state, removeKaggleArtifact } = useEmptyFaceState();
  const [issue, setIssue] = useState<string | null>(null);

  const kaggleAccount = state.kaggle.account;

  const artifacts = useMemo(
    () => [...state.kaggle.artifacts].sort((a, b) => b.savedAt - a.savedAt),
    [state.kaggle.artifacts],
  );
  const jobIds = useMemo(
    () => new Set(state.kaggle.jobs.map((job) => job.jobId)),
    [state.kaggle.jobs],
  );
  const artifactKey = artifacts.map((artifact) => artifact.uri).join("|");

  // A saved entry must have its file: anything the system or a reinstall removed stops being listed.
  useEffect(() => {
    if (!ready || artifacts.length === 0) return;
    let active = true;
    void (async () => {
      const missing = [];
      for (const artifact of artifacts) {
        if (!(await artifactExists(artifact.uri))) missing.push(artifact);
      }
      if (!active || missing.length === 0) return;
      for (const artifact of missing) removeKaggleArtifact(artifact.id);
      setIssue(
        missing.length === 1
          ? "One saved file is no longer on this device, so it was removed from Library."
          : `${missing.length} saved files are no longer on this device, so they were removed from Library.`,
      );
    })();
    return () => {
      active = false;
    };
    // `artifactKey` re-runs the check when the saved set changes.
  }, [ready, artifactKey, artifacts, removeKaggleArtifact]);

  const open = async (artifact: SavedArtifact) => {
    setIssue(null);
    try {
      await openArtifact(artifact.uri, artifact.name);
    } catch {
      setIssue(`${artifact.name} could not be opened on this device.`);
    }
  };

  const remove = async (artifact: SavedArtifact) => {
    setIssue(null);
    try {
      await deleteArtifactFile(artifact.uri);
    } catch {
      // A file the system already removed still gets dropped from the list.
    }
    removeKaggleArtifact(artifact.id);
    toast.show({ message: `${artifact.name} removed`, symbol: "trash" });
  };

  return (
    <View className="flex-1 bg-background">
      <View
        style={{ paddingTop: insets.top }}
        className="flex-row items-center justify-between px-5 pb-3"
      >
        <View className="flex-1">
          <Text accessibilityRole="header" className="text-[28px] font-semibold tracking-tight">
            Library
          </Text>
          {artifacts.length > 0 ? (
            <Text className="mt-1 text-sm text-muted-foreground">
              {artifacts.length === 1 ? "1 saved file" : `${artifacts.length} saved files`} from
              Kaggle runs
            </Text>
          ) : null}
        </View>
        {kaggleAccount ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create a Kaggle notebook"
            className="min-h-[44px] flex-row items-center gap-1 pl-3 active:opacity-65"
            onPress={() => router.push("/kaggle-run")}
          >
            <SymbolView {...symbolProps("plus.circle.fill")} size={18} tintColor={colors.primary} />
            <Text className="text-[15px] font-semibold text-primary">New</Text>
          </Pressable>
        ) : null}
      </View>

      {issue ? (
        <Text accessibilityRole="alert" className="px-5 pb-3 text-sm text-destructive">
          {issue}
        </Text>
      ) : null}

      {artifacts.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          systemImage="photo"
          description="Output files you save from a Kaggle run are kept here, on this device."
          action={
            kaggleAccount
              ? {
                  label: "Create a Kaggle notebook",
                  onPress: () => router.push("/kaggle-run"),
                }
              : { label: "Open Kaggle compute", onPress: () => router.push("/kaggle") }
          }
        />
      ) : (
        <FlatList
          data={artifacts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: Platform.OS === "web" ? barClearance : 32 }}
          ItemSeparatorComponent={() => <View className="ml-[64px] h-hairline bg-border" />}
          renderItem={({ item }) => (
            <View className="flex-row items-center gap-3 px-5 py-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${item.name}`}
                accessibilityHint={`${formatBytes(item.bytes)}, saved ${relativeTime(item.savedAt)}`}
                className="min-h-[44px] flex-1 flex-row items-center gap-3"
                onPress={() => void open(item)}
              >
                <SymbolView {...symbolProps("doc.text")} size={22} tintColor={colors.primary} />
                <View className="flex-1">
                  <Text className="font-medium" numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text className="mt-1 text-sm text-muted-foreground" numberOfLines={1}>
                    {formatBytes(item.bytes)} · {item.notebookRef} {item.versionLabel} ·{" "}
                    {relativeTime(item.savedAt)}
                  </Text>
                </View>
              </Pressable>
              {jobIds.has(item.jobId) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`View the run that made ${item.name}`}
                  className="min-h-[44px] min-w-[44px] items-center justify-center"
                  onPress={() => router.push(`/kaggle-job?jobId=${encodeURIComponent(item.jobId)}`)}
                >
                  <SymbolView
                    {...symbolProps("clock.arrow.circlepath", { android: "history" })}
                    size={20}
                    tintColor={colors.mutedForeground}
                  />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.name}`}
                className="min-h-[44px] min-w-[44px] items-center justify-center"
                onPress={() => void remove(item)}
              >
                <SymbolView
                  {...symbolProps("trash")}
                  size={19}
                  tintColor={colors.mutedForeground}
                />
              </Pressable>
            </View>
          )}
        />
      )}
    </View>
  );
}
