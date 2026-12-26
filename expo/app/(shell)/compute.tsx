import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { summarizeCompute } from "@/lib/compute-summary";
import { relativeTime, type KaggleJob } from "@/lib/kaggle";
import { useComposerClearance } from "@/lib/layout";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

function RunRow({ job }: { job: KaggleJob }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open run ${job.title || job.notebookRef}`}
      accessibilityHint={`${job.status}, submitted ${relativeTime(job.submittedAt)}`}
      className="min-h-[56px] flex-row items-center gap-3 px-4 py-2 active:bg-secondary"
      onPress={() => router.push(`/kaggle-job?jobId=${encodeURIComponent(job.jobId)}`)}
    >
      <SymbolView
        {...symbolProps("cpu", { android: "memory" })}
        size={20}
        tintColor={colors.primary}
      />
      <View className="flex-1">
        <Text className="font-medium" numberOfLines={1}>
          {job.title || job.notebookRef}
        </Text>
        <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={1}>
          {job.status} · {job.notebookRef} {job.versionLabel} · {relativeTime(job.submittedAt)}
        </Text>
      </View>
      <SymbolView {...symbolProps("chevron.right")} size={16} tintColor={colors.mutedForeground} />
    </Pressable>
  );
}

/**
 * Kaggle compute as this device sees it: the account it is connected as, the runs that are moving, and the ones
 * that finished. Session lists and remaining quota are not exposed by the account API, so they are not shown.
 */
export default function ComputeScreen() {
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const { state } = useEmptyFaceState();
  const account = state.kaggle.account;

  const summary = useMemo(() => summarizeCompute(state.kaggle.jobs), [state.kaggle.jobs]);

  if (!account) {
    return (
      <View className="flex-1 bg-background">
        <AppBar title="Compute" />
        <EmptyState
          title="No compute connected"
          description="Connect your own Kaggle account to run notebooks on its GPUs. The key stays in this device's secure store."
          action={{ label: "Connect Kaggle", onPress: () => router.push("/kaggle") }}
        />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      <AppBar
        title="Compute"
        action={{
          label: "Start a run",
          icon: "plus.circle.fill",
          onPress: () => router.push("/kaggle-preset"),
        }}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: Platform.OS === "web" ? barClearance : 32 }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Kaggle account, connected as ${account.username}`}
          className="min-h-[64px] flex-row items-center gap-3 px-4 active:bg-secondary"
          onPress={() => router.push("/kaggle")}
        >
          <SymbolView
            {...symbolProps("checkmark.circle.fill", { android: "check_circle" })}
            size={22}
            tintColor={colors.primary}
          />
          <View className="flex-1">
            <Text className="font-medium">Kaggle compute</Text>
            <Text className="mt-0.5 text-sm text-muted-foreground">
              @{account.username} · one accelerator per run
            </Text>
          </View>
          <SymbolView
            {...symbolProps("chevron.right")}
            size={16}
            tintColor={colors.mutedForeground}
          />
        </Pressable>

        {summary.active.length > 0 ? (
          <View className="mt-4">
            <Text className="px-4 pb-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              In progress
            </Text>
            {summary.active.map((job) => (
              <RunRow key={job.jobId} job={job} />
            ))}
          </View>
        ) : null}

        <View className="mt-4">
          <Text className="px-4 pb-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Recent runs
          </Text>
          {summary.recent.length === 0 ? (
            <Text className="px-4 text-sm leading-5 text-muted-foreground">
              No run has finished on this device yet. Start one to see its status here.
            </Text>
          ) : (
            summary.recent.map((job) => <RunRow key={job.jobId} job={job} />)
          )}
        </View>

        <Text className="mt-6 px-4 text-sm leading-5 text-muted-foreground">
          Runs are tracked on this device. Kaggle does not report remaining quota or a session list,
          so none is shown here.
        </Text>
      </ScrollView>
    </View>
  );
}
