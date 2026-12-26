// The only global navigation surface: every destination, the pinned shortlist, and the chronological history.
// Rows lead to screens that exist — a destination appears here when its screen lands, never before.
import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyFaceMark } from "@/components/EmptyFaceMark";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import type { Conversation } from "@/lib/conversation";
import { historySections, pinnedConversations } from "@/lib/pins";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { useSidebar } from "./SidebarProvider";
import { useSidebarDismiss } from "./use-sidebar-dismiss";

const PANEL_MAX_WIDTH = 320;

interface Row {
  key: string;
  label: string;
  icon: SFSymbol;
  /** The Material Symbol Android and web draw, when the table has no entry for the SF name. */
  android?: AndroidSymbol;
  onPress(): void;
}

function Row({ row }: { row: Row }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.label}
      className="min-h-[44px] flex-row items-center gap-3 rounded-control px-3 active:bg-secondary"
      onPress={row.onPress}
    >
      <SymbolView
        {...symbolProps(row.icon, { android: row.android })}
        size={19}
        tintColor={colors.mutedForeground}
      />
      <Text className="flex-1 text-[15px] text-foreground">{row.label}</Text>
    </Pressable>
  );
}

function SectionHeading({
  label,
  icon,
  expanded,
  onToggle,
  onAction,
  actionLabel,
}: {
  label: string;
  icon: SFSymbol;
  expanded: boolean;
  onToggle(): void;
  onAction?: () => void;
  actionLabel?: string;
}) {
  const colors = useThemeColors();
  return (
    <View className="mt-4 flex-row items-center">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${expanded ? "Collapse" : "Expand"} ${label}`}
        className="min-h-[36px] flex-1 flex-row items-center gap-2 px-3 active:opacity-65"
        onPress={onToggle}
      >
        <SymbolView {...symbolProps(icon)} size={13} tintColor={colors.mutedForeground} />
        <Text className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </Text>
        <SymbolView
          {...symbolProps(expanded ? "chevron.up" : "chevron.down")}
          size={12}
          tintColor={colors.mutedForeground}
        />
      </Pressable>
      {onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel ?? label}
          className="min-h-[36px] min-w-[36px] items-center justify-center active:opacity-65"
          onPress={onAction}
        >
          <SymbolView
            {...symbolProps("line.3.horizontal.decrease", { android: "filter_list" })}
            size={15}
            tintColor={colors.mutedForeground}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

function ConversationRow({
  conversation,
  pinned,
  onOpen,
  onTogglePin,
}: {
  conversation: Conversation;
  pinned: boolean;
  onOpen(): void;
  onTogglePin(): void;
}) {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${conversation.title}`}
        className="min-h-[40px] flex-1 justify-center rounded-control px-3 active:bg-secondary"
        onPress={onOpen}
      >
        <Text className="text-[14px] text-foreground" numberOfLines={1}>
          {conversation.title}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pinned ? `Unpin ${conversation.title}` : `Pin ${conversation.title}`}
        className="min-h-[40px] min-w-[36px] items-center justify-center active:opacity-65"
        onPress={onTogglePin}
      >
        <SymbolView
          {...symbolProps(pinned ? "pin.fill" : "pin")}
          size={14}
          tintColor={pinned ? colors.primary : colors.mutedForeground}
        />
      </Pressable>
    </View>
  );
}

export function EmptyFaceSidebar() {
  const { isOpen, close } = useSidebar();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const {
    ready,
    state,
    accountEmail,
    createConversation,
    selectConversation,
    togglePinnedConversation,
  } = useEmptyFaceState();

  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);
  const slide = useRef(new Animated.Value(-1)).current;
  const panelWidth = Math.min(PANEL_MAX_WIDTH, Math.round(width * 0.85));

  useEffect(() => {
    if (!isOpen) {
      slide.setValue(-1);
      return;
    }
    Animated.timing(slide, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [isOpen, slide]);

  useSidebarDismiss(isOpen, close);

  const pinned = useMemo(
    () => pinnedConversations(state.conversations, state.pinnedConversationIds),
    [state.conversations, state.pinnedConversationIds],
  );
  const pinnedIds = useMemo(
    () => new Set(state.pinnedConversationIds),
    [state.pinnedConversationIds],
  );
  const sections = useMemo(
    () => historySections(state.conversations.filter((item) => !pinnedIds.has(item.id))),
    [state.conversations, pinnedIds],
  );
  const activeJobs = state.kaggle.jobs.filter(
    (job) =>
      job.status === "queued" || job.status === "running" || job.status === "cancelRequested",
  );

  const go = (
    path:
      | "/"
      | "/search"
      | "/projects"
      | "/compute"
      | "/plugins"
      | "/library"
      | "/models"
      | "/settings"
      | "/account",
  ) => {
    close();
    router.navigate(path);
  };

  const openConversation = (id: string) => {
    selectConversation(id);
    close();
    router.navigate("/");
  };

  const rows: Row[] = [
    {
      key: "new",
      label: "New Chat",
      icon: "square.and.pencil",
      android: "edit_square",
      onPress: () => {
        createConversation();
        close();
        router.navigate("/");
      },
    },
    {
      key: "search",
      label: "Search",
      icon: "magnifyingglass",
      onPress: () => go("/search"),
    },
    {
      key: "projects",
      label: "Projects",
      icon: "folder",
      android: "folder",
      onPress: () => go("/projects"),
    },
    {
      key: "compute",
      label: "Compute",
      icon: "cpu",
      android: "memory",
      onPress: () => go("/compute"),
    },
    {
      key: "plugins",
      label: "Plugins",
      icon: "puzzlepiece",
      android: "extension",
      onPress: () => go("/plugins"),
    },
    {
      key: "library",
      label: "Your Library",
      icon: "square.stack",
      android: "inventory_2",
      onPress: () => go("/library"),
    },
    {
      key: "models",
      label: "Models",
      icon: "cube",
      android: "deployed_code",
      onPress: () => go("/models"),
    },
  ];

  const accountName =
    accountEmail ?? (state.kaggle.account ? `@${state.kaggle.account.username}` : "This device");

  if (!isOpen) return null;

  return (
    // A sibling overlay painted after the navigator, not a modal: a modal's own window can end up beneath the
    // screens it is meant to cover, which is exactly what a drawer must not do.
    <View
      style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 24 }]}
      accessibilityViewIsModal
    >
      <View className="flex-1 flex-row">
        <Animated.View
          style={{
            width: panelWidth,
            // An explicit surface colour keeps the panel opaque whatever platform resolves the class to.
            backgroundColor: colors.background,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            transform: [
              {
                translateX: slide.interpolate({
                  inputRange: [-1, 0],
                  outputRange: [-panelWidth, 0],
                }),
              },
            ],
          }}
          className="h-full bg-background"
        >
          <View className="flex-row items-center gap-2 px-4 pb-2 pt-1">
            <EmptyFaceMark size={22} />
            <Text accessibilityRole="header" className="flex-1 text-[17px] font-semibold">
              EmptyFace
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
              onPress={close}
            >
              <SymbolView {...symbolProps("xmark")} size={18} tintColor={colors.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView
            className="flex-1"
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
            showsVerticalScrollIndicator={false}
          >
            <View className="gap-0.5">
              {rows.map((row) => (
                <Row key={row.key} row={row} />
              ))}
            </View>

            {pinned.length > 0 ? (
              <>
                <SectionHeading
                  label="Pinned"
                  icon="pin"
                  expanded={pinnedOpen}
                  onToggle={() => setPinnedOpen((value) => !value)}
                />
                {pinnedOpen
                  ? pinned.map((conversation) => (
                      <ConversationRow
                        key={conversation.id}
                        conversation={conversation}
                        pinned
                        onOpen={() => openConversation(conversation.id)}
                        onTogglePin={() => togglePinnedConversation(conversation.id)}
                      />
                    ))
                  : null}
              </>
            ) : null}

            <SectionHeading
              label="Chats & Tasks"
              icon="clock"
              expanded={historyOpen}
              onToggle={() => setHistoryOpen((value) => !value)}
            />

            {historyOpen ? (
              <>
                {activeJobs.map((job) => (
                  <Pressable
                    key={job.jobId}
                    accessibilityRole="button"
                    accessibilityLabel={`Open run ${job.title || job.notebookRef}`}
                    className="min-h-[40px] flex-row items-center gap-2 rounded-control px-3 active:bg-secondary"
                    onPress={() => {
                      close();
                      router.push(`/kaggle-job?jobId=${encodeURIComponent(job.jobId)}`);
                    }}
                  >
                    <SymbolView
                      {...symbolProps("shippingbox")}
                      size={14}
                      tintColor={colors.primary}
                    />
                    <Text className="flex-1 text-[14px] text-foreground" numberOfLines={1}>
                      {job.title || job.notebookRef}
                    </Text>
                    <Text className="text-[12px] text-muted-foreground">
                      {job.status === "queued" ? "Queued" : "Running"}
                    </Text>
                  </Pressable>
                ))}

                {ready && sections.length === 0 && activeJobs.length === 0 ? (
                  <Text className="px-3 py-2 text-[13px] leading-5 text-muted-foreground">
                    Chats you start appear here.
                  </Text>
                ) : null}

                {sections.map((section) => (
                  <View key={section.key} className="mt-1">
                    <Text className="px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {section.label}
                    </Text>
                    {section.items.map((conversation) => (
                      <ConversationRow
                        key={conversation.id}
                        conversation={conversation}
                        pinned={false}
                        onOpen={() => openConversation(conversation.id)}
                        onTogglePin={() => togglePinnedConversation(conversation.id)}
                      />
                    ))}
                  </View>
                ))}
              </>
            ) : null}
          </ScrollView>

          <View className="border-t border-border px-3 pb-2 pt-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open account"
              className="min-h-[48px] flex-row items-center gap-3 rounded-control px-2 active:bg-secondary"
              onPress={() => go("/account")}
            >
              <View className="h-8 w-8 items-center justify-center rounded-full bg-secondary">
                <Text className="text-[13px] font-semibold text-foreground">
                  {accountName.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <Text className="flex-1 text-[14px] text-foreground" numberOfLines={1}>
                {accountName}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open settings"
              className="min-h-[44px] flex-row items-center gap-3 rounded-control px-2 active:bg-secondary"
              onPress={() => go("/settings")}
            >
              <SymbolView
                {...symbolProps("gearshape")}
                size={18}
                tintColor={colors.mutedForeground}
              />
              <Text className="flex-1 text-[15px] text-foreground">Settings</Text>
            </Pressable>
            <Text className="mt-1 px-2 text-[11px] text-muted-foreground">
              {activeJobs.length > 0
                ? `${activeJobs.length} run${activeJobs.length === 1 ? "" : "s"} in progress on Kaggle`
                : "No run in progress"}
            </Text>
          </View>
        </Animated.View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          className="flex-1 bg-black/40"
          onPress={close}
        />
      </View>
    </View>
  );
}
