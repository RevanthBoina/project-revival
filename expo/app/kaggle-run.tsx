import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInNotice } from "@/components/kaggle/SignInNotice";
import { Toggle } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { describeKaggleFailure, submitKaggleRun } from "@/lib/kaggle-api";
import { readKaggleCredential } from "@/lib/kaggle-credential";
import {
  MAX_DATASET_SOURCES,
  isActiveStatus,
  makeIdempotencyKey,
  normalizeDatasetRef,
  normalizeNotebookRef,
  notebookTemplate,
  slugForTitle,
  type KaggleAccelerator,
  type KaggleRunConfig,
} from "@/lib/kaggle";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

/** Matches the limit the server and Kaggle enforce on notebook source. */
const MAX_NOTEBOOK_CHARS = 200_000;

const ACCELERATORS: { label: string; value: KaggleAccelerator; detail: string }[] = [
  { label: "CPU", value: "cpu", detail: "Kaggle CPU session" },
  { label: "GPU", value: "gpu", detail: "Nvidia T4, from your GPU quota" },
  { label: "TPU", value: "tpu", detail: "TPU VM, from your TPU quota" },
];

/** Submits one notebook version to the connected account. */
export default function KaggleRunScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ from?: string }>();
  const fromJobId = typeof params.from === "string" ? params.from : "";
  const { ready, state, signedIn, saveKaggleJob } = useEmptyFaceState();
  const account = state.kaggle.account;

  const [title, setTitle] = useState("EmptyFace run");
  const [slug, setSlug] = useState("");
  const [code, setCode] = useState(() => notebookTemplate("", "python"));
  const [language, setLanguage] = useState<"python" | "r">("python");
  const [accelerator, setAccelerator] = useState<KaggleAccelerator>("cpu");
  const [internet, setInternet] = useState(true);
  const [minutes, setMinutes] = useState("20");
  const [datasets, setDatasets] = useState<string[]>([]);
  const [datasetDraft, setDatasetDraft] = useState("");
  const [datasetIssue, setDatasetIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyMissing, setKeyMissing] = useState(false);
  // One key per attempt: a retry after a lost answer returns the same run instead of queueing a second one.
  const idempotencyKey = useRef(makeIdempotencyKey());
  // The starting template mentions the notebook reference; fill it in once the slug settles.
  const templateFilled = useRef(false);
  const seeded = useRef(false);

  // Start from the run this continues, or from the last one submitted, never from a blank form.
  useEffect(() => {
    if (!ready || seeded.current) return;
    seeded.current = true;
    const source = fromJobId
      ? (state.kaggle.jobs.find((job) => job.jobId === fromJobId) ?? null)
      : null;
    const last = state.kaggle.lastRun;
    const base = source ? (last && last.notebookRef === source.notebookRef ? last : null) : last;
    if (source) {
      if (source.title) setTitle(source.title);
      setSlug(source.notebookRef.split("/")[1] ?? "");
    }
    if (base) {
      setTitle(base.title);
      setSlug(base.notebookRef.split("/")[1] ?? "");
      setCode(base.code);
      setLanguage(base.language);
      setAccelerator(base.accelerator);
      setInternet(base.internet);
      setMinutes(String(Math.max(1, Math.round(base.sessionTimeoutSeconds / 60))));
      setDatasets(base.datasetSources.slice(0, MAX_DATASET_SOURCES));
      templateFilled.current = true;
    }
  }, [ready, fromJobId, state.kaggle.jobs, state.kaggle.lastRun]);

  const derivedSlug = useMemo(() => slugForTitle(title), [title]);
  const notebookRef = useMemo(() => {
    if (!account) return null;
    return normalizeNotebookRef(`${account.username}/${slug.trim() || derivedSlug}`);
  }, [account, derivedSlug, slug]);

  useEffect(() => {
    if (!ready || templateFilled.current || !notebookRef) return;
    templateFilled.current = true;
    setCode((current) =>
      current === notebookTemplate("", "python")
        ? notebookTemplate(notebookRef, "python")
        : current,
    );
  }, [ready, notebookRef]);

  // A notebook runs one version at a time; the run already going is one tap away instead of an error.
  const runInProgress = notebookRef
    ? (state.kaggle.jobs.find(
        (job) => job.notebookRef === notebookRef && isActiveStatus(job.status),
      ) ?? null)
    : null;

  const applyTemplate = (nextLanguage: "python" | "r") => {
    setLanguage(nextLanguage);
    setCode(notebookTemplate(notebookRef ?? "", nextLanguage));
  };

  const addDataset = () => {
    setDatasetIssue(null);
    const ref = normalizeDatasetRef(datasetDraft);
    if (!ref) {
      setDatasetIssue("Use owner/dataset-name, or paste the dataset’s link from Kaggle.");
      return;
    }
    if (datasets.includes(ref)) {
      setDatasetDraft("");
      return;
    }
    if (datasets.length >= MAX_DATASET_SOURCES) {
      setDatasetIssue(`A run can use up to ${MAX_DATASET_SOURCES} datasets.`);
      return;
    }
    setDatasets([...datasets, ref]);
    setDatasetDraft("");
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    setKeyMissing(false);
    if (!account || !notebookRef) {
      setError("Connect Kaggle first.");
      setKeyMissing(true);
      return;
    }
    if (title.trim().length < 5) {
      setError("Kaggle requires a title of at least five characters.");
      return;
    }
    if (!code.trim()) {
      setError("Add the notebook code to run.");
      return;
    }
    if (code.length > MAX_NOTEBOOK_CHARS) {
      setError("The notebook code is longer than Kaggle accepts (200,000 characters).");
      return;
    }
    const seconds = Math.round(Number(minutes.trim().replace(",", ".")) * 60);
    if (!Number.isFinite(seconds) || seconds < 60) {
      setError("Set a time limit of at least one minute.");
      return;
    }

    setBusy(true);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        setError("Your Kaggle API key is no longer on this device.");
        setKeyMissing(true);
        return;
      }
      const run: KaggleRunConfig = {
        notebookRef,
        title: title.trim(),
        code,
        language,
        kernelType: "script",
        accelerator,
        internet,
        sessionTimeoutSeconds: Math.min(32_400, Math.max(60, seconds)),
        datasetSources: datasets,
      };
      const result = await submitKaggleRun(credential, run, idempotencyKey.current);
      idempotencyKey.current = makeIdempotencyKey();
      saveKaggleJob(
        {
          jobId: result.jobId,
          username: result.username,
          notebookRef: result.notebookRef,
          notebookUrl: result.notebookUrl,
          title: result.title,
          versionLabel: result.versionLabel,
          versionNumber: result.versionNumber,
          status: result.status,
          failureMessage: result.failureMessage,
          submittedAt: result.submittedAt,
          completedAt: result.completedAt,
          sessionId: result.sessionId,
          lastCheckedAt: Date.now(),
        },
        run,
      );
      router.replace(`/kaggle-job?jobId=${encodeURIComponent(result.jobId)}`);
    } catch (issue) {
      setError(describeKaggleFailure(issue));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      className="bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 bg-background">
        <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={() => router.back()}
          >
            <SymbolView {...symbolProps("chevron.left")} size={22} tintColor={colors.foreground} />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">
            {fromJobId ? "New version" : "New notebook run"}
          </Text>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}
        >
          <Pressable
            accessibilityRole="button"
            className="mb-5 min-h-[44px] flex-row items-center gap-2 self-start rounded-control bg-primary/15 px-3 active:bg-primary/20"
            onPress={() => router.push("/kaggle-preset")}
          >
            <SymbolView
              {...symbolProps("sparkles", { android: "auto_awesome" })}
              size={15}
              tintColor={colors.primary}
            />
            <Text className="text-[14px] font-semibold text-primary">
              Start from a preset instead
            </Text>
          </Pressable>

          {!signedIn ? (
            <SignInNotice
              className="mb-5"
              detail="You’re signed out of EmptyFace. Sign in to submit this run; what you’ve entered here stays as it is."
            />
          ) : null}

          <Text className="mb-2 text-[15px] font-medium">Title</Text>
          <Input
            accessibilityLabel="Notebook title"
            value={title}
            onChangeText={setTitle}
            placeholder="EmptyFace run"
            autoCapitalize="sentences"
          />
          <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
            Kaggle names the notebook from its title. Keep the title to push another version of the
            same notebook.
          </Text>

          <Text className="mb-2 mt-5 text-[15px] font-medium">Notebook</Text>
          <Input
            accessibilityLabel="Notebook slug"
            value={slug}
            onChangeText={setSlug}
            placeholder={derivedSlug}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
            {notebookRef
              ? `Runs at kaggle.com/code/${notebookRef}`
              : "Connect Kaggle to see where this will run."}
          </Text>

          <Text className="mb-2 mt-5 text-[15px] font-medium">Accelerator</Text>
          <View className="flex-row gap-2">
            {ACCELERATORS.map((option) => {
              const selected = accelerator === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${option.label}: ${option.detail}`}
                  className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${selected ? "bg-primary" : "bg-secondary active:opacity-70"}`}
                  onPress={() => setAccelerator(option.value)}
                >
                  <Text
                    className={`text-sm font-medium ${selected ? "text-primary-foreground" : "text-foreground"}`}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
            One accelerator per run — a GPU or a TPU, never both.
            {accelerator !== "cpu"
              ? ` ${ACCELERATORS.find((option) => option.value === accelerator)?.detail}; runs start only while your weekly quota lasts.`
              : ""}
          </Text>

          <View className="mt-5 rounded-control bg-card p-4">
            <Toggle
              label="Internet access"
              detail="Kaggle requires phone verification for internet-enabled runs."
              value={internet}
              onChange={setInternet}
            />
          </View>

          <Text className="mb-2 mt-5 text-[15px] font-medium">Time limit (minutes)</Text>
          <Input
            accessibilityLabel="Time limit in minutes"
            value={minutes}
            onChangeText={setMinutes}
            keyboardType="number-pad"
            placeholder="20"
          />

          <Text className="mb-2 mt-5 text-[15px] font-medium">Datasets (optional)</Text>
          {datasets.length > 0 ? (
            <View className="mb-2 rounded-card bg-card">
              {datasets.map((ref, index) => (
                <View key={ref}>
                  {index > 0 ? <View className="ml-4 h-hairline bg-border" /> : null}
                  <View className="min-h-[48px] flex-row items-center pl-4">
                    <Text className="flex-1 text-[15px] text-foreground">{ref}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove dataset ${ref}`}
                      className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-60"
                      onPress={() => setDatasets(datasets.filter((item) => item !== ref))}
                    >
                      <SymbolView
                        {...symbolProps("xmark")}
                        size={16}
                        tintColor={colors.mutedForeground}
                      />
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          <View className="flex-row items-center gap-2">
            <Input
              accessibilityLabel="Dataset to attach"
              className="flex-1"
              value={datasetDraft}
              onChangeText={(text) => {
                setDatasetDraft(text);
                setDatasetIssue(null);
              }}
              placeholder="owner/dataset-name"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={addDataset}
            />
            <Button variant="tinted" onPress={addDataset} disabled={!datasetDraft.trim()}>
              Add
            </Button>
          </View>
          <Text
            accessibilityRole={datasetIssue ? "alert" : undefined}
            className={`mt-2 text-[13px] leading-5 ${datasetIssue ? "text-destructive" : "text-muted-foreground"}`}
          >
            {datasetIssue ??
              "Attached datasets appear in the run under /kaggle/input. Datasets are read-only here: EmptyFace attaches the ones you already have and never creates, edits or deletes them."}
          </Text>

          <View className="mb-2 mt-5 flex-row items-center justify-between">
            <Text className="text-[15px] font-medium">Code</Text>
            <View className="flex-row gap-2">
              {(["python", "r"] as const).map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={`Use the ${option === "python" ? "Python" : "R"} template`}
                  className={`min-h-[44px] items-center justify-center rounded-control px-3 active:opacity-70 ${language === option ? "bg-secondary" : "bg-transparent"}`}
                  onPress={() => applyTemplate(option)}
                >
                  <Text
                    className={`text-[13px] font-medium ${language === option ? "text-foreground" : "text-muted-foreground"}`}
                  >
                    {option === "python" ? "Python template" : "R template"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Input
            accessibilityLabel="Notebook code"
            value={code}
            onChangeText={setCode}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            className="min-h-[220px] font-mono text-[13px] leading-5"
          />
          <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
            The template writes two files to the run's output, so the first run has something to
            save in Library. Anything you write to the working directory is kept as output.
          </Text>

          {runInProgress ? (
            <View className="mt-5 rounded-card bg-card p-4">
              <Text className="font-medium">This notebook is already running</Text>
              <Text className="mt-1 text-[14px] leading-5 text-muted-foreground">
                Kaggle runs one version of a notebook at a time. Follow {runInProgress.versionLabel}{" "}
                until it finishes, or change the notebook name above to start a separate one.
              </Text>
              <Button
                variant="tinted"
                className="mt-3"
                onPress={() =>
                  router.replace(`/kaggle-job?jobId=${encodeURIComponent(runInProgress.jobId)}`)
                }
              >
                Open the run in progress
              </Button>
            </View>
          ) : null}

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

          <Button
            className="mt-5 min-h-[52px]"
            onPress={submit}
            disabled={busy || !account || !signedIn || runInProgress !== null}
          >
            {busy ? "Submitting to Kaggle…" : "Submit run"}
          </Button>
          <Text className="mt-3 text-[13px] leading-5 text-muted-foreground">
            Submitting pushes a new version to your account and queues it. EmptyFace cannot start it
            sooner or hold a place in Kaggle's queue.
          </Text>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
