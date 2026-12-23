import { router } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";

import { Text } from "@/components/ui/Text";
import { useThemeColors } from "@/lib/theme";

export default function DataPrivacyScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();

  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to profile" className="min-h-[44px] min-w-[44px] items-center justify-center" onPress={() => router.back()}>
          <SymbolView name={{ ios: "chevron.left", android: "arrow_back", web: "arrow_back" }} size={22} tintColor={colors.foreground} />
        </Pressable>
        <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">Data & privacy</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 28 }}>
        <Text className="mb-3 text-[22px] font-semibold">Your data stays yours</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          EmptyFace stores conversations and appearance settings on this device. No account is needed to chat.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">When you sign in</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          Signing in is optional. If you do, your email address and your conversations are stored in your EmptyFace account so they appear on your other devices. Signing out removes them from this device. You can delete your account and every synced conversation at any time from Profile, under Account.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">When you connect a model</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          The endpoint you choose receives your verification prompt or chat message, the relevant conversation context, and your API key in the request. The provider may handle those requests under its own terms; review its privacy information before connecting.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">Your provider key</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          On a phone, the key is stored in encrypted device storage. In the browser preview, it is held in memory only and cleared when the page closes. Your key is never synced to your account. Disconnecting removes the saved key but keeps conversation history.
        </Text>
      </ScrollView>
    </View>
  );
}