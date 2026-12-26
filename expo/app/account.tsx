import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { SvgXml } from "react-native-svg";

import { Text } from "@/components/ui/Text";
import { lovable, NativeSignInError } from "@/integrations/lovable";
import { deleteAccount } from "@/lib/api.gen";
import { useEmptyFaceState, type SyncStatus } from "@/lib/app-state";
import { getAccessToken, signIn, signOut, signUp } from "@/lib/supabase-auth";
import { useAppColorScheme, useThemeColors } from "@/lib/theme";

const GOOGLE_G = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>`;

const syncLabels: Record<SyncStatus, string> = {
  off: "Sync is off.",
  unavailable: "Sync isn’t available in this preview.",
  syncing: "Syncing your chats…",
  synced: "Your chats are up to date.",
  failed: "Your chats couldn’t sync. Check your connection and try again.",
};

export default function AccountScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { signedIn, accountEmail, syncStatus, syncNow } = useEmptyFaceState();
  const params = useLocalSearchParams<{ then?: string }>();
  const wasSignedIn = useRef(signedIn);

  // Opened from a screen that needs an account: once sign-in lands, go straight back to it.
  useEffect(() => {
    const justSignedIn = signedIn && !wasSignedIn.current;
    wasSignedIn.current = signedIn;
    if (justSignedIn && params.then === "back" && router.canGoBack()) router.back();
  }, [signedIn, params.then]);

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View className="flex-1 bg-background">
        <View style={{ paddingTop: insets.top }} className="flex-row items-center gap-2 px-3 pb-3">
          <Pressable accessibilityRole="button" accessibilityLabel="Back to settings" className="min-h-[44px] min-w-[44px] items-center justify-center" onPress={() => router.back()}>
            <SymbolView name={{ ios: "chevron.left", android: "arrow_back", web: "arrow_back" }} size={22} tintColor={colors.foreground} />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-[22px] font-semibold">Account</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 28 }}>
          {signedIn ? (
            <SignedIn email={accountEmail} syncStatus={syncStatus} onRetry={syncNow} />
          ) : (
            <SignInForm />
          )}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function SignInForm() {
  const colors = useThemeColors();
  const dark = useAppColorScheme() === "dark";
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    const address = email.trim();
    if (!address.includes("@")) {
      setError("Enter your email address.");
      return;
    }
    if (password.length < 6) {
      setError("Enter a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signIn") {
        await signIn(address, password);
      } else {
        await signUp(address, password);
        if (!(await getAccessToken())) {
          setNotice("Check your email and open the confirmation link, then sign in here.");
          setMode("signIn");
          setPassword("");
        }
      }
    } catch {
      setError(
        mode === "signIn"
          ? "Sign-in didn’t work. Check your email and password, and confirm your email if you just signed up."
          : "The account couldn’t be created. Try another email or a stronger password.",
      );
    } finally {
      setBusy(false);
    }
  };

  const continueWithGoogle = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await lovable.auth.signInWithOAuth("google");
      if (result.error && !(result.error instanceof NativeSignInError && result.error.code === "cancelled")) {
        setError("Google sign-in didn’t finish. Try again.");
      }
    } catch {
      setError("Google sign-in didn’t finish. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Text className="mb-2 text-[22px] font-semibold">Sync your chats</Text>
      <Text className="mb-6 text-[15px] leading-5 text-muted-foreground">
        Sign in to keep your conversations in your account and see them on your other devices. Chats already on this device are added to your account.
      </Text>

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        className="min-h-[48px] flex-row items-center justify-center rounded-control border active:opacity-70 disabled:opacity-50"
        // Google's light and dark button themes.
        style={{
          backgroundColor: dark ? "#131314" : "#FFFFFF",
          borderColor: dark ? "#8E918F" : "#747775",
          paddingHorizontal: Platform.OS === "ios" ? 16 : 12,
          gap: Platform.OS === "ios" ? 12 : 10,
        }}
        onPress={continueWithGoogle}
      >
        <View accessible={false}>
          <SvgXml xml={GOOGLE_G} width={18} height={18} />
        </View>
        <Text className="text-[14px] font-medium" style={{ color: dark ? "#E3E3E3" : "#1F1F1F", lineHeight: 20 }}>
          Continue with Google
        </Text>
      </Pressable>

      <View className="my-6 flex-row items-center gap-3">
        <View className="h-hairline flex-1 bg-border" />
        <Text className="text-sm text-muted-foreground">or use email</Text>
        <View className="h-hairline flex-1 bg-border" />
      </View>

      <Text className="mb-2 text-[15px] font-medium">Email</Text>
      <TextInput
        accessibilityLabel="Email"
        className="min-h-[48px] rounded-control bg-input px-4 text-[16px] text-foreground"
        value={email}
        onChangeText={setEmail}
        placeholder="you@example.com"
        placeholderTextColor={colors.mutedForeground}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="emailAddress"
        returnKeyType="next"
      />
      <Text className="mb-2 mt-5 text-[15px] font-medium">Password</Text>
      <TextInput
        accessibilityLabel="Password"
        className="min-h-[48px] rounded-control bg-input px-4 text-[16px] text-foreground"
        value={password}
        onChangeText={setPassword}
        placeholder={mode === "signIn" ? "Your password" : "At least 6 characters"}
        placeholderTextColor={colors.mutedForeground}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={mode === "signIn" ? "password" : "newPassword"}
        returnKeyType="done"
        onSubmitEditing={submit}
      />

      {notice ? <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-foreground">{notice}</Text> : null}
      {error ? <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        className="mt-5 min-h-[52px] items-center justify-center rounded-control bg-primary active:opacity-80 disabled:opacity-50"
        onPress={submit}
      >
        <Text className="font-semibold text-primary-foreground">
          {busy ? "One moment…" : mode === "signIn" ? "Sign in" : "Create account"}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        className="mt-2 min-h-[48px] items-center justify-center rounded-control active:bg-secondary"
        onPress={() => {
          setMode(mode === "signIn" ? "signUp" : "signIn");
          setError(null);
        }}
      >
        <Text className="font-medium text-primary">
          {mode === "signIn" ? "New here? Create an account" : "Have an account? Sign in"}
        </Text>
      </Pressable>
    </View>
  );
}

function SignedIn({ email, syncStatus, onRetry }: { email: string | null; syncStatus: SyncStatus; onRetry(): void }) {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await signOut();
    } finally {
      setBusy(false);
    }
  };

  const removeAccount = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      await signOut();
    } catch {
      setError("Your account couldn’t be deleted. Check your connection and try again.");
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Text className="text-sm text-muted-foreground">Signed in as</Text>
      <Text className="mt-1 text-[20px] font-semibold">{email ?? "Your account"}</Text>

      <View className="mt-5 rounded-control bg-muted p-4">
        <Text accessibilityLiveRegion="polite" className={`text-[15px] leading-5 ${syncStatus === "failed" ? "text-destructive" : "text-foreground"}`}>
          {syncLabels[syncStatus]}
        </Text>
        {syncStatus === "failed" ? (
          <Pressable accessibilityRole="button" className="mt-3 min-h-[44px] items-center justify-center rounded-control bg-secondary active:opacity-70" onPress={onRetry}>
            <Text className="font-medium">Try again</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">{error}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        className="mt-6 min-h-[52px] items-center justify-center rounded-control bg-secondary active:opacity-70 disabled:opacity-50"
        onPress={leave}
      >
        <Text className="font-semibold">Sign out</Text>
      </Pressable>
      <Text className="mt-2 text-center text-sm leading-5 text-muted-foreground">
        Signing out removes your chats from this device. They stay in your account.
      </Text>

      <View className="mt-8">
        {confirmDelete ? (
          <View className="rounded-control bg-muted p-4">
            <Text className="font-medium">Delete your account and all synced chats?</Text>
            <Text className="mt-1 text-sm leading-5 text-muted-foreground">This can’t be undone.</Text>
            <View className="mt-3 flex-row gap-2">
              <Pressable accessibilityRole="button" className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary active:opacity-70" onPress={() => setConfirmDelete(false)}>
                <Text className="font-medium">Keep account</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busy} className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive active:opacity-80 disabled:opacity-50" onPress={removeAccount}>
                <Text className="font-medium text-destructive-foreground">{busy ? "Deleting…" : "Delete"}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable accessibilityRole="button" className="min-h-[48px] items-center justify-center rounded-control active:bg-secondary" onPress={() => setConfirmDelete(true)}>
            <Text className="font-medium text-destructive">Delete account</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
