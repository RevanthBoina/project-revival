import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Kaggle requests go through the EmptyFace account, so a signed-out person gets the way in, not an error. */
export function SignInNotice({ detail, className }: { detail: string; className?: string }) {
  const colors = useThemeColors();
  return (
    <View className={cn("rounded-card bg-card p-4", className)}>
      <View className="flex-row items-center gap-3">
        <SymbolView
          {...symbolProps("person.crop.circle", { android: "account_circle" })}
          size={24}
          tintColor={colors.primary}
        />
        <Text className="flex-1 font-semibold">Sign in to use Kaggle compute</Text>
      </View>
      <Text className="mt-2 text-[14px] leading-5 text-muted-foreground">{detail}</Text>
      <Button
        className="mt-4 min-h-[52px]"
        onPress={() => router.push({ pathname: "/account", params: { then: "back" } })}
      >
        Sign in to continue
      </Button>
    </View>
  );
}
