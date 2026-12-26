import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";

import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { ChatConnectionError, normalizeBaseUrl, verifyProvider } from "@/lib/chat-api";
import { readProviderKey, removeProviderKey, saveProviderKey, SecureKeyStorageError } from "@/lib/secure-provider-key";
import { useThemeColors } from "@/lib/theme";

export default function ProviderScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { ready, state, setProvider } = useEmptyFaceState();
  const [baseUrl, setBaseUrl] = useState(state.provider?.baseUrl ?? "https://");
  const [modelId, setModelId] = useState(state.provider?.modelId ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const verifyAndConnect = async () => {
    if (!ready || busy) return;
    setError(null);
    const model = modelId.trim();
    if (!model) {
      setError("Enter the model ID from your provider.");
      return;
    }
    if (!apiKey.trim()) {
      setError("Enter the API key for this endpoint.");
      return;
    }

    setBusy(true);
    try {
      const endpoint = normalizeBaseUrl(baseUrl);
      await verifyProvider({ baseUrl: endpoint, modelId: model, apiKey: apiKey.trim() });
      await saveProviderKey(apiKey.trim());
      setProvider({ baseUrl: endpoint, modelId: model });
      setApiKey("");
      router.back();
    } catch (issue) {
      if (issue instanceof ChatConnectionError) setError(issue.message);
      else if (issue instanceof SecureKeyStorageError) {
        setError("The provider was not connected because secure key storage is unavailable in this app install.");
      } else setError("The connection could not be saved. Check your entries and try again.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await removeProviderKey();
      setProvider(null);
      router.back();
    } catch {
      setError("The saved key could not be removed from this device.");
      setConfirmDisconnect(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View className="flex-1 bg-background">
        <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
          <Pressable accessibilityRole="button" accessibilityLabel="Back to settings" className="min-h-[44px] min-w-[44px] items-center justify-center" onPress={() => router.back()}>
            <SymbolView name={{ ios: "chevron.left", android: "arrow_back", web: "arrow_back" }} size={22} tintColor={colors.foreground} />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">Chat provider</Text>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28 }}>
          <Text className="mb-2 text-[22px] font-semibold">OpenAI-compatible API</Text>
          <Text className="mb-6 text-[15px] leading-5 text-muted-foreground">
            Use a compatible text endpoint and the model ID supplied by that service. This connection is for streamed text chat.
          </Text>

          <FieldLabel>API base URL</FieldLabel>
          <TextInput
            accessibilityLabel="API base URL"
            className="min-h-[48px] rounded-control bg-input px-4 text-[16px] text-foreground"
            value={baseUrl}
            onChangeText={setBaseUrl}
            placeholder="https://service.example/v1"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
          />

          <FieldLabel className="mt-5">Model ID</FieldLabel>
          <TextInput
            accessibilityLabel="Model ID"
            className="min-h-[48px] rounded-control bg-input px-4 text-[16px] text-foreground"
            value={modelId}
            onChangeText={setModelId}
            placeholder="Model ID from your provider"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
          />

          <FieldLabel className="mt-5">API key</FieldLabel>
          <TextInput
            accessibilityLabel="API key"
            className="min-h-[48px] rounded-control bg-input px-4 text-[16px] text-foreground"
            value={apiKey}
            onChangeText={setApiKey}
            placeholder={state.provider ? "Re-enter key to verify or replace" : "Enter the API key"}
            placeholderTextColor={colors.mutedForeground}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            returnKeyType="done"
          />

          <View className="mt-5 rounded-control bg-muted p-4">
            <Text className="text-[14px] leading-5 text-muted-foreground">
              Verification sends a short test prompt and may use your provider quota. Chats send the conversation context to the endpoint you choose. Connect only a service you trust.
            </Text>
          </View>
          {Platform.OS === "web" ? (
            <Text className="mt-3 text-[14px] leading-5 text-muted-foreground">
              In this browser preview, the key stays in memory and is cleared when you close the page.
            </Text>
          ) : (
            <Text className="mt-3 text-[14px] leading-5 text-muted-foreground">
              On your phone, the key is kept in encrypted device storage and is not included with conversation settings.
            </Text>
          )}

          {error ? <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">{error}</Text> : null}

          <Pressable
            accessibilityRole="button"
            disabled={!ready || busy}
            className="mt-5 min-h-[52px] items-center justify-center rounded-control bg-primary active:opacity-80 disabled:opacity-50"
            onPress={verifyAndConnect}
          >
            <Text className="font-semibold text-primary-foreground">{busy ? "Checking connection…" : "Verify & connect"}</Text>
          </Pressable>

          {state.provider ? (
            <View className="mt-5">
              {confirmDisconnect ? (
                <View className="rounded-control bg-muted p-4">
                  <Text className="font-medium">Remove the saved provider key?</Text>
                  <Text className="mt-1 text-sm leading-5 text-muted-foreground">Conversation history will remain on this device.</Text>
                  <View className="mt-3 flex-row gap-2">
                    <Pressable className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary" onPress={() => setConfirmDisconnect(false)}>
                      <Text className="font-medium">Keep connected</Text>
                    </Pressable>
                    <Pressable className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive" onPress={disconnect}>
                      <Text className="font-medium text-destructive-foreground">Disconnect</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable className="min-h-[48px] items-center justify-center rounded-control active:bg-secondary" onPress={() => setConfirmDisconnect(true)}>
                  <Text className="font-medium text-destructive">Disconnect provider</Text>
                </Pressable>
              )}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function FieldLabel({ children, className = "" }: { children: string; className?: string }) {
  return <Text className={`mb-2 text-[15px] font-medium ${className}`}>{children}</Text>;
}