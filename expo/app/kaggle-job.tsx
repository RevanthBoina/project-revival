import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInNotice } from "@/components/kaggle/SignInNotice";
import { StatusPill } from "@/components/kaggle/StatusPill";
import { Preview } from "@/components/media/Preview";
import { TaskCard } from "@/components/kaggle/TaskCard";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useEmptyFaceState } from "@/lib/app-state";
import {
  describeKaggleFailure,
  fetchKaggleLogs,
  fetchKaggleOutputs,
  fetchKaggleStatus,
  stopKaggleRun,
} from "@/lib/kaggle-api";
import { readKaggleCredential, type KaggleCredential } from "@/lib/kaggle-credential";
import { ArtifactSaveError, openArtifact, saveArtifactFile } from "@/lib/kaggle-files";
import { isActiveStatus, makeArtifactId, relativeTime, statusLabel } from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const POLL_MS = 10_000;

/** One run: its state, its log, and the files it produced. */
export default function KaggleJobScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const toast = useToast();
  const params = useLocalSearchParams<{ jobId?: string }>();
  const jobId = typeof params.jobId === "string" ? params.jobId : "";
  const { ready, state, signedIn, applyKaggleStatus, updateKaggleJob, addKaggleArtifacts } =
    useEmptyFaceState();
  const job = state.kaggle.jobs.find((item) => item.jobId === jobId) ?? null;

  const [busy, setBusy] = useState<
    "refresh" | "logs" | "outputs" | "stop" | `save:${string}` | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [keyMissing, setKeyMissing] = useState(false);
  const missingKey = () => {
    setKeyMissing(true);
    setError("Your Kaggle API key is no longer on this device.");
  };

  const notebookRef = job?.notebookRef ?? "";
  const versionLabel = job?.versionLabel ?? "";
  const active = job ? isActiveStatus(job.status) : false;

  /**
   * Status, log and output list in one pass; each piece is stored as soon as it arrives. The three calls are made
   * side by side because Kaggle answers them independently: a key that may not read the live log still lists
   * files, and a refused status must not leave the screen empty. The first failure is reported, not thrown.
   */
  const refreshAll = useCallback(
    async (credential: KaggleCredential): Promise<{ failure: unknown | null }> => {
      if (!jobId || !notebookRef || !versionLabel) return { failure: null };
      const target = { notebookRef, versionLabel };
      const [status, logs, outputs] = await Promise.allSettled([
        fetchKaggleStatus(credential, target),
        fetchKaggleLogs(credential, target),
        fetchKaggleOutputs(credential, target),
      ]);
      if (status.status === "fulfilled") applyKaggleStatus(jobId, status.value);
      if (logs.status === "fulfilled" && logs.value.log) {
        updateKaggleJob(jobId, { log: logs.value.log, logFetchedAt: logs.value.fetchedAt });
      }
      if (outputs.status === "fulfilled") {
        updateKaggleJob(jobId, {
          outputs: outputs.value.files,
          outputsFetchedAt: outputs.value.fetchedAt,
        });
      }
      const failed = [status, logs, outputs].find((result) => result.status === "rejected");
      return { failure: failed && failed.status === "rejected" ? failed.reason : null };
    },
    [jobId, notebookRef, versionLabel, applyKaggleStatus, updateKaggleJob],
  );

  // While Kaggle is still working on the run, keep the screen current; polling only reads.
  useEffect(() => {
    if (!ready || !jobId || !active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const credential = await readKaggleCredential();
        if (cancelled || !credential) return;
        await refreshAll(credential);
      } catch {
        // A transient failure leaves the last known state on screen and tries again on the next tick.
      }
      if (!cancelled) timer = setTimeout(() => void tick(), POLL_MS);
    };
    timer = setTimeout(() => void tick(), 2_000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, jobId, active, refreshAll]);

  // A run that finished arrives with a stored status but no log yet; fill it in when the screen opens, and say
  // why if Kaggle would not hand it over, so an empty log is never a dead end.
  useEffect(() => {
    if (!ready || !job || active || job.log !== undefined) return;
    void (async () => {
      try {
        const credential = await readKaggleCredential();
        if (!credential) return;
        const { failure } = await refreshAll(credential);
        if (failure && job.log === undefined) setError(describeKaggleFailure(failure));
      } catch {
        // The screen still shows what it knows; Refresh retries.
      }
    })();
  }, [ready, job, active, refreshAll]);

  const withCredential = async (action: (credential: KaggleCredential) => Promise<void>) => {
    setError(null);
    setKeyMissing(false);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      await action(credential);
    } catch (issue) {
      setError(describeKaggleFailure(issue));
    }
  };

  const refresh = async () => {
    if (busy) return;
    setBusy("refresh");
    setNote(null);
    await withCredential(async (credential) => {
      const { failure } = await refreshAll(credential);
      if (failure) throw failure;
      setNote("Checked with Kaggle just now.");
    });
    setBusy(null);
  };

  const loadLogs = async () => {
    if (busy || !job) return;
    setBusy("logs");
    await withCredential(async (credential) => {
      const logs = await fetchKaggleLogs(credential, job);
      updateKaggleJob(job.jobId, { log: logs.log, logFetchedAt: logs.fetchedAt });
      if (logs.truncated) setNote("The log is long; the newest part is shown.");
    });
    setBusy(null);
  };

  const saveFile = async (name: string) => {
    if (busy || !job) return;
    setBusy(`save:${name}`);
    setError(null);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      // Kaggle's links expire quickly, so take a fresh one right before downloading.
      const fresh = await fetchKaggleOutputs(credential, job);
      updateKaggleJob(job.jobId, { outputs: fresh.files, outputsFetchedAt: fresh.fetchedAt });
      const file = fresh.files.find((item) => item.name === name);
      if (!file) {
        setError("Kaggle no longer lists that file for this run.");
        return;
      }
      const saved = await saveArtifactFile({
        url: file.url,
        fileName: file.name,
        folder: `${job.notebookRef}-${job.versionLabel}`,
      });
      // Recorded only after the bytes are on the device, so Library never lists a missing file.
      addKaggleArtifacts([
        {
          id: makeArtifactId(job.jobId, file.name),
          jobId: job.jobId,
          notebookRef: job.notebookRef,
          versionLabel: job.versionLabel,
          name: file.name,
          uri: saved.uri,
          bytes: saved.bytes,
          savedAt: Date.now(),
        },
      ]);
      toast.show({ message: `${file.name} saved to Library`, symbol: "checkmark.circle" });
    } catch (issue) {
      setError(issue instanceof ArtifactSaveError ? issue.message : describeKaggleFailure(issue));
    } finally {
      setBusy(null);
    }
  };

  const stopRun = async () => {
    if (busy || !job) return;
    setBusy("stop");
    setError(null);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      const result = await stopKaggleRun(credential, job);
      updateKaggleJob(job.jobId, { status: result.status, cancelMessage: result.message });
      setNote(result.message);
      setConfirmStop(false);
    } catch (issue) {
      setError(describeKaggleFailure(issue));
    } finally {
      setBusy(null);
    }
  };

  if (!ready) {
    return <View className="flex-1 bg-background" />;
  }

  if (!job) {
    return (
      <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
        <View className="flex-row items-center gap-2 px-3 pb-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Kaggle compute"
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={() => router.back()}
          >
            <SymbolView {...symbolProps("chevron.left")} size={22} tintColor={colors.foreground} />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">
            Run
          </Text>
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-center text-[15px] leading-5 text-muted-foreground">
            This run is not on this device. Its history may have been cleared, or it was started on
            another device.
          </Text>
          <Button variant="tinted" className="mt-4" onPress={() => router.replace("/kaggle")}>
            Open Kaggle compute
          </Button>
        </View>
      </View>
    );
  }

  const savedById = new Map(state.kaggle.artifacts.map((artifact) => [artifact.id, artifact]));
  const savedHere = state.kaggle.artifacts.some((artifact) => artifact.jobId === job.jobId);

  const openSaved = async (id: string) => {
    const artifact = savedById.get(id);
    if (!artifact) return;
    setError(null);
    try {
      await openArtifact(artifact.uri, artifact.name);
    } catch {
      setError(`${artifact.name} could not be opened on this device.`);
    }
  };
  const outputs = job.outputs ?? [];

  return (
    <View className="flex-1 bg-background">
      <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Kaggle compute"
          className="min-h-[44px] min-w-[44px] items-center justify-center"
          onPress={() => router.back()}
        >
          <SymbolView {...symbolProps("chevron.left")} size={22} tintColor={colors.foreground} />
        </Pressable>
        <Text
          accessibilityRole="header"
          className="flex-1 text-[22px] font-semibold"
          numberOfLines={1}
        >
          {job.title || job.notebookRef}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh from Kaggle"
          className="min-h-[44px] min-w-[44px] items-center justify-center"
          onPress={refresh}
        >
          <SymbolView {...symbolProps("arrow.clockwise")} size={20} tintColor={colors.primary} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 40 }}
      >
        <View className="rounded-card bg-card p-4">
          <View className="flex-row items-center gap-3">
            <StatusPill status={job.status} />
            <Text className="flex-1 text-sm text-muted-foreground" numberOfLines={1}>
              {job.versionLabel} · {statusLabel(job.status).label.toLowerCase()} · checked{" "}
              {relativeTime(job.lastCheckedAt)}
            </Text>
            {busy === "refresh" ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          <Text className="mt-3 font-medium" numberOfLines={1}>
            {job.notebookRef}
          </Text>
          <Text className="mt-1 text-sm text-muted-foreground">
            Submitted {relativeTime(job.submittedAt)}
            {job.completedAt ? ` · finished ${relativeTime(job.completedAt)}` : ""}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="mt-3 min-h-[44px] flex-row items-center gap-2 self-start rounded-control bg-primary/15 px-3 active:bg-primary/20"
            onPress={() => void WebBrowser.openBrowserAsync(job.notebookUrl)}
          >
            <SymbolView
              {...symbolProps("arrow.up.right.square", { android: "open_in_new" })}
              size={16}
              tintColor={colors.primary}
            />
            <Text className="text-sm font-semibold text-primary">Open on Kaggle</Text>
          </Pressable>
        </View>

        <TaskCard job={job} />

        {!signedIn ? (
          <SignInNotice
            className="mt-4"
            detail="You’re signed out of EmptyFace. Sign in to check this run, load its log and save its files."
          />
        ) : null}

        {job.failureMessage ? (
          <View className="mt-4 rounded-card bg-destructive/10 p-4">
            <Text className="font-medium text-destructive">Kaggle reported a failure</Text>
            <Text className="mt-1 text-[14px] leading-5 text-destructive">
              {job.failureMessage}
            </Text>
          </View>
        ) : null}

        {active ? (
          <View className="mt-4">
            {confirmStop ? (
              <View className="rounded-control bg-muted p-4">
                <Text className="font-medium">Stop this run?</Text>
                <Text className="mt-1 text-sm leading-5 text-muted-foreground">
                  {job.sessionId
                    ? "Kaggle stops the session it is running now."
                    : "Kaggle stops a session only by the id it gives a live run. EmptyFace will look for one; if Kaggle has none, the notebook page is the way to stop it."}
                </Text>
                <View className="mt-3 flex-row gap-2">
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary"
                    onPress={() => setConfirmStop(false)}
                  >
                    <Text className="font-medium">Keep running</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive"
                    onPress={stopRun}
                  >
                    <Text className="font-medium text-destructive-foreground">Stop run</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                className="min-h-[44px] items-center justify-center rounded-control active:bg-secondary"
                onPress={() => setConfirmStop(true)}
              >
                <Text className="font-medium text-destructive">Stop run</Text>
              </Pressable>
            )}
            {job.cancelMessage ? (
              <Text className="mt-2 text-sm text-muted-foreground">{job.cancelMessage}</Text>
            ) : null}
          </View>
        ) : null}

        {!active ? (
          <Button
            variant="tinted"
            className="mt-4 min-h-[52px]"
            onPress={() => router.push(`/kaggle-run?from=${encodeURIComponent(job.jobId)}`)}
          >
            {job.status === "error" ? "Edit and run again" : "Run a new version"}
          </Button>
        ) : null}

        <SavedResult jobId={job.jobId} />

        <View className="mt-6">
          <View className="flex-row items-center justify-between pb-2">
            <Text className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              Logs
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load logs"
              className="min-h-[44px] min-w-[44px] items-end justify-center px-2"
              onPress={loadLogs}
            >
              <Text className="text-sm font-medium text-primary">
                {busy === "logs" ? "Loading…" : job.log ? "Reload" : "Load logs"}
              </Text>
            </Pressable>
          </View>
          {job.log ? (
            <View className="rounded-card bg-muted p-3">
              <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled>
                <Text className="font-mono text-[12px] leading-5 text-foreground">{job.log}</Text>
              </ScrollView>
              <Text className="mt-2 text-[12px] text-muted-foreground">
                Fetched {job.logFetchedAt ? relativeTime(job.logFetchedAt) : "earlier"}
              </Text>
            </View>
          ) : (
            <Text className="text-sm leading-5 text-muted-foreground">
              {active
                ? "Kaggle starts writing the log once the run is assigned to a machine."
                : "Load the log to see how the run went."}
            </Text>
          )}
        </View>

        <View className="mt-6">
          <View className="flex-row items-center justify-between pb-2">
            <Text className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              Output files
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh output files"
              className="min-h-[44px] min-w-[44px] items-end justify-center px-2"
              onPress={refresh}
            >
              <Text className="text-sm font-medium text-primary">Refresh</Text>
            </Pressable>
          </View>
          {outputs.length === 0 ? (
            <Text className="text-sm leading-5 text-muted-foreground">
              {active
                ? "Files appear here once the run finishes."
                : "Kaggle is not listing any files for this run yet."}
            </Text>
          ) : (
            <View className="rounded-card bg-card">
              {outputs.map((file, index) => {
                const artifactId = makeArtifactId(job.jobId, file.name);
                const saved = savedById.has(artifactId);
                const saving = busy === `save:${file.name}`;
                return (
                  <View key={file.name}>
                    {index > 0 ? <View className="mx-4 h-hairline bg-border" /> : null}
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Preview name={file.name} uri={file.url} size={40} />
                      <Text className="flex-1 text-[14px] text-foreground" numberOfLines={1}>
                        {file.name}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          saved ? `Open ${file.name}` : `Save ${file.name} to Library`
                        }
                        className={`min-h-[44px] min-w-[72px] items-center justify-center rounded-control px-3 ${saved ? "bg-secondary active:opacity-70" : "bg-primary/15 active:bg-primary/20"}`}
                        onPress={() =>
                          saved ? void openSaved(artifactId) : void saveFile(file.name)
                        }
                      >
                        <Text
                          className={`text-[13px] font-semibold ${saved ? "text-foreground" : "text-primary"}`}
                        >
                          {saved ? "Open" : saving ? "Saving…" : "Save"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
          <Text className="mt-3 text-[13px] leading-5 text-muted-foreground">
            Files download straight from Kaggle to this device. A file is added to Library only
            after it is written and checked.
          </Text>
          {savedHere ? (
            <Button variant="ghost" className="mt-2" onPress={() => router.navigate("/library")}>
              View saved files in Library
            </Button>
          ) : null}
        </View>

        {note ? <Text className="mt-4 text-sm text-muted-foreground">{note}</Text> : null}
        {error ? (
          <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">
            {error}
          </Text>
        ) : null}
        {keyMissing ? (
          <Button variant="tinted" className="mt-3" onPress={() => router.navigate("/kaggle")}>
            Reconnect Kaggle
          </Button>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** The picture or clip this run saved, shown at the size the screen allows. */
function SavedResult({ jobId }: { jobId: string }) {
  const { state } = useEmptyFaceState();
  const saved = state.kaggle.artifacts
    .filter((artifact) => artifact.jobId === jobId && artifact.uri)
    .sort((a, b) => b.savedAt - a.savedAt);
  const image = saved.find((artifact) => /\.(png|jpe?g|webp|gif)$/i.test(artifact.name));
  if (!image) return null;

  return (
    <View className="mt-4 overflow-hidden rounded-card bg-card">
      <Preview name={image.name} uri={image.uri} size={220} fill />
      <Text className="px-4 py-2 text-[13px] text-muted-foreground" numberOfLines={1}>
        {image.name} · saved to Library
      </Text>
    </View>
  );
}
