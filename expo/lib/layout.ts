/**
 * Bottom space a screen's scroll content needs to clear whatever sits under it. The composer and the sidebar are
 * overlays that respect the safe area themselves, so nothing extra is reserved; screens still ask instead of
 * hardcoding a zero, because that is where a floating element would be accounted for.
 */
export function useComposerClearance(): number {
  return 0;
}
