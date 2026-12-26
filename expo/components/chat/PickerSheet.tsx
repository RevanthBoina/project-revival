// A short list of choices sliding over the conversation: the composer's chips open one of these instead of a
// full screen. Android Back and Escape close it before anything else, without touching the chat underneath.
import { SymbolView } from "expo-symbols";
import { useEffect, useRef } from "react";
import {
  Animated,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export interface PickerOption {
  key: string;
  label: string;
  detail?: string;
  selected: boolean;
  onPress(): void;
}

export function PickerSheet({
  title,
  options,
  onClose,
  footer,
}: {
  title: string;
  options: PickerOption[];
  onClose(): void;
  footer?: { label: string; onPress(): void };
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(slide, { toValue: 0, duration: 180, useNativeDriver: true }).start();
  }, [slide]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 120, elevation: 30 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Close ${title}`}
        className="flex-1 bg-black/40"
        onPress={onClose}
      />
      <Animated.View
        style={{
          backgroundColor: colors.background,
          paddingBottom: insets.bottom + 8,
          transform: [
            {
              translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 240] }),
            },
          ],
        }}
        className="absolute bottom-0 left-0 right-0 rounded-t-[20px] border-t border-border"
      >
        <View className="flex-row items-center gap-2 px-4 pb-2 pt-3">
          <Text accessibilityRole="header" className="flex-1 text-[17px] font-semibold">
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
            onPress={onClose}
          >
            <SymbolView {...symbolProps("xmark")} size={17} tintColor={colors.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView className="max-h-[320px]" showsVerticalScrollIndicator={false}>
          {options.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityState={{ selected: option.selected }}
              className="min-h-[52px] flex-row items-center gap-3 px-4 active:bg-secondary"
              onPress={option.onPress}
            >
              <View className="flex-1">
                <Text className="text-[15px] text-foreground">{option.label}</Text>
                {option.detail ? (
                  <Text className="mt-0.5 text-[13px] text-muted-foreground">{option.detail}</Text>
                ) : null}
              </View>
              {option.selected ? (
                <SymbolView
                  {...symbolProps("checkmark", { android: "check" })}
                  size={17}
                  tintColor={colors.primary}
                />
              ) : null}
            </Pressable>
          ))}
        </ScrollView>

        {footer ? (
          <Pressable
            accessibilityRole="button"
            className="min-h-[48px] flex-row items-center gap-2 border-t border-border px-4 active:opacity-65"
            onPress={footer.onPress}
          >
            <Text className="text-[15px] font-medium text-primary">{footer.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}
