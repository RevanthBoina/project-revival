import { palette } from "./theme";

export const APP_TABS = [
  {
    name: "index",
    title: "Chat",
    sf: { default: "bubble.left", selected: "bubble.left.fill" },
    md: "chat_bubble_outline",
    web: "chat_bubble_outline",
  },
  {
    name: "library",
    title: "Library",
    sf: { default: "square.grid.2x2", selected: "square.grid.2x2.fill" },
    md: "grid_view",
    web: "grid_view",
  },
  {
    name: "profile",
    title: "Profile",
    sf: { default: "person.crop.circle", selected: "person.crop.circle.fill" },
    md: "account_circle",
    web: "account_circle",
  },
] as const;

export const accent = { light: palette.light.primary, dark: palette.dark.primary } as const;
export const accentTint = { light: "#e8efff", dark: "#243856" } as const;