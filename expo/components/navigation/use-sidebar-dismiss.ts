import { useEffect } from "react";
import { BackHandler } from "react-native";

/**
 * Android Back closes the drawer before anything else — the job the modal's `onRequestClose` used to do. Web has
 * no hardware Back to intercept, so its own variant listens for Escape instead.
 */
export function useSidebarDismiss(isOpen: boolean, close: () => void): void {
  useEffect(() => {
    if (!isOpen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [isOpen, close]);
}
