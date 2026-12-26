// The app's one global drawer. It is mounted once by the root layout and opened from any shell screen's top
// bar, so every destination is reachable from anywhere without a second navigation system.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { EmptyFaceSidebar } from "./EmptyFaceSidebar";

interface SidebarContextValue {
  isOpen: boolean;
  open(): void;
  close(): void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

export function SidebarProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const value = useMemo<SidebarContextValue>(
    () => ({ isOpen, open, close }),
    [isOpen, open, close],
  );

  return (
    <SidebarContext.Provider value={value}>
      {children}
      <EmptyFaceSidebar />
    </SidebarContext.Provider>
  );
}

export function useSidebar(): SidebarContextValue {
  const value = useContext(SidebarContext);
  if (!value) throw new Error("SidebarProvider is missing.");
  return value;
}
