import { Tabs } from "expo-router/js-tabs";
import { SymbolView } from "expo-symbols";

// The web tab bar lives in the `.web` variant; naming the file keeps TypeScript and Metro on the same module.
import { FloatingTabBar } from "@/components/floating-tab-bar.web";
import { APP_TABS } from "@/lib/tabs";
import { useThemeColors } from "@/lib/theme";

export default function AppTabsWebLayout() {
  const colors = useThemeColors();
  return (
    <Tabs
      screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}
      tabBar={(props) => <FloatingTabBar {...props} />}
    >
      {APP_TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color, size }) => (
              <SymbolView name={{ web: tab.web }} tintColor={color} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
