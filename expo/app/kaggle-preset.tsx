import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInNotice } from "@/components/kaggle/SignInNotice";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { describeKaggleFailure, submitKaggleRun } from "@/lib/kaggle-api";
import { readKaggleCredential } from "@/lib/kaggle-credential";
import { makeIdempotencyKey, slugForTitle, type KaggleRunConfig } from "@/lib/kaggle";
import {
  ASPECT_RATIOS,
  buildManifest,
  imageParams,
  videoParams,
  type AspectRatio,
} from "@/lib/tasks/manifest";
import { presetNotebook } from "@/lib/tasks/runner";
import { describeModel, findModel, MODEL_PRESETS } from "@/lib/models/registry";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const COUNTS = [1, 2, 3, 4];
const SECONDS = [2, 3, 4, 5];

/** Starts one curated preset on the connected account. The raw notebook editor stays a step away. */
export default function KagglePresetScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ preset?: string }>();
  const { ready, state, signedIn, saveKaggleJob } = useEmptyFaceState();
  const account = state.kaggle.account;

  const [presetId, setPresetId] = useState(
    () =>
      findModel(typeof params.preset === "string" ? params.preset : null)?.id ??
      MODEL_PRESETS[0]!.id,
  );
  const preset = findModel(presetId) ?? MODEL_PRESETS[0]!;
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState<AspectRatio>(preset.taskType === "image" ? "1:1" : "16:9");
  const [count, setCount] = useState(1);
  const [seconds, setSeconds] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(makeIdempotencyKey());

  const manifest = useMemo(
    () =>
      buildManifest({
        task: preset.taskType,
        preset: preset.id,
        repository: preset.repository,
        prompt,
        params:
          preset.taskType === "image" ? imageParams(count, aspect) : videoParams(seconds, aspect),
      }),
    [preset, prompt, count, seconds, aspect],
  );

  const choosePreset = (id: string) => {
    const next = findModel(id);
    if (!next) return;
    setPresetId(next.id);
    setAspect(next.taskType === "image" ? "1:1" : "16:9");
  };

  const submit = async () => {
    if (busy || !manifest) return;
    setError(null);
    if (!account) {
      setError("Connect Kaggle first.");
      return;
    }
    setBusy(true);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        setError("Your Kaggle API key is no longer on this device.");
        return;
      }
      const minutes = preset.taskType === "image" ? 30 : 60;
      const run: KaggleRunConfig = {
        notebookRef: `${account.username}/${slugForTitle(
          `${preset.id}-${Date.now().toString(36)}`,
        )}`,
        title: `${preset.label} · ${prompt}`.trim().slice(0, 100),
        code: presetNotebook(manifest),
        language: "python",
        kernelType: "script",
        accelerator: preset.accelerator,
        internet: true,
        sessionTimeoutSeconds: minutes * 60,
        datasetSources: [],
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
          task: { kind: preset.taskType, preset: preset.id, prompt: manifest.prompt },
        },
        run,
      );
      router.replace(`/kaggle-job?jobId=${encodeURIComponent(result.jobId)}`);
    } catch (thrown) {
      setError(describeKaggleFailure(thrown));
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
            Start a task
          </Text>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}
        >
          {!signedIn ? (
            <SignInNotice
              className="mb-5"
              detail="You’re signed out of EmptyFace. Sign in to start this run; what you’ve entered here stays as it is."
            />
          ) : null}

          <Text className="mb-2 text-[15px] font-medium">Model</Text>
          <View className="gap-2">
            {MODEL_PRESETS.map((option) => {
              const selected = option.id === preset.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${option.label}, ${option.taskType}, ${option.status}`}
                  className={`min-h-[64px] flex-row items-center gap-3 rounded-card px-3 py-2 ${
                    selected ? "bg-primary/15" : "bg-card active:bg-secondary"
                  }`}
                  onPress={() => choosePreset(option.id)}
                >
                  <SymbolView
                    {...symbolProps(option.taskType === "image" ? "photo" : "film", {
                      android: option.taskType === "image" ? "image" : "movie",
                    })}
                    size={20}
                    tintColor={selected ? colors.primary : colors.mutedForeground}
                  />
                  <View className="flex-1">
                    <Text className="font-medium">{option.label}</Text>
                    <Text className="mt-0.5 text-[13px] text-muted-foreground">
                      {describeModel(option)} · {option.status}
                    </Text>
                  </View>
                  {selected ? (
                    <SymbolView
                      {...symbolProps("checkmark", { android: "check" })}
                      size={16}
                      tintColor={colors.primary}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <Text className="mb-2 mt-6 text-[15px] font-medium">
            {preset.taskType === "image" ? "What should it show?" : "What should happen?"}
          </Text>
          <TextInput
            accessibilityLabel="Prompt"
            className="min-h-[88px] rounded-card bg-card px-3 py-2.5 text-[16px] text-foreground"
            placeholder={
              preset.taskType === "image"
                ? "A neon rooftop at night, rain on the glass"
                : "Waves breaking at dusk, slow camera push"
            }
            placeholderTextColor={colors.mutedForeground}
            value={prompt}
            onChangeText={setPrompt}
            multiline
            textAlignVertical="top"
            maxLength={2000}
          />

          <Text className="mb-2 mt-6 text-[15px] font-medium">Frame</Text>
          <View className="flex-row gap-2">
            {ASPECT_RATIOS.map((ratio) => {
              const selected = ratio === aspect;
              return (
                <Pressable
                  key={ratio}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${
                    selected ? "bg-primary" : "bg-secondary active:opacity-70"
                  }`}
                  onPress={() => setAspect(ratio)}
                >
                  <Text
                    className={`text-sm font-medium ${
                      selected ? "text-primary-foreground" : "text-foreground"
                    }`}
                  >
                    {ratio}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text className="mb-2 mt-6 text-[15px] font-medium">
            {preset.taskType === "image" ? "Images" : "Length"}
          </Text>
          <View className="flex-row gap-2">
            {(preset.taskType === "image" ? COUNTS : SECONDS).map((value) => {
              const selected = preset.taskType === "image" ? value === count : value === seconds;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${
                    selected ? "bg-primary" : "bg-secondary active:opacity-70"
                  }`}
                  onPress={() =>
                    preset.taskType === "image" ? setCount(value) : setSeconds(value)
                  }
                >
                  <Text
                    className={`text-sm font-medium ${
                      selected ? "text-primary-foreground" : "text-foreground"
                    }`}
                  >
                    {preset.taskType === "image" ? value : `${value}s`}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text className="mt-4 text-[13px] leading-5 text-muted-foreground">
            {preset.label} is {preset.status}: no run of it has been checked end to end from this
            app yet.
            {preset.taskType === "image" ? ` ${count} image(s)` : ` ${seconds} seconds`} on one{" "}
            {preset.accelerator.toUpperCase()}, from your own Kaggle quota.
          </Text>

          {error ? (
            <Text accessibilityRole="alert" className="mt-4 text-sm text-destructive">
              {error}
            </Text>
          ) : null}

          <Button
            className="mt-6"
            onPress={() => void submit()}
            disabled={!ready || !account || !manifest || busy}
          >
            {busy ? "Starting…" : account ? "Start on Kaggle" : "Connect Kaggle first"}
          </Button>

          <Pressable
            accessibilityRole="button"
            className="mt-4 min-h-[44px] flex-row items-center justify-center gap-2"
            onPress={() => router.push("/kaggle-run")}
          >
            <Text className="text-[15px] font-medium text-primary">
              Advanced: write the notebook code
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
