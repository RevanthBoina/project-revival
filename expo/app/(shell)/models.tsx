import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { Text } from "@/components/ui/Text";
import { useComposerClearance } from "@/lib/layout";
import { describeModel, MODEL_PRESETS } from "@/lib/models/registry";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/**
 * The presets a run can be started from. Only models this build actually knows how to run are listed — the
 * reference image's extra entries wait until a notebook backs them.
 */
export default function ModelsScreen() {
  const colors = useThemeColors();
  const barClearance = useComposerClearance();

  return (
    <View className="flex-1 bg-background">
      <AppBar title="Models" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: Platform.OS === "web" ? barClearance : 32 }}
      >
        <Text className="px-4 pb-1 pt-4 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          Explore
        </Text>
        <Text className="px-4 pb-3 text-sm leading-5 text-muted-foreground">
          Presets that run on your connected Kaggle account, one accelerator per run.
        </Text>

        {MODEL_PRESETS.map((preset) => (
          <View key={preset.id} className="flex-row items-start gap-3 px-4 py-3">
            <SymbolView
              {...symbolProps(preset.taskType === "image" ? "photo" : "film", {
                android: preset.taskType === "image" ? "image" : "movie",
              })}
              size={22}
              tintColor={colors.primary}
            />
            <View className="flex-1">
              <Text className="font-medium">{preset.label}</Text>
              <Text className="mt-0.5 text-sm text-muted-foreground">{describeModel(preset)}</Text>
              <Text className="mt-1 text-[12px] text-muted-foreground">{preset.repository}</Text>
            </View>
            <View className="items-end gap-1">
              <Text
                className={`text-[12px] ${
                  preset.status === "verified" ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {preset.status === "verified" ? "Verified" : "Experimental"}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Start a run with ${preset.label}`}
                className="min-h-[32px] justify-center rounded-full bg-primary/15 px-3 active:bg-primary/20"
                onPress={() =>
                  router.push(`/kaggle-preset?preset=${encodeURIComponent(preset.id)}`)
                }
              >
                <Text className="text-[13px] font-semibold text-primary">Run</Text>
              </Pressable>
            </View>
          </View>
        ))}

        <Text className="mt-6 px-4 text-sm leading-5 text-muted-foreground">
          A preset is marked experimental until a run of it has been checked end to end from this
          app.
        </Text>
      </ScrollView>
    </View>
  );
}
