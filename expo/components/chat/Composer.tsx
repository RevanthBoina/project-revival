// The ChatBAR: one line of message, one row of choices, and a send arrow. Compact by design — the conversation
// above it is the screen, not the input box.
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { modeLabel, modelLabel, type ComposerSettings } from "@/lib/composer";
import { findModel } from "@/lib/models/registry";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export function Composer({
  draft,
  onChangeDraft,
  settings,
  providerModelId,
  providerConnected,
  sending,
  canSend,
  onSend,
  onOpenModelPicker,
  onOpenModePicker,
  onConnectProvider,
  hint,
  issue,
  working,
}: {
  draft: string;
  onChangeDraft(text: string): void;
  settings: ComposerSettings;
  providerModelId: string | null;
  providerConnected: boolean;
  sending: boolean;
  canSend: boolean;
  onSend(): void;
  onOpenModelPicker(): void;
  onOpenModePicker(): void;
  onConnectProvider(): void;
  hint: string | null;
  issue: string | null;
  working: string | null;
}) {
  const colors = useThemeColors();

  return (
    <View className="gap-1">
      {working ? (
        <Text accessibilityLiveRegion="polite" className="px-1 text-[13px] text-muted-foreground">
          {working}…
        </Text>
      ) : null}
      {issue ? (
        <Text accessibilityRole="alert" className="px-1 pb-1 text-sm text-destructive">
          {issue}
        </Text>
      ) : null}

      <View className="rounded-card border border-border bg-card px-2 pb-1 pt-1.5 shadow-sm dark:shadow-none">
        <View className="flex-row items-end gap-1">
          <TextInput
            accessibilityLabel="Message EmptyFace"
            className="max-h-[88px] min-h-[36px] flex-1 px-2 py-1.5 text-[16px] text-foreground"
            placeholder={hint ?? "Message EmptyFace…"}
            placeholderTextColor={colors.mutedForeground}
            value={draft}
            onChangeText={onChangeDraft}
            editable={providerConnected && !sending}
            multiline
            textAlignVertical="center"
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={onSend}
            autoCorrect
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={sending ? "Waiting for the reply" : "Send message"}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            hitSlop={6}
            className={`mb-1 min-h-[34px] min-w-[34px] items-center justify-center rounded-full ${
              canSend ? "bg-primary active:opacity-80" : "bg-secondary"
            }`}
            onPress={onSend}
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors.mutedForeground} />
            ) : (
              <SymbolView
                {...symbolProps("arrow.up", { android: "arrow_upward" })}
                size={18}
                tintColor={canSend ? colors.primaryForeground : colors.mutedForeground}
              />
            )}
          </Pressable>
        </View>

        <View className="flex-row items-center gap-1.5 pb-0.5 pl-1">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mode, ${modeLabel(settings.mode)}`}
            accessibilityHint="Choose what this message should make"
            className="min-h-[26px] flex-row items-center gap-1 rounded-full bg-secondary px-2 active:opacity-70"
            onPress={onOpenModePicker}
          >
            <Text className="text-[12px] text-foreground">{modeLabel(settings.mode)}</Text>
            <SymbolView
              {...symbolProps("chevron.down", { android: "expand_more" })}
              size={10}
              tintColor={colors.mutedForeground}
            />
          </Pressable>
          {providerConnected ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Model, ${modelLabel(settings, providerModelId)}`}
              accessibilityHint="Choose the model for your next message"
              className="min-h-[26px] flex-row items-center gap-1 rounded-full bg-secondary px-2 active:opacity-70"
              onPress={onOpenModelPicker}
            >
              <Text className="text-[12px] text-foreground" numberOfLines={1}>
                {settings.mode === "chat"
                  ? `Model: ${modelLabel(settings, providerModelId)}`
                  : settings.presetId
                    ? (findModel(settings.presetId)?.label ?? settings.presetId)
                    : "Preset: Auto"}
              </Text>
              <SymbolView
                {...symbolProps("chevron.down", { android: "expand_more" })}
                size={10}
                tintColor={colors.mutedForeground}
              />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Connect a chat provider"
              className="min-h-[26px] flex-row items-center gap-1 rounded-full bg-secondary px-2 active:opacity-70"
              onPress={onConnectProvider}
            >
              <SymbolView {...symbolProps("link")} size={11} tintColor={colors.primary} />
              <Text className="text-[12px] font-medium text-primary">Connect a provider</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
