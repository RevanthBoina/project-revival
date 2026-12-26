// The thin line above the ChatBAR: only shown while something is actually queued or running on Kaggle, and it
// opens the Compute screen rather than pretending to be a queue manager.
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { queueLine } from "@/lib/compute-summary";
import type { KaggleJob } from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export function QueueStrip({ active, onView }: { active: KaggleJob[]; onView(): void }) {
  const colors = useThemeColors();
  const line = queueLine(active);
  if (!line) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${line}. Open Compute`}
      className="mb-1.5 min-h-[32px] flex-row items-center gap-2 rounded-control bg-secondary px-3 py-1 active:opacity-70"
      onPress={onView}
    >
      <SymbolView {...symbolProps("shippingbox")} size={13} tintColor={colors.primary} />
      <View className="flex-1">
        <Text className="text-[12px] text-foreground" numberOfLines={1}>
          {line}
        </Text>
      </View>
      <Text className="text-[12px] font-semibold text-primary">View</Text>
    </Pressable>
  );
}
