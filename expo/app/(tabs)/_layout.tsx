import { NativeTabs } from "expo-router/native-tabs";

import { usePlatformTabsOptions } from "@/components/native";
import { APP_TABS, accent, accentTint } from "@/lib/tabs";
import { dynamicColor } from "@/lib/theme";

export default function AppTabsLayout() {
  const platformOptions = usePlatformTabsOptions();
  return (
    <NativeTabs
      {...platformOptions}
      tintColor={dynamicColor(accent.light, accent.dark)}
      indicatorColor={dynamicColor(accentTint.light, accentTint.dark)}
      labelVisibilityMode="labeled"
    >
      {APP_TABS.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
          <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}