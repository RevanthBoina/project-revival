// A run that came from a preset, described by what the app knows for certain: the preset it came from, the prompt
// it was given, and the last stage the notebook printed. No stage is ever shown before the notebook reports it.
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";
import type { KaggleJob } from "@/lib/kaggle";
import { findModel } from "@/lib/models/registry";
import {
  describeStage,
  STAGE_LABELS,
  TASK_STAGES,
  taskStage,
  type TaskStage,
} from "@/lib/tasks/contract";
import { latestProgress } from "@/lib/tasks/progress";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const ORDER: TaskStage[] = [...TASK_STAGES, "stopped", "failed"];

function rank(stage: TaskStage): number {
  return ORDER.indexOf(stage);
}

export function TaskCard({ job }: { job: KaggleJob }) {
  const colors = useThemeColors();
  if (!job.task) return null;

  const preset = findModel(job.task.preset);
  const progress = latestProgress(job.log ?? null);
  const stage = taskStage(job.status, progress?.stage ?? null);
  const done = stage === "ready";
  const stopped = stage === "stopped" || stage === "failed";

  // A stage is reached only when the run has passed it; `ready` and the endings stand for the whole run.
  const current = rank(stage);

  return (
    <View className="mt-4 rounded-card bg-card p-4">
      <View className="flex-row items-center gap-2">
        <SymbolView
          {...symbolProps(job.task.kind === "image" ? "photo" : "film", {
            android: job.task.kind === "image" ? "image" : "movie",
          })}
          size={18}
          tintColor={colors.primary}
        />
        <Text className="flex-1 font-medium" numberOfLines={1}>
          {preset?.label ?? job.task.preset}
        </Text>
        <Text
          className={`text-[12px] ${preset?.status === "verified" ? "text-primary" : "text-muted-foreground"}`}
        >
          {preset?.status === "verified" ? "Verified" : "Experimental"}
        </Text>
      </View>

      <Text className="mt-2 text-[14px] leading-5 text-foreground" numberOfLines={3}>
        {job.task.prompt}
      </Text>

      <View className="mt-3 flex-row items-center gap-1">
        {TASK_STAGES.map((step, index) => {
          const reached = !stopped && current >= index;
          const active = !stopped && current === index;
          return (
            <View key={step} className="flex-1">
              <View
                className={`h-[3px] rounded-full ${
                  reached ? (active ? "bg-primary" : "bg-primary/50") : "bg-border"
                }`}
              />
              <Text
                className={`mt-1 text-[10px] ${active ? "text-primary" : "text-muted-foreground"}`}
                numberOfLines={1}
              >
                {STAGE_LABELS[step]}
              </Text>
            </View>
          );
        })}
      </View>

      <View className="mt-2 flex-row items-center gap-2">
        <Text className="text-[12px] text-muted-foreground">
          {stopped ? STAGE_LABELS[stage] : describeStage(stage, progress?.percent ?? null)}
        </Text>
        {progress?.note ? (
          <Text className="flex-1 text-[12px] text-muted-foreground" numberOfLines={1}>
            · {progress.note}
          </Text>
        ) : null}
      </View>

      {!done && !stopped ? (
        <Text className="mt-2 text-[12px] leading-4 text-muted-foreground">
          Stages come from the notebook's own log. Until it prints one, only Kaggle's status is
          known.
        </Text>
      ) : null}
    </View>
  );
}
