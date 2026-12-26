import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInNotice } from "@/components/kaggle/SignInNotice";
import { StatusPill } from "@/components/kaggle/StatusPill";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useEmptyFaceState } from "@/lib/app-state";
import { connectKaggle, describeKaggleFailure, disconnectKaggle } from "@/lib/kaggle-api";
import {
  KaggleCredentialStorageError,
  parsePastedKaggleToken,
  readKaggleCredential,
  removeKaggleCredential,
  saveKaggleCredential,
} from "@/lib/kaggle-credential";
import { KAGGLE_SETTINGS_URL, isActiveStatus, relativeTime } from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Connect the user's own Kaggle account, then show and start its runs. */
export default function KaggleScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const toast = useToast();
  const { ready, state, setKaggleAccount, signedIn } = useEmptyFaceState();
  const account = state.kaggle.account;

  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [keyOnDevice, setKeyOnDevice] = useState<boolean | null>(null);

  // The account name is stored with the chats, the key is not: after a reinstall or a browser reload this tells
  // the screen whether the key is still there.
  useEffect(() => {
    let active = true;
    readKaggleCredential()
      .then((credential) => {
        if (active) setKeyOnDevice(Boolean(credential));
      })
      .catch(() => {
        if (active) setKeyOnDevice(false);
      });
    return () => {
      active = false;
    };
  }, [account?.username]);

  const onTokenChange = useCallback((text: string) => {
    setToken(text);
    // Pasting kaggle.json fills the username too, so the account name never has to be typed by hand.
    const parsed = parsePastedKaggleToken(text);
    if (parsed?.username) setUsername(parsed.username);
  }, []);

  const connect = async () => {
    if (busy) return;
    setError(null);
    const pasted = parsePastedKaggleToken(token);
    const key = (pasted?.key ?? token).trim();
    const name = (pasted?.username ?? username).trim();
    if (!name) {
      setError("Enter the Kaggle username from kaggle.json.");
      return;
    }
    if (key.length < 8) {
      setError("Paste the API key from kaggle.json, or the whole file.");
      return;
    }

    setBusy(true);
    try {
      // Kaggle answers this call itself, so nothing is stored until the key is proven to work.
      const verified = await connectKaggle({ username: name, key });
      await saveKaggleCredential({ username: verified.username, key });
      setKaggleAccount({ username: verified.username, connectedAt: Date.now() });
      setToken("");
      setUsername("");
      setKeyOnDevice(true);
      toast.show({ message: `Connected as ${verified.username}`, symbol: "checkmark.circle" });
    } catch (issue) {
      setError(
        issue instanceof KaggleCredentialStorageError
          ? issue.message
          : describeKaggleFailure(issue),
      );
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await removeKaggleCredential();
    } catch {
      setError("The key could not be removed from this device. Try again.");
      setBusy(false);
      return;
    }
    try {
      await disconnectKaggle();
    } catch {
      // The server keeps no key; its short-lived submission notes expire on their own.
    }
    setKaggleAccount(null);
    setConfirmDisconnect(false);
    setKeyOnDevice(false);
    setBusy(false);
    toast.show({ message: "Kaggle disconnected", symbol: "checkmark.circle" });
  };

  const pastedAccount = parsePastedKaggleToken(token)?.username ?? null;
  const runs = state.kaggle.jobs;
  const activeRuns = runs.filter((job) => isActiveStatus(job.status)).length;

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 bg-background">
        <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to settings"
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={() => router.back()}
          >
            <SymbolView {...symbolProps("chevron.left")} size={22} tintColor={colors.foreground} />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">
            Kaggle compute
          </Text>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        >
          {account ? (
            <View className="px-5">
              {!signedIn ? (
                <SignInNotice
                  className="mb-4"
                  detail="You’re signed out of EmptyFace. Sign in to start runs, check on them and save their files. Your Kaggle key is still on this device."
                />
              ) : null}
              <View className="rounded-card bg-card p-4">
                <View className="flex-row items-center gap-3">
                  <SymbolView
                    {...symbolProps("checkmark.circle.fill", { android: "check_circle" })}
                    size={24}
                    tintColor={colors.primary}
                  />
                  <View className="flex-1">
                    <Text className="font-semibold">Connected as {account.username}</Text>
                    <Text className="mt-1 text-sm text-muted-foreground">
                      Runs execute on your Kaggle account, with its quota and limits.
                    </Text>
                  </View>
                </View>
                {keyOnDevice === false ? (
                  <View className="mt-3">
                    <Text accessibilityRole="alert" className="text-sm leading-5 text-destructive">
                      The API key is no longer on this device. Connect again to start or check runs.
                    </Text>
                    <Button
                      variant="tinted"
                      className="mt-3"
                      onPress={() => {
                        // The account name is already known, so only the key has to be pasted again.
                        setUsername(account.username);
                        setKaggleAccount(null);
                      }}
                      disabled={busy}
                    >
                      Connect again
                    </Button>
                  </View>
                ) : null}
              </View>

              <Button
                className="mt-4 min-h-[52px]"
                onPress={() => router.push("/kaggle-run")}
                disabled={busy || keyOnDevice === false || !signedIn}
              >
                New notebook run
              </Button>
              <Button
                variant="tinted"
                className="mt-2 min-h-[48px]"
                onPress={() => router.push("/")}
                disabled={busy}
              >
                Ask EmptyFace in Chat
              </Button>
              <Text className="mt-2 px-1 text-[13px] leading-5 text-muted-foreground">
                In Chat, the assistant can write the notebook, start it, follow its log and save its
                output files for you.
              </Text>

              <View className="mt-6">
                <Text className="pb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Runs
                </Text>
                {runs.length === 0 ? (
                  <Text className="py-4 text-sm leading-5 text-muted-foreground">
                    No runs yet. Start one here, or ask the assistant in Chat: a run pushes a
                    notebook version to Kaggle, waits for it to execute, and keeps its logs and
                    output files here.
                  </Text>
                ) : (
                  <View className="rounded-card bg-card">
                    {runs.map((job, index) => (
                      <View key={job.jobId}>
                        {index > 0 ? <View className="mx-4 h-hairline bg-border" /> : null}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open run ${job.notebookRef} ${job.versionLabel}`}
                          className="flex-row items-center gap-3 px-4 py-3 active:bg-secondary"
                          onPress={() =>
                            router.push(`/kaggle-job?jobId=${encodeURIComponent(job.jobId)}`)
                          }
                        >
                          <View className="flex-1">
                            <Text className="font-medium" numberOfLines={1}>
                              {job.title || job.notebookRef}
                            </Text>
                            <Text className="mt-1 text-sm text-muted-foreground" numberOfLines={1}>
                              {job.notebookRef} {job.versionLabel} · {relativeTime(job.submittedAt)}
                            </Text>
                          </View>
                          <StatusPill status={job.status} />
                          <SymbolView
                            {...symbolProps("chevron.right")}
                            size={16}
                            tintColor={colors.mutedForeground}
                          />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
                {activeRuns > 0 ? (
                  <Text className="mt-2 text-sm text-muted-foreground">
                    {activeRuns === 1
                      ? "One run is still going."
                      : `${activeRuns} runs are still going.`}{" "}
                    EmptyFace checks Kaggle for you.
                  </Text>
                ) : null}
              </View>

              <View className="mt-8">
                {confirmDisconnect ? (
                  <View className="rounded-control bg-muted p-4">
                    <Text className="font-medium">Disconnect Kaggle?</Text>
                    <Text className="mt-1 text-sm leading-5 text-muted-foreground">
                      The API key is deleted from this device. Runs and saved files stay, but you
                      will need to connect again to start or check runs.
                    </Text>
                    <View className="mt-3 flex-row gap-2">
                      <Pressable
                        accessibilityRole="button"
                        className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary"
                        onPress={() => setConfirmDisconnect(false)}
                      >
                        <Text className="font-medium">Keep connected</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive"
                        onPress={disconnect}
                      >
                        <Text className="font-medium text-destructive-foreground">Disconnect</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[48px] items-center justify-center rounded-control active:bg-secondary"
                    onPress={() => setConfirmDisconnect(true)}
                  >
                    <Text className="font-medium text-destructive">Disconnect Kaggle</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : !signedIn ? (
            <View className="px-5">
              <Text className="text-[22px] font-semibold">
                Run notebooks on your own Kaggle account
              </Text>
              <Text className="mt-2 text-[15px] leading-5 text-muted-foreground">
                Start a notebook from your phone, follow it while Kaggle runs it, and keep the files
                it produces in Library.
              </Text>
              <SignInNotice
                className="mt-5"
                detail="EmptyFace passes your requests to Kaggle through your account, so sign in first. You’ll come straight back here to connect Kaggle."
              />
            </View>
          ) : (
            <View className="px-5">
              <Text className="text-[22px] font-semibold">
                Run notebooks on your own Kaggle account
              </Text>
              <Text className="mt-2 text-[15px] leading-5 text-muted-foreground">
                Kaggle does not offer app sign-in for this, so EmptyFace connects with an API token
                you create. Your key stays on this device, and every run uses your account's own GPU
                and CPU quota.
              </Text>

              <View className="mt-5 rounded-card bg-card p-4">
                <Step number={1} text="Open Kaggle settings and choose API." />
                <Step number={2} text="Tap Create New Token. Kaggle downloads kaggle.json." />
                <Step
                  number={3}
                  text="Paste the file's contents, or its username and key, below."
                />
                <Pressable
                  accessibilityRole="button"
                  className="mt-3 min-h-[44px] flex-row items-center justify-center gap-2 rounded-control bg-primary/15 active:bg-primary/20"
                  onPress={() => void WebBrowser.openBrowserAsync(KAGGLE_SETTINGS_URL)}
                >
                  <SymbolView
                    {...symbolProps("arrow.up.right.square", { android: "open_in_new" })}
                    size={18}
                    tintColor={colors.primary}
                  />
                  <Text className="font-semibold text-primary">Open Kaggle settings</Text>
                </Pressable>
              </View>

              <Text className="mb-2 mt-6 text-[15px] font-medium">Kaggle username</Text>
              <Input
                accessibilityLabel="Kaggle username"
                value={username}
                onChangeText={setUsername}
                placeholder="Username from kaggle.json"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
              />

              <Text className="mb-2 mt-5 text-[15px] font-medium">API key</Text>
              <Input
                accessibilityLabel="Kaggle API key"
                value={token}
                onChangeText={onTokenChange}
                placeholder="Paste kaggle.json or the key"
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                textContentType="password"
                returnKeyType="done"
              />

              {pastedAccount ? (
                <View className="mt-3 flex-row items-center gap-2">
                  <SymbolView
                    {...symbolProps("checkmark.circle.fill", { android: "check_circle" })}
                    size={18}
                    tintColor={colors.primary}
                  />
                  <Text className="flex-1 text-[14px] leading-5 text-foreground">
                    Found the key for {pastedAccount} in what you pasted.
                  </Text>
                </View>
              ) : null}

              <Text className="mt-3 text-[13px] leading-5 text-muted-foreground">
                {Platform.OS === "web"
                  ? "In this browser preview the key is kept in memory and is cleared when the page reloads."
                  : "The key is stored in this device's encrypted storage. It is sent to EmptyFace's server only when you ask it to talk to Kaggle, and is never saved there."}
              </Text>

              {error ? (
                <Text
                  accessibilityRole="alert"
                  className="mt-4 text-[14px] leading-5 text-destructive"
                >
                  {error}
                </Text>
              ) : null}

              <Button className="mt-5 min-h-[52px]" onPress={connect} disabled={!ready || busy}>
                {busy ? "Checking with Kaggle…" : "Verify & connect"}
              </Button>
            </View>
          )}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function Step({ number, text }: { number: number; text: string }) {
  return (
    <View className="flex-row gap-3 py-1">
      <View className="mt-0.5 h-[22px] w-[22px] items-center justify-center rounded-full bg-primary/15">
        <Text className="text-[12px] font-semibold text-primary">{number}</Text>
      </View>
      <Text className="flex-1 text-[14px] leading-5 text-foreground">{text}</Text>
    </View>
  );
}
