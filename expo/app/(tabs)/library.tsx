import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/native";
import { Text } from "@/components/ui/Text";

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top }} className="px-5 pb-3">
        <Text accessibilityRole="header" className="text-[28px] font-semibold tracking-tight">Library</Text>
      </View>
      <EmptyState
        title="Nothing saved yet"
        systemImage="photo"
        description="Image and video creation and downloads aren’t connected in this version."
      />
    </View>
  );
}