import Constants from "expo-constants";
import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { AppBar } from "@/components/navigation/AppBar";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState, type AppearanceMode } from "@/lib/app-state";
import { formatBytes, isActiveStatus } from "@/lib/kaggle";
import { useComposerClearance } from "@/lib/layout";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const appearances: { label: string; value: AppearanceMode }[] = [
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
  { label: "System", value: "system" },
];

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="mb-7">
      <Text className="px-5 pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </Text>
      {children}
    </View>
  );
}

function Row({
  label,
  detail,
  icon,
  android,
  onPress,
  trailing,
}: {
  label: string;
  detail: string;
  icon: SFSymbol;
  android?: AndroidSymbol;
  onPress?: () => void;
  trailing?: string;
}) {
  const colors = useThemeColors();
  const content = (
    <>
      <SymbolView {...symbolProps(icon, { android })} size={22} tintColor={colors.primary} />
      <View className="flex-1">
        <Text className="font-medium">{label}</Text>
        <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={2}>
          {detail}
        </Text>
      </View>
      {trailing ? <Text className="text-[13px] text-muted-foreground">{trailing}</Text> : null}
      {onPress ? (
        <SymbolView
          {...symbolProps("chevron.right")}
          size={16}
          tintColor={colors.mutedForeground}
        />
      ) : null}
    </>
  );
  if (!onPress)
    return <View className="min-h-[64px] flex-row items-center gap-3 px-5 py-2">{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={detail}
      className="min-h-[64px] flex-row items-center gap-3 px-5 py-2 active:bg-secondary"
      onPress={onPress}
    >
      {content}
    </Pressable>
  );
}

/** Every setting in one place; each row opens the screen that owns it. */
export default function SettingsScreen() {
  const barClearance = useComposerClearance();
  const { state, setAppearanceMode, storageIssue, signedIn, accountEmail, syncStatus } =
    useEmptyFaceState();

  const account = state.kaggle.account;
  const activeRuns = state.kaggle.jobs.filter((job) => isActiveStatus(job.status)).length;
  const savedBytes = state.kaggle.artifacts.reduce((total, artifact) => total + artifact.bytes, 0);
  const version = Constants.expoConfig?.version;

  return (
    <View className="flex-1 bg-background">
      <AppBar title="Settings" />
      <ScrollView
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: Platform.OS === "web" ? barClearance : 32,
        }}
      >
        <Section label="Account">
          <Row
            label={signedIn ? (accountEmail ?? "Signed in") : "Sign in to sync chats"}
            detail={
              !signedIn
                ? "Keep your conversations on all your devices"
                : syncStatus === "failed"
                  ? "Chats couldn’t sync"
                  : syncStatus === "syncing"
                    ? "Syncing chats…"
                    : syncStatus === "unavailable"
                      ? "Sync isn’t available in this preview"
                      : "Chats are synced to your account"
            }
            icon={signedIn ? "person.crop.circle.fill" : "person.crop.circle"}
            android="account_circle"
            onPress={() => router.push("/account")}
          />
        </Section>

        <Section label="Connections">
          <Row
            label={state.provider ? "AI provider" : "Connect an AI provider"}
            detail={
              state.provider
                ? `${state.provider.modelId} · verified for text chat`
                : "Use a compatible endpoint and model ID"
            }
            icon={state.provider ? "checkmark.circle.fill" : "cloud"}
            android={state.provider ? "check_circle" : "cloud"}
            onPress={() => router.push("/provider")}
          />
          <Row
            label={account ? "Kaggle compute" : "Connect Kaggle compute"}
            detail={
              account
                ? activeRuns > 0
                  ? `@${account.username} · ${activeRuns === 1 ? "1 run in progress" : `${activeRuns} runs in progress`}`
                  : `@${account.username} · notebooks run on your own account`
                : "Run notebooks on your own Kaggle account"
            }
            icon={account ? "checkmark.circle.fill" : "cpu"}
            android={account ? "check_circle" : "memory"}
            onPress={() => router.push("/kaggle")}
          />
        </Section>

        <Section label="Appearance">
          <View className="flex-row gap-2 px-5">
            {appearances.map((appearance) => {
              const selected = state.appearanceMode === appearance.value;
              return (
                <Pressable
                  key={appearance.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={`min-h-[44px] flex-1 items-center justify-center rounded-control px-2 ${
                    selected ? "bg-primary" : "bg-secondary active:opacity-70"
                  }`}
                  onPress={() => setAppearanceMode(appearance.value)}
                >
                  <Text
                    className={`text-sm font-medium ${
                      selected ? "text-primary-foreground" : "text-foreground"
                    }`}
                  >
                    {appearance.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Section>

        <Section label="Storage & privacy">
          <Row
            label="Saved files"
            detail="Files you saved from Kaggle runs live in Library, on this device."
            icon="square.stack"
            android="inventory_2"
            trailing={
              state.kaggle.artifacts.length === 0
                ? "Empty"
                : `${state.kaggle.artifacts.length} · ${formatBytes(savedBytes)}`
            }
            onPress={() => router.push("/library")}
          />
          <Row
            label="Data & privacy"
            detail={
              signedIn
                ? "Chats are saved on this device and synced to your account."
                : "Chats stay on this device until you sign in to sync."
            }
            icon="hand.raised"
            android="privacy_tip"
            onPress={() => router.push("/privacy")}
          />
        </Section>

        <Section label="About">
          <Row
            label="EmptyFace"
            detail="Kaggle compute and your own AI provider, on the device you hold."
            icon="info.circle"
            android="info"
            trailing={version ? `v${version}` : undefined}
          />
        </Section>

        {storageIssue ? (
          <Text accessibilityRole="alert" className="px-5 pb-4 text-sm text-destructive">
            Some changes could not be saved on this device. Check available storage and try again.
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
