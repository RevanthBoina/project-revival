// A square thumbnail for a file: the picture itself when it is an image, an icon when it is anything else.
// Images load from wherever the caller has them — a saved file on this device, or a signed Kaggle link that is
// only good for a moment.
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { fileKind } from "@/lib/library";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const ICONS = {
  video: { ios: "film", android: "movie" },
  audio: { ios: "waveform", android: "graphic_eq" },
  data: { ios: "tablecells", android: "table_chart" },
  doc: { ios: "doc.text", android: "description" },
} as const;

export function Preview({
  name,
  uri,
  size = 44,
  fill = false,
}: {
  name: string;
  uri: string | null;
  /** Height in points, and the width of a square thumbnail. */
  size?: number;
  /** Fill the parent's width instead of being square. */
  fill?: boolean;
}) {
  const colors = useThemeColors();
  const kind = fileKind(name);

  if (kind === "image" && uri) {
    return (
      <Image
        source={{ uri }}
        style={{
          width: fill ? "100%" : size,
          height: size,
          borderRadius: fill ? 0 : 10,
          backgroundColor: colors.muted,
        }}
        contentFit="cover"
        accessible
        accessibilityLabel={name}
        cachePolicy="memory"
      />
    );
  }

  const icon = ICONS[kind === "image" ? "doc" : kind];
  return (
    <View
      style={{ width: size, height: size, borderRadius: 10, backgroundColor: colors.muted }}
      className="items-center justify-center"
    >
      <SymbolView
        {...symbolProps(icon.ios)}
        size={size * 0.42}
        tintColor={colors.mutedForeground}
      />
    </View>
  );
}
