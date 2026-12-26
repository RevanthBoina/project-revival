import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { isActiveStatus } from "@/lib/kaggle";
import { useComposerClearance } from "@/lib/layout";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

interface PluginRow {
  key: string;
  label: string;
  icon: SFSymbol;
  android?: AndroidSymbol;
  /** What is true right now, never a promise. */
  state: string;
  connected: boolean;
  onPress(): void;
}

/**
 * The integrations that exist in this build: Kaggle compute and one OpenAI-compatible provider. Nothing else is
 * listed, because a card that cannot be connected is worse than no card.
 */
export default function PluginsScreen() {
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const { state } = useEmptyFaceState();

  const account = state.kaggle.account;
  const activeRuns = state.kaggle.jobs.filter((job) => isActiveStatus(job.status)).length;

  const rows: PluginRow[] = [
    {
      key: "kaggle",
      label: "Kaggle compute",
      icon: "cpu",
      android: "memory",
      connected: account !== null,
      state: account
        ? activeRuns > 0
          ? `@${account.username} · ${activeRuns === 1 ? "1 run in progress" : `${activeRuns} runs in progress`}`
          : `@${account.username} · notebooks run on your own account`
        : "Connect your own account to run notebooks",
      onPress: () => router.push("/kaggle"),
    },
    {
      key: "provider",
      label: "AI provider",
      icon: "cloud",
      android: "cloud",
      connected: state.provider !== null,
      state: state.provider
        ? `${state.provider.modelId} · verified for text chat`
        : "Connect an OpenAI-compatible endpoint",
      onPress: () => router.push("/provider"),
    },
  ];

  return (
    <View className="flex-1 bg-background">
      <AppBar title="Plugins" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: Platform.OS === "web" ? barClearance : 32 }}
      >
        <Text className="px-4 pb-3 pt-4 text-sm leading-5 text-muted-foreground">
          What this app can reach. Every connection is entered by you and kept on this device.
        </Text>

        {rows.map((row) => (
          <Pressable
            key={row.key}
            accessibilityRole="button"
            accessibilityLabel={`${row.label}, ${row.connected ? "connected" : "not connected"}`}
            accessibilityHint={row.state}
            className="min-h-[64px] flex-row items-center gap-3 px-4 py-2 active:bg-secondary"
            onPress={row.onPress}
          >
            <SymbolView
              {...symbolProps(row.icon, { android: row.android })}
              size={22}
              tintColor={colors.primary}
            />
            <View className="flex-1">
              <Text className="font-medium">{row.label}</Text>
              <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={2}>
                {row.state}
              </Text>
            </View>
            <Text className="text-[13px] text-muted-foreground">
              {row.connected ? "Connected" : "Connect"}
            </Text>
            <SymbolView
              {...symbolProps("chevron.right")}
              size={16}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
