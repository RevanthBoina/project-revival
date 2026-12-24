import { router } from "expo-router";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "expo-symbols";
import { symbolProps } from "@/lib/symbols";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState, type AppearanceMode } from "@/lib/app-state";
import { isActiveStatus } from "@/lib/kaggle";
import { useThemeColors } from "@/lib/theme";
import { useTabBarClearance } from "@/components/floating-tab-bar";

const appearances: { label: string; value: AppearanceMode }[] = [
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
  { label: "System", value: "system" },
];

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const barClearance = useTabBarClearance();
  const { state, setAppearanceMode, storageIssue, signedIn, accountEmail, syncStatus } =
    useEmptyFaceState();
  const kaggleAccount = state.kaggle.account;
  const activeRuns = state.kaggle.jobs.filter((job) => isActiveStatus(job.status)).length;

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top,
          paddingBottom: Platform.OS === "web" ? barClearance : 32,
        }}
      >
        <View className="px-5 pb-5 pt-1">
          <Text accessibilityRole="header" className="text-[28px] font-semibold tracking-tight">
            Profile
          </Text>
        </View>

        <View className="mb-8">
          <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Account
          </Text>
          <Pressable
            accessibilityRole="button"
            className="min-h-[64px] flex-row items-center gap-3 px-5 active:bg-secondary"
            onPress={() => router.push("/account")}
          >
            <SymbolView
              {...symbolProps(signedIn ? "person.crop.circle.fill" : "person.crop.circle", {
                android: "account_circle",
              })}
              size={24}
              tintColor={colors.primary}
            />
            <View className="flex-1">
              <Text className="font-medium">
                {signedIn ? (accountEmail ?? "Signed in") : "Sign in to sync chats"}
              </Text>
              <Text
                className={`mt-1 text-sm ${signedIn && syncStatus === "failed" ? "text-destructive" : "text-muted-foreground"}`}
              >
                {!signedIn
                  ? "Keep your conversations on all your devices"
                  : syncStatus === "failed"
                    ? "Chats couldn’t sync"
                    : syncStatus === "syncing"
                      ? "Syncing chats…"
                      : syncStatus === "unavailable"
                        ? "Sync isn’t available in this preview"
                        : "Chats are synced to your account"}
              </Text>
            </View>
            <SymbolView
              {...symbolProps("chevron.right")}
              size={18}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
        </View>

        <View className="mb-8">
          <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Chat provider
          </Text>
          <Pressable
            accessibilityRole="button"
            className="min-h-[64px] flex-row items-center gap-3 px-5 active:bg-secondary"
            onPress={() => router.push("/provider")}
          >
            <SymbolView
              {...symbolProps(state.provider ? "checkmark.circle.fill" : "cloud")}
              size={24}
              tintColor={colors.primary}
            />
            <View className="flex-1">
              <Text className="font-medium">
                {state.provider ? "OpenAI-compatible API" : "Connect a chat provider"}
              </Text>
              <Text className="mt-1 text-sm text-muted-foreground">
                {state.provider
                  ? `${state.provider.modelId} · verified for text chat`
                  : "Use a compatible endpoint and model ID"}
              </Text>
            </View>
            <SymbolView
              {...symbolProps("chevron.right")}
              size={18}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
        </View>

        <View className="mb-8">
          <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Compute
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              kaggleAccount
                ? `Kaggle compute, connected as ${kaggleAccount.username}`
                : "Connect Kaggle compute"
            }
            className="min-h-[64px] flex-row items-center gap-3 px-5 active:bg-secondary"
            onPress={() => router.push("/kaggle")}
          >
            <SymbolView
              {...symbolProps(kaggleAccount ? "checkmark.circle.fill" : "cpu", {
                android: kaggleAccount ? "check_circle" : "memory",
              })}
              size={24}
              tintColor={colors.primary}
            />
            <View className="flex-1">
              <Text className="font-medium">
                {kaggleAccount ? "Kaggle compute" : "Connect Kaggle compute"}
              </Text>
              <Text className="mt-1 text-sm text-muted-foreground">
                {kaggleAccount
                  ? activeRuns > 0
                    ? `@${kaggleAccount.username} · ${activeRuns === 1 ? "1 run in progress" : `${activeRuns} runs in progress`}`
                    : `@${kaggleAccount.username} · notebooks run on your own account`
                  : "Run notebooks on your own Kaggle account"}
              </Text>
            </View>
            <SymbolView
              {...symbolProps("chevron.right")}
              size={18}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
        </View>

        <View className="mb-8">
          <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Appearance
          </Text>
          <View className="flex-row gap-2 px-5">
            {appearances.map((appearance) => {
              const selected = state.appearanceMode === appearance.value;
              return (
                <Pressable
                  key={appearance.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={`min-h-[44px] flex-1 items-center justify-center rounded-control px-2 ${selected ? "bg-primary" : "bg-secondary active:opacity-70"}`}
                  onPress={() => setAppearanceMode(appearance.value)}
                >
                  <Text
                    className={`text-sm font-medium ${selected ? "text-primary-foreground" : "text-foreground"}`}
                  >
                    {appearance.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View className="mb-8">
          <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            On this device
          </Text>
          <View className="min-h-[64px] flex-row items-center gap-3 px-5">
            <SymbolView
              {...symbolProps("lock.fill")}
              size={24}
              tintColor={colors.mutedForeground}
            />
            <View className="flex-1">
              <Text className="font-medium">Conversation history</Text>
              <Text className="mt-1 text-sm text-muted-foreground">
                {signedIn
                  ? "Saved on this device and synced to your account."
                  : "Stays on this device until you sign in to sync."}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            className="min-h-[56px] flex-row items-center gap-3 px-5 active:bg-secondary"
            onPress={() => router.push("/privacy")}
          >
            <SymbolView
              {...symbolProps("hand.raised", { android: "privacy_tip" })}
              size={24}
              tintColor={colors.mutedForeground}
            />
            <Text className="flex-1 font-medium">Data & privacy</Text>
            <SymbolView
              {...symbolProps("chevron.right")}
              size={18}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
        </View>

        {storageIssue ? (
          <Text accessibilityRole="alert" className="px-5 text-sm text-destructive">
            Some changes could not be saved on this device. Check available storage and try again.
          </Text>
        ) : null}
        <Text className="px-5 text-sm text-muted-foreground">EmptyFace</Text>
      </ScrollView>
    </View>
  );
}
