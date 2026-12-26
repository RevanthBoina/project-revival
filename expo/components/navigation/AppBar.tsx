// The one top bar every shell screen uses: the menu that opens the global sidebar, the screen's title, and at
// most one action that belongs to that screen.
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { useSidebar } from "./SidebarProvider";

export interface AppBarAction {
  label: string;
  icon: SFSymbol;
  android?: AndroidSymbol;
  onPress(): void;
}

export function AppBar({ title, action }: { title: string; action?: AppBarAction }) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { open } = useSidebar();

  return (
    <View style={{ paddingTop: insets.top }} className="border-b border-border/60">
      <View className="h-[52px] flex-row items-center gap-1 px-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open menu"
          className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
          onPress={open}
        >
          <SymbolView {...symbolProps("line.3.horizontal", { android: "menu" })} size={21} tintColor={colors.foreground} />
        </Pressable>
        <Text
          accessibilityRole="header"
          accessibilityLabel={title}
          className="flex-1 text-[19px] font-semibold tracking-tight"
          numberOfLines={1}
        >
          {title}
        </Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
            onPress={action.onPress}
          >
            <SymbolView
              {...symbolProps(action.icon, { android: action.android })}
              size={21}
              tintColor={colors.primary}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
