import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { describeKaggleFailure, submitKaggleRun } from "@/lib/kaggle-api";
import { readKaggleCredential } from "@/lib/kaggle-credential";
import {
  makeIdempotencyKey,
  normalizeNotebookRef,
  notebookTemplate,
  slugForTitle,
  type KaggleAccelerator,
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
  const { state, saveKaggleJob } = useEmptyFaceState();
  const account = state.kaggle.account;

  const [title, setTitle] = useState("EmptyFace run");
  const [slug, setSlug] = useState("");
  const [code, setCode] = useState(() => notebookTemplate("", "python"));
  const [language, setLanguage] = useState<"python" | "r">("python");
  const [accelerator, setAccelerator] = useState<KaggleAccelerator>("cpu");
  const [internet, setInternet] = useState(true);
  const [minutes, setMinutes] = useState("20");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt: a retry after a lost answer returns the same run instead of queueing a second one.
  const idempotencyKey = useRef(makeIdempotencyKey());
  // The starting template mentions the notebook reference; fill it in once the slug settles.
  const templateFilled = useRef(false);

  const derivedSlug = useMemo(() => slugForTitle(title), [title]);
  const notebookRef = useMemo(() => {
    if (!account) return null;
    return normalizeNotebookRef(`${account.username}/${slug.trim() || derivedSlug}`);
  }, [account, derivedSlug, slug]);

  useEffect(() => {
    if (templateFilled.current || !notebookRef) return;
    templateFilled.current = true;
    setCode((current) =>
      current === notebookTemplate("", "python")
        ? notebookTemplate(notebookRef, "python")
        : current,
    );
  }, [notebookRef]);

  const applyTemplate = (nextLanguage: "python" | "r") => {
    setLanguage(nextLanguage);
    setCode(notebookTemplate(notebookRef ?? "", nextLanguage));
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    if (!account || !notebookRef) {
      setError("Connect Kaggle in Profile first.");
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
    const seconds = Math.round(Number(minutes) * 60);
    if (!Number.isFinite(seconds) || seconds < 60) {
      setError("Set a time limit of at least one minute.");
      return;
    }

    setBusy(true);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        setError("The Kaggle API key is not on this device. Connect again in Profile.");
        return;
      }
      const result = await submitKaggleRun(
        credential,
        {
          notebookRef,
          title: title.trim(),
          code,
          language,
          kernelType: "script",
          accelerator,
          internet,
          sessionTimeoutSeconds: Math.min(32_400, Math.max(60, seconds)),
          datasetSources: [],
        },
        idempotencyKey.current,
      );
      idempotencyKey.current = makeIdempotencyKey();
      saveKaggleJob({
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
      });
      router.replace(`/kaggle-job?jobId=${encodeURIComponent(result.jobId)}`);
    } catch (issue) {
      setError(describeKaggleFailure(issue));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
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
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">
            New notebook run
          </Text>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}
        >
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
          {accelerator !== "cpu" ? (
            <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
              {ACCELERATORS.find((option) => option.value === accelerator)?.detail}. Runs only start
              when your account has quota left for the week.
            </Text>
          ) : null}

          <View className="mt-5 flex-row items-center gap-3 rounded-control bg-card p-4">
            <View className="flex-1">
              <Text className="font-medium">Internet access</Text>
              <Text className="mt-1 text-[13px] leading-5 text-muted-foreground">
                Kaggle requires phone verification for internet-enabled runs.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Internet access"
              value={internet}
              onValueChange={setInternet}
              trackColor={{ true: colors.primary, false: colors.secondary }}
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

          <View className="mb-2 mt-5 flex-row items-center justify-between">
            <Text className="text-[15px] font-medium">Code</Text>
            <View className="flex-row gap-2">
              {(["python", "r"] as const).map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={`Use the ${option === "python" ? "Python" : "R"} template`}
                  className={`min-h-[36px] items-center justify-center rounded-control px-3 ${language === option ? "bg-secondary" : "bg-transparent"}`}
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

          {error ? (
            <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">
              {error}
            </Text>
          ) : null}

          <Button className="mt-5" onPress={submit} disabled={busy || !account}>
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
