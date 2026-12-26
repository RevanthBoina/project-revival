import { Redirect } from "expo-router";
import { Pressable, View } from "react-native";

import { EmptyFaceMark } from "@/components/EmptyFaceMark";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";

export default function IntroductionScreen() {
  const { ready, state, completeIntroduction } = useEmptyFaceState();

  if (ready && state.introductionComplete) return <Redirect href="/(shell)" />;

  return (
    <View className="flex-1 items-center justify-center bg-background px-6">
      <View className="w-full max-w-[440px] items-start">
        <View className="flex-row items-center gap-3">
          <EmptyFaceMark size={56} />
          <Text className="text-[19px] font-semibold tracking-tight">EmptyFace</Text>
        </View>
        <Text accessibilityRole="header" className="mb-2 mt-8 text-[30px] font-semibold tracking-tight">Your AI workspace</Text>
        <Text className="text-[17px] leading-6 text-muted-foreground">
          Chat with a text model you trust, and keep conversations on this device. No account is needed.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="mt-8 min-h-[52px] w-full items-center justify-center rounded-control bg-primary active:opacity-85"
          onPress={completeIntroduction}
          disabled={!ready}
        >
          <Text className="font-semibold text-primary-foreground">{ready ? "Continue" : "Opening…"}</Text>
        </Pressable>
      </View>
    </View>
  );
}