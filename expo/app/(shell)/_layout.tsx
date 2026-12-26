// The shell is a plain stack. Global navigation lives in the sidebar mounted by `app/_layout.tsx`; there is no
// tab bar and no second navigator, so every screen keeps the route it already had.
import { Stack } from "expo-router";

import { platformStackOptions } from "@/components/native/stackOptions";

export default function ShellLayout() {
  return <Stack screenOptions={{ headerShown: false, ...platformStackOptions }} />;
}
