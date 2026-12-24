import { View } from "react-native";

import { Text } from "@/components/ui/Text";
import { statusLabel, type KaggleJobStatus } from "@/lib/kaggle";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** One run's state, in the app's own words rather than Kaggle's enum names. */
export function StatusPill({ status, className }: { status: KaggleJobStatus; className?: string }) {
  const colors = useThemeColors();
  const { label, tone } = statusLabel(status);
  const tint =
    tone === "error"
      ? colors.destructive
      : tone === "done" || tone === "active"
        ? colors.primary
        : colors.mutedForeground;
  const background =
    tone === "error"
      ? "bg-destructive/10"
      : tone === "done" || tone === "active"
        ? "bg-primary/10"
        : "bg-muted";
  return (
    <View className={cn("rounded-full px-2.5 py-1", background, className)}>
      <Text className="text-[12px] font-semibold" style={{ color: tint }}>
        {label}
      </Text>
    </View>
  );
}
